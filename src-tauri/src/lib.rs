mod capture;
mod geocode;
mod models;
mod openrouter;
mod pipeline;
mod store;

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use tauri::{AppHandle, Emitter, Manager, State};

use models::{
    AnalysisResult, AppConfig, CaptureResult, ConnectionInfo, ProgressEvent, SettingsView,
    SpendStats, WindowInfo, WindowsResponse,
};
use pipeline::PipelineInput;

struct PendingCapture {
    window: WindowInfo,
    image_path: PathBuf,
}

pub struct AppState {
    http: reqwest::Client,
    data_dir: PathBuf,
    config: Mutex<AppConfig>,
    history: Mutex<Vec<AnalysisResult>>,
    stats: Mutex<SpendStats>,
    credential: Mutex<store::Credential>,
    pending: Mutex<HashMap<String, PendingCapture>>,
    openrouter_base: String,
    nominatim_base: String,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn settings_view(state: &AppState) -> SettingsView {
    let credential = lock(&state.credential).clone();
    let config = lock(&state.config).clone();
    let spend = lock(&state.stats).clone();
    SettingsView {
        has_api_key: credential.has_key(),
        key_source: credential.source.to_string(),
        key_hint: credential.key.as_deref().and_then(store::key_hint),
        model: config.model,
        save_history: config.save_history,
        models: models::curated_models(),
        spend,
        version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

fn validate_api_key(key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("Cole a chave da OpenRouter para continuar.".to_string());
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err("A chave não pode conter espaços ou quebras de linha.".to_string());
    }
    if !trimmed.starts_with("sk-or-") {
        return Err("A chave da OpenRouter começa com \"sk-or-\". Confira o valor copiado.".to_string());
    }
    if trimmed.len() < 24 {
        return Err("A chave parece incompleta. Copie novamente em openrouter.ai/keys.".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> SettingsView {
    settings_view(&state)
}

#[tauri::command]
fn save_api_key(state: State<'_, AppState>, api_key: String) -> Result<SettingsView, String> {
    let key = validate_api_key(&api_key)?;
    let credential = store::store_api_key(&state.data_dir, &key)
        .map_err(|err| format!("Não foi possível salvar a chave: {err:#}"))?;
    *lock(&state.credential) = credential;
    Ok(settings_view(&state))
}

#[tauri::command]
fn remove_api_key(state: State<'_, AppState>) -> Result<SettingsView, String> {
    let credential = store::remove_stored_credential(&state.data_dir)
        .map_err(|err| format!("{err:#}"))?;
    *lock(&state.credential) = credential;
    Ok(settings_view(&state))
}

#[tauri::command]
fn save_preferences(
    state: State<'_, AppState>,
    model: String,
    save_history: bool,
) -> Result<SettingsView, String> {
    let model = model.trim().to_string();
    if !store::valid_model_id(&model) {
        return Err(
            "ID de modelo inválido. Use o formato \"provedor/modelo\", sem espaços.".to_string(),
        );
    }
    let updated = AppConfig {
        model,
        save_history,
    };
    store::save_config(&state.data_dir, &updated)
        .map_err(|err| format!("Não foi possível salvar as preferências: {err:#}"))?;
    *lock(&state.config) = updated;
    Ok(settings_view(&state))
}

#[tauri::command]
async fn test_api_key(
    state: State<'_, AppState>,
    api_key: Option<String>,
) -> Result<ConnectionInfo, String> {
    let candidate = api_key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
        .map(ToString::to_string)
        .or_else(|| lock(&state.credential).key.clone());

    let Some(raw_key) = candidate else {
        return Ok(ConnectionInfo {
            ok: false,
            message: "Nenhuma chave configurada ainda.".to_string(),
            label: None,
            usage_usd: None,
            limit_usd: None,
            limit_remaining_usd: None,
        });
    };

    if let Err(message) = validate_api_key(&raw_key) {
        return Ok(ConnectionInfo {
            ok: false,
            message,
            label: None,
            usage_usd: None,
            limit_usd: None,
            limit_remaining_usd: None,
        });
    }

    Ok(openrouter::test_api_key(&state.http, &state.openrouter_base, &raw_key).await)
}

#[tauri::command]
async fn list_windows(include_all: bool) -> Result<WindowsResponse, String> {
    let windows = tauri::async_runtime::spawn_blocking(move || {
        capture::list_windows(include_all).map_err(|err| format!("{err:#}"))
    })
    .await
    .map_err(|err| format!("Falha ao listar janelas: {err}"))??;

    Ok(WindowsResponse {
        windows,
        screen_capture_granted: capture::screen_capture_granted(),
        platform: capture::platform_name().to_string(),
    })
}

#[tauri::command]
async fn capture_window(
    app: AppHandle,
    state: State<'_, AppState>,
    window_id: u32,
) -> Result<CaptureResult, String> {
    #[cfg(not(target_os = "linux"))]
    let _ = &app;

    let windows = tauri::async_runtime::spawn_blocking(move || {
        capture::list_windows(true).map_err(|err| format!("{err:#}"))
    })
    .await
    .map_err(|err| format!("Falha ao consultar janelas: {err}"))??;

    let window = windows
        .into_iter()
        .find(|w| w.id == window_id)
        .ok_or_else(|| {
            "A janela selecionada não está mais disponível. Atualize a lista e escolha outra."
                .to_string()
        })?;

    // X11's XGetImage reads pixels from the screen, so a window covered by
    // GeoGass itself would be captured with our UI on top. On Linux we hide our
    // own window for a moment while the target window is captured and then
    // bring GeoGass back. macOS (screencapture -l) and Windows (WGC) capture
    // occluded windows directly, so they don't need this dance.
    #[cfg(target_os = "linux")]
    let own_window_hidden = match app.get_webview_window("main") {
        Some(window) => {
            let _ = window.hide();
            true
        }
        None => false,
    };
    #[cfg(target_os = "linux")]
    if own_window_hidden {
        let _ = tauri::async_runtime::spawn_blocking(|| {
            std::thread::sleep(std::time::Duration::from_millis(220));
        })
        .await;
    }

    let window_for_capture = window.clone();
    let capture_result = tauri::async_runtime::spawn_blocking(move || {
        let image = capture::capture_window_rgba(window_for_capture.id)
            .map_err(|err| format!("{err:#}"))?;
        capture::prepare_image(image).map_err(|err| format!("{err:#}"))
    })
    .await;

    #[cfg(target_os = "linux")]
    if own_window_hidden {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }

    let prepared = capture_result
        .map_err(|err| format!("Falha ao capturar a janela: {err}"))??;

    let capture_id = uuid::Uuid::new_v4().simple().to_string();
    let pending_dir = state.data_dir.join("pending");
    fs::create_dir_all(&pending_dir)
        .map_err(|err| format!("Não foi possível preparar a pasta de capturas: {err}"))?;
    let image_path = pending_dir.join(format!("{capture_id}.jpg"));
    fs::write(&image_path, &prepared.jpeg)
        .map_err(|err| format!("Não foi possível salvar o print temporário: {err}"))?;

    let screenshot = format!(
        "data:image/jpeg;base64,{}",
        BASE64.encode(&prepared.jpeg)
    );

    lock(&state.pending).insert(
        capture_id.clone(),
        PendingCapture {
            window: window.clone(),
            image_path,
        },
    );

    Ok(CaptureResult {
        capture_id,
        window,
        screenshot,
        width: prepared.width,
        height: prepared.height,
        original_width: prepared.original_width,
        original_height: prepared.original_height,
    })
}

#[tauri::command]
async fn analyze_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    capture_id: String,
    model: Option<String>,
) -> Result<AnalysisResult, String> {
    let pending = lock(&state.pending)
        .remove(&capture_id)
        .ok_or_else(|| "A captura expirou. Capture a janela novamente.".to_string())?;

    let image_bytes = fs::read(&pending.image_path)
        .map_err(|err| format!("Não foi possível ler o print capturado: {err}"))?;
    let _ = fs::remove_file(&pending.image_path);

    let api_key = lock(&state.credential).key.clone().ok_or_else(|| {
        "Nenhuma chave da OpenRouter configurada. Abra Configurações e conecte sua chave."
            .to_string()
    })?;

    let config = lock(&state.config).clone();
    let selected_model = model
        .map(|m| m.trim().to_string())
        .filter(|m| store::valid_model_id(m))
        .unwrap_or(config.model);

    let image_data_url = format!("data:image/jpeg;base64,{}", BASE64.encode(&image_bytes));
    let progress_app = app.clone();
    let input = PipelineInput {
        http: &state.http,
        openrouter_base: &state.openrouter_base,
        nominatim_base: &state.nominatim_base,
        api_key: &api_key,
        model: &selected_model,
        window: &pending.window,
        image_data_url: &image_data_url,
    };

    let result = pipeline::run_analysis(input, move |event: ProgressEvent| {
        let _ = progress_app.emit("analysis-progress", event);
    })
    .await?;

    // The spend ledger is independent from the history preference: even with
    // history disabled (or cleared later) the lifetime amount keeps adding up.
    {
        let mut stats = lock(&state.stats);
        store::record_spend(&mut stats, &result.model, result.usage.as_ref(), &result.created_at);
        if let Err(err) = store::save_stats(&state.data_dir, &stats) {
            eprintln!("GeoGass: falha ao salvar gastos: {err:#}");
        }
    }

    if config.save_history {
        let mut history = lock(&state.history);
        history.insert(0, result.clone());
        history.truncate(store::HISTORY_LIMIT);
        if let Err(err) = store::save_history(&state.data_dir, &history) {
            eprintln!("GeoGass: falha ao salvar histórico: {err:#}");
        }
    }

    Ok(result)
}

#[tauri::command]
fn get_history(state: State<'_, AppState>) -> Vec<AnalysisResult> {
    lock(&state.history).clone()
}

#[tauri::command]
fn get_spend_stats(state: State<'_, AppState>) -> SpendStats {
    lock(&state.stats).clone()
}

#[tauri::command]
fn delete_history_item(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<AnalysisResult>, String> {
    let current = lock(&state.history).clone();
    let updated: Vec<AnalysisResult> = current.into_iter().filter(|item| item.id != id).collect();
    store::save_history(&state.data_dir, &updated)
        .map_err(|err| format!("Não foi possível atualizar o histórico: {err:#}"))?;
    *lock(&state.history) = updated.clone();
    Ok(updated)
}

#[tauri::command]
fn clear_history(state: State<'_, AppState>) -> Result<Vec<AnalysisResult>, String> {
    store::save_history(&state.data_dir, &[])
        .map_err(|err| format!("Não foi possível limpar o histórico: {err:#}"))?;
    *lock(&state.history) = Vec::new();
    Ok(Vec::new())
}

#[tauri::command]
fn check_screen_permission() -> bool {
    capture::screen_capture_granted()
}

#[tauri::command]
fn request_screen_permission() -> bool {
    capture::request_screen_capture_granted()
}

fn spawn_detached(command: &mut Command) -> Result<(), String> {
    command
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Não foi possível abrir o aplicativo do sistema: {err}"))
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let parsed = url::Url::parse(url.trim()).map_err(|_| "Link inválido.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Só é permitido abrir links http ou https.".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        spawn_detached(Command::new("open").arg(parsed.as_str()))
    }
    #[cfg(target_os = "windows")]
    {
        // rundll32 receives the URL as a single argument, avoiding cmd.exe
        // metacharacter parsing entirely.
        spawn_detached(
            Command::new("rundll32")
                .args(["url.dll,FileProtocolHandler", parsed.as_str()]),
        )
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        spawn_detached(Command::new("xdg-open").arg(parsed.as_str()))
    }
}

#[tauri::command]
fn open_screen_permission_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        spawn_detached(Command::new("open").arg(
            "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
        ))
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|err| std::io::Error::other(err.to_string()))?;
            fs::create_dir_all(&data_dir)?;

            // Any pending capture from a previous run is stale.
            let pending_dir = data_dir.join("pending");
            let _ = fs::remove_dir_all(&pending_dir);
            fs::create_dir_all(&pending_dir)?;

            let http = openrouter::build_http_client().map_err(std::io::Error::other)?;
            let config = store::load_config(&data_dir);
            let history = store::load_history(&data_dir);
            let stats = store::load_or_init_stats(&data_dir, &history);
            let credential = store::resolve_credential(&data_dir);

            let openrouter_base = std::env::var("GEOGASS_OPENROUTER_BASE_URL")
                .unwrap_or_else(|_| "https://openrouter.ai/api/v1".to_string())
                .trim_end_matches('/')
                .to_string();
            let nominatim_base = std::env::var("GEOGASS_NOMINATIM_BASE_URL")
                .unwrap_or_else(|_| "https://nominatim.openstreetmap.org".to_string())
                .trim_end_matches('/')
                .to_string();

            app.manage(AppState {
                http,
                data_dir,
                config: Mutex::new(config),
                history: Mutex::new(history),
                stats: Mutex::new(stats),
                credential: Mutex::new(credential),
                pending: Mutex::new(HashMap::new()),
                openrouter_base,
                nominatim_base,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_api_key,
            remove_api_key,
            save_preferences,
            test_api_key,
            list_windows,
            capture_window,
            analyze_capture,
            get_history,
            get_spend_stats,
            delete_history_item,
            clear_history,
            check_screen_permission,
            request_screen_permission,
            open_external,
            open_screen_permission_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running GeoGass");
}
