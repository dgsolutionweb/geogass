use std::collections::HashSet;
#[cfg(target_os = "macos")]
use std::fs;
#[cfg(target_os = "macos")]
use std::path::Path;
#[cfg(target_os = "macos")]
use std::process::Command;

use anyhow::{Context, Result, anyhow, bail};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{ExtendedColorType, ImageEncoder, Rgb, RgbImage, RgbaImage};

use crate::models::WindowInfo;

const MAX_IMAGE_SIDE: u32 = 1800;
const JPEG_QUALITY: u8 = 86;
const MIN_WINDOW_WIDTH: u32 = 360;
const MIN_WINDOW_HEIGHT: u32 = 240;

/// Maps a process/application name to a canonical browser kind.
///
/// Process names vary a lot across systems and packaging formats
/// (`Google Chrome`, `Google-chrome`, `google-chrome-stable`, `msedge`,
/// `Microsoft Edge`, `firefox-esr`, `firefox`, `Brave-browser`, ...), so both
/// the raw lowercase name and an alphanumeric-only version are matched.
pub fn browser_kind(app_name: &str) -> Option<&'static str> {
    let name = app_name.trim().to_lowercase();
    if name.is_empty() || name.contains("helper") {
        return None;
    }
    let compact: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).collect();

    match compact.as_str() {
        "googlechrome" | "googlechromebeta" | "googlechromedev" | "googlechromecanary"
        | "googlechromefortesting" | "chromium" | "chrome" => Some("chrome"),
        "safari" | "safaritechnologypreview" => Some("safari"),
        "firefox" | "firefoxesr" | "firefoxdeveloperedition" | "firefoxnightly"
        | "mozillafirefox" | "librewolf" | "waterfox" => Some("firefox"),
        "microsoftedge" | "microsoftedgebeta" | "microsoftedgedev"
        | "microsoftedgecanary" | "msedge" | "msedgebeta" | "msedgedev"
        | "msedgecanary" => Some("edge"),
        "brave" | "bravebrowser" | "bravebrowserbeta" | "braveorigin" => Some("brave"),
        "arc" => Some("arc"),
        "opera" | "operagx" | "operabeta" => Some("opera"),
        "vivaldi" | "vivaldistable" | "vivaldisnapshot" => Some("vivaldi"),
        "zen" | "zenbrowser" => Some("zen"),
        "orion" => Some("orion"),
        "duckduckgo" => Some("duckduckgo"),
        other => {
            if other.contains("chromium") || other.contains("chrome") {
                Some("chrome")
            } else if other.contains("msedge") || other.contains("microsoftedge") {
                Some("edge")
            } else if other.contains("firefox") {
                Some("firefox")
            } else if other.contains("safari") {
                Some("safari")
            } else if other.contains("brave") {
                Some("brave")
            } else if other.contains("vivaldi") {
                Some("vivaldi")
            } else if other.contains("opera") {
                Some("opera")
            } else if other.contains("zenbrowser") {
                Some("zen")
            } else if other.contains("browser") || other.contains("navegador") {
                Some("browser")
            } else {
                None
            }
        }
    }
}

fn is_system_app(app_name: &str) -> bool {
    let lower = app_name.trim().to_lowercase();
    let compact: String = lower.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    matches!(
        lower.as_str(),
        "window server"
            | "windowserver"
            | "dock"
            | "systemuiserver"
            | "control center"
            | "controlcentre"
            | "spotlight"
            | "notification center"
            | "loginwindow"
            | "wallpaper"
            | "program manager"
            | "shell experience host"
            | "searchhost"
            | "start"
            | "geogass"
    ) || matches!(
        compact.as_str(),
        "microsofttextinputapplication"
            | "applicationframehost"
            | "systemsettings"
            | "gnomeshell"
            | "kwin"
            | "plasmashell"
            | "xfdesktop"
            | "mutter"
    )
}

fn clean_title(raw: &str) -> String {
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() > 120 {
        let mut short: String = collapsed.chars().take(117).collect();
        short.push('…');
        short
    } else {
        collapsed
    }
}

/// Lists on-screen windows in front-to-back order. When `include_all` is false,
/// only browser windows are returned.
pub fn list_windows(include_all: bool) -> Result<Vec<WindowInfo>> {
    let own_pid = std::process::id();
    let windows = xcap::Window::all().map_err(|err| {
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            anyhow!(
                "não foi possível consultar as janelas do sistema ({err}). No Linux, a captura de janelas requer uma sessão X11 (ou apps XWayland) com DISPLAY configurado."
            )
        }
        #[cfg(not(all(unix, not(target_os = "macos"))))]
        {
            anyhow!("não foi possível consultar as janelas do sistema ({err})")
        }
    })?;
    let mut result = Vec::new();
    let mut seen_ids = HashSet::new();

    for window in windows {
        let Ok(pid) = window.pid() else { continue };
        if pid == own_pid {
            continue;
        }
        let Ok(raw_app) = window.app_name() else { continue };
        let app_name = raw_app.trim().to_string();
        if app_name.is_empty() || is_system_app(&app_name) {
            continue;
        }

        let browser = browser_kind(&app_name);
        if !include_all && browser.is_none() {
            continue;
        }

        if window.is_minimized().unwrap_or(false) {
            continue;
        }
        let width = window.width().unwrap_or(0);
        let height = window.height().unwrap_or(0);
        if width < MIN_WINDOW_WIDTH || height < MIN_WINDOW_HEIGHT {
            continue;
        }

        let Ok(id) = window.id() else { continue };
        if !seen_ids.insert(id) {
            continue;
        }

        let raw_title = window.title().unwrap_or_default();
        let title = clean_title(&raw_title);
        let title = if title.is_empty() {
            format!("Janela do {app_name} sem título")
        } else {
            title
        };

        result.push(WindowInfo {
            id,
            title,
            app_name,
            browser: browser.unwrap_or("app").to_string(),
            width,
            height,
        });
    }

    Ok(result)
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

/// Whether the OS currently lets this app record the screen.
pub fn screen_capture_granted() -> bool {
    #[cfg(target_os = "macos")]
    {
        // SAFETY: no arguments, CoreGraphics is linked and the call is thread-safe.
        unsafe { CGPreflightScreenCaptureAccess() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

/// Asks macOS to show the Screen Recording permission prompt. Returns the
/// current state; macOS only applies the change after the app is reopened.
pub fn request_screen_capture_granted() -> bool {
    #[cfg(target_os = "macos")]
    {
        // SAFETY: no arguments, CoreGraphics is linked and the call is thread-safe.
        unsafe { CGRequestScreenCaptureAccess() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

pub fn platform_name() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        "linux"
    }
}

/// A very cheap sanity check that catches the all-black / empty frames macOS
/// returns when Screen Recording permission is missing.
fn is_probably_blank(image: &RgbaImage) -> bool {
    let (width, height) = image.dimensions();
    if width < 16 || height < 16 {
        return true;
    }
    let step_x = (width / 56).max(1);
    let step_y = (height / 56).max(1);
    let mut count = 0.0_f64;
    let mut sum = 0.0_f64;
    let mut sum_sq = 0.0_f64;
    let mut min = 255.0_f64;
    let mut max = 0.0_f64;

    let mut y = 0;
    while y < height {
        let mut x = 0;
        while x < width {
            let p = image.get_pixel(x, y);
            let luma = 0.2126 * p[0] as f64 + 0.7152 * p[1] as f64 + 0.0722 * p[2] as f64;
            count += 1.0;
            sum += luma;
            sum_sq += luma * luma;
            min = min.min(luma);
            max = max.max(luma);
            x += step_x;
        }
        y += step_y;
    }

    if count == 0.0 {
        return true;
    }
    let mean = sum / count;
    let variance = (sum_sq / count - mean * mean).max(0.0);
    (max - min) < 5.0 || (mean < 2.0 && variance < 16.0)
}

#[cfg(target_os = "macos")]
fn capture_with_screencapture(window_id: u32, temp_png: &Path) -> Result<RgbaImage> {
    let output = Command::new("/usr/sbin/screencapture")
        .args(["-x", "-o", "-l", &window_id.to_string(), "-t", "png"])
        .arg(temp_png)
        .output()
        .context("não foi possível executar o screencapture")?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let _ = fs::remove_file(temp_png);
        bail!("screencapture falhou: {}", stderr.trim());
    }
    if !temp_png.exists() {
        bail!("screencapture não gerou o arquivo");
    }

    let decoded = image::open(temp_png).context("print inválido")?;
    let _ = fs::remove_file(temp_png);

    // -l adds an alpha channel with rounded, transparent corners. Flattening on
    // white keeps the JPEG free of black corner artifacts.
    let rgba = decoded.to_rgba8();
    let (width, height) = rgba.dimensions();
    let mut flattened = RgbaImage::new(width, height);
    for (x, y, p) in rgba.enumerate_pixels() {
        let alpha = p[3] as u32;
        if alpha == 255 {
            flattened.put_pixel(x, y, *p);
        } else {
            let blend = |c: u8| -> u8 {
                ((c as u32 * alpha + 255 * (255 - alpha) + 127) / 255).min(255) as u8
            };
            flattened.put_pixel(
                x,
                y,
                image::Rgba([blend(p[0]), blend(p[1]), blend(p[2]), 255]),
            );
        }
    }
    Ok(flattened)
}

fn capture_with_xcap(window_id: u32) -> Result<RgbaImage> {
    let windows = xcap::Window::all().context("não foi possível consultar as janelas")?;
    let target = windows
        .into_iter()
        .find(|w| w.id().ok() == Some(window_id))
        .ok_or_else(|| anyhow!("janela não encontrada"))?;
    target
        .capture_image()
        .map_err(|e| anyhow!("falha na captura nativa: {e}"))
}

/// Captures a single window as an RGBA image. On macOS it prefers the native
/// `screencapture -l` utility (Retina-aware, reliable on recent macOS releases)
/// and falls back to XCap's cross-platform capture.
pub fn capture_window_rgba(window_id: u32) -> Result<RgbaImage> {
    #[cfg(target_os = "macos")]
    {
        let temp_png = std::env::temp_dir().join(format!(
            "geogass-raw-{}-{}.png",
            window_id,
            uuid::Uuid::new_v4().simple()
        ));
        if let Ok(image) = capture_with_screencapture(window_id, &temp_png) {
            if !is_probably_blank(&image) {
                return Ok(image);
            }
        }
    }

    match capture_with_xcap(window_id) {
        Ok(image) if !is_probably_blank(&image) => Ok(image),
        Ok(_) => {
            if !screen_capture_granted() {
                bail!(
                    "O macOS bloqueou a captura de tela. Ative o GeoGass em Ajustes do Sistema › Privacidade e Segurança › Gravação de Tela e reabra o app."
                );
            }
            bail!("O print saiu vazio. A janela pode estar minimizada ou protegida pelo sistema.")
        }
        Err(err) => {
            if !screen_capture_granted() {
                bail!(
                    "O macOS bloqueou a captura de tela. Ative o GeoGass em Ajustes do Sistema › Privacidade e Segurança › Gravação de Tela e reabra o app."
                );
            }
            Err(anyhow!(
                "Não foi possível capturar essa janela. Ela pode ter sido fechada ou minimizada. Detalhe: {err}"
            ))
        }
    }
}

pub struct PreparedImage {
    pub jpeg: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub original_width: u32,
    pub original_height: u32,
}

/// Flattens, downsizes (max 1800 px on the long side) and JPEG-encodes a capture
/// so it stays sharp for OCR while keeping uploads fast and cheap.
pub fn prepare_image(image: RgbaImage) -> Result<PreparedImage> {
    let (original_width, original_height) = image.dimensions();
    if original_width < 32 || original_height < 32 {
        bail!("O print é pequeno demais para ser analisado.");
    }

    let mut rgb = RgbImage::new(original_width, original_height);
    for (x, y, p) in image.enumerate_pixels() {
        let alpha = p[3] as u32;
        let blend = |c: u8| -> u8 {
            ((c as u32 * alpha + 255 * (255 - alpha) + 127) / 255).min(255) as u8
        };
        rgb.put_pixel(x, y, Rgb([blend(p[0]), blend(p[1]), blend(p[2])]));
    }

    let longest = original_width.max(original_height);
    let resized = if longest > MAX_IMAGE_SIDE {
        let scale = MAX_IMAGE_SIDE as f64 / longest as f64;
        let target_width = ((original_width as f64 * scale).round() as u32).max(1);
        let target_height = ((original_height as f64 * scale).round() as u32).max(1);
        image::imageops::resize(&rgb, target_width, target_height, FilterType::Lanczos3)
    } else {
        rgb
    };

    let (width, height) = resized.dimensions();
    let mut jpeg = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut jpeg, JPEG_QUALITY);
    encoder
        .write_image(resized.as_raw(), width, height, ExtendedColorType::Rgb8)
        .context("falha ao codificar o print em JPEG")?;

    Ok(PreparedImage {
        jpeg,
        width,
        height,
        original_width,
        original_height,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_common_browsers() {
        assert_eq!(browser_kind("Google Chrome"), Some("chrome"));
        assert_eq!(browser_kind("Safari"), Some("safari"));
        assert_eq!(browser_kind("Firefox Developer Edition"), Some("firefox"));
        assert_eq!(browser_kind("Microsoft Edge"), Some("edge"));
        assert_eq!(browser_kind("Brave Browser"), Some("brave"));
        assert_eq!(browser_kind("Arc"), Some("arc"));
        assert_eq!(browser_kind("Zen Browser"), Some("zen"));
        assert_eq!(browser_kind("Notes"), None);
        assert_eq!(browser_kind("Slack Helper"), None);
    }

    #[test]
    fn detects_linux_and_windows_process_names() {
        assert_eq!(browser_kind("Google-chrome"), Some("chrome"));
        assert_eq!(browser_kind("google-chrome-stable"), Some("chrome"));
        assert_eq!(browser_kind("chromium-browser"), Some("chrome"));
        assert_eq!(browser_kind("msedge"), Some("edge"));
        assert_eq!(browser_kind("MicrosoftEdge"), Some("edge"));
        assert_eq!(browser_kind("firefox-esr"), Some("firefox"));
        assert_eq!(browser_kind("Mozilla Firefox"), Some("firefox"));
        assert_eq!(browser_kind("Brave-browser"), Some("brave"));
        assert_eq!(browser_kind("vivaldi-stable"), Some("vivaldi"));
        assert_eq!(browser_kind("opera"), Some("opera"));
        assert_eq!(browser_kind("Code"), None);
        assert_eq!(browser_kind("Chrome Helper (Renderer)"), None);
    }

    #[test]
    fn skips_windows_and_linux_shell_windows() {
        assert!(is_system_app("Application Frame Host"));
        assert!(is_system_app("Microsoft Text Input Application"));
        assert!(is_system_app("gnome-shell"));
        assert!(is_system_app("kwin"));
        assert!(!is_system_app("Google Chrome"));
        assert!(!is_system_app("Microsoft Edge"));
    }

    #[test]
    fn flattens_and_downscales_large_captures() {
        let image = RgbaImage::from_pixel(3600, 1000, image::Rgba([10, 20, 30, 255]));
        let prepared = prepare_image(image).unwrap();
        assert_eq!(prepared.original_width, 3600);
        assert_eq!(prepared.width, 1800);
        assert_eq!(prepared.height, 500);
        assert!(prepared.jpeg.starts_with(&[0xFF, 0xD8]));
    }

    #[test]
    fn blank_frame_detection() {
        let black = RgbaImage::from_pixel(400, 300, image::Rgba([0, 0, 0, 255]));
        assert!(is_probably_blank(&black));
        let mut busy = RgbaImage::from_pixel(400, 300, image::Rgba([250, 250, 250, 255]));
        for x in 0..200 {
            busy.put_pixel(x, 20, image::Rgba([10, 10, 10, 255]));
        }
        assert!(!is_probably_blank(&busy));
    }

    /// Manual smoke test: needs at least one visible browser window and the
    /// terminal/app to have Screen Recording permission.
    /// Run with: cargo test live_lists -- --ignored --nocapture
    #[test]
    #[ignore = "manual smoke test; requires a live browser window"]
    fn live_lists_and_captures_a_browser_window() {
        let all = list_windows(true).expect("list windows");
        let browsers: Vec<_> = all.iter().filter(|w| w.browser != "app").collect();
        println!("permission_granted={}", screen_capture_granted());
        println!("found {} windows, {} browser windows", all.len(), browsers.len());
        for window in &all {
            println!(
                "  [{}] {} | {} | {}x{}",
                window.browser, window.app_name, window.title, window.width, window.height
            );
        }
        let Some(browser) = browsers.first() else {
            println!("no browser window open; skipping capture");
            return;
        };
        let image = capture_window_rgba(browser.id).expect("capture browser window");
        let (width, height) = image.dimensions();
        let prepared = prepare_image(image).expect("prepare image");
        println!(
            "captured {}x{} -> prepared {}x{} ({} bytes JPEG)",
            width,
            height,
            prepared.width,
            prepared.height,
            prepared.jpeg.len()
        );
        assert!(prepared.jpeg.len() > 8_000, "captured image looks too small");
    }
}
