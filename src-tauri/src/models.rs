use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub id: u32,
    pub title: String,
    pub app_name: String,
    /// Browser kind ("chrome", "safari", ...) or "app" for non-browser windows.
    pub browser: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsResponse {
    pub windows: Vec<WindowInfo>,
    pub screen_capture_granted: bool,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureResult {
    pub capture_id: String,
    pub window: WindowInfo,
    pub screenshot: String,
    pub width: u32,
    pub height: u32,
    pub original_width: u32,
    pub original_height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub clue: String,
    pub kind: String,
    pub why: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Alternative {
    pub located: bool,
    pub place_name: String,
    pub city: String,
    pub region: String,
    pub country: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub confidence: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MapContext {
    pub formatted_address: String,
    pub reverse_city: Option<String>,
    pub reverse_region: Option<String>,
    pub reverse_country: Option<String>,
    pub reverse_country_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedLocation {
    pub located: bool,
    pub place_name: String,
    pub city: String,
    pub region: String,
    pub country: String,
    pub country_code: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub confidence: f64,
    /// exact | street | neighborhood | city | region | country | unknown
    pub precision: String,
    /// validated | geocoded | unverified | mismatch | unavailable | none
    pub geocode_status: String,
    pub map_context: Option<MapContext>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisResult {
    pub id: String,
    pub created_at: String,
    pub elapsed_ms: u64,
    pub window: WindowInfo,
    pub model: String,
    pub screenshot: String,
    pub ocr_text: String,
    pub summary: String,
    pub location: ResolvedLocation,
    pub evidence: Vec<Evidence>,
    pub alternatives: Vec<Alternative>,
    pub limitations: Vec<String>,
    pub usage: Option<TokenUsage>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub model: String,
    pub save_history: bool,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            model: "google/gemini-3.1-flash-lite".to_string(),
            save_history: true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelOption {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub tagline: String,
    pub badge: Option<String>,
    pub input_per_million: f64,
    pub output_per_million: f64,
    pub approx_cost_usd: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpendStats {
    /// Lifetime amount spent on analyses made with GeoGass, in USD.
    pub total_cost_usd: f64,
    pub analysis_count: u64,
    pub last_cost_usd: Option<f64>,
    pub last_analysis_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    pub has_api_key: bool,
    /// keychain | file | env | none
    pub key_source: String,
    pub key_hint: Option<String>,
    pub model: String,
    pub save_history: bool,
    pub models: Vec<ModelOption>,
    pub spend: SpendStats,
    pub version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInfo {
    pub ok: bool,
    pub message: String,
    pub label: Option<String>,
    pub usage_usd: Option<f64>,
    pub limit_usd: Option<f64>,
    pub limit_remaining_usd: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub stage: String,
    pub title: String,
    pub detail: String,
}

/// Reference cost per analysis for a curated model, or 0.0 for custom ids.
pub fn estimated_cost_usd(model_id: &str) -> f64 {
    curated_models()
        .into_iter()
        .find(|model| model.id == model_id)
        .map(|model| model.approx_cost_usd)
        .unwrap_or(0.0)
}

/// Curated cheap vision models available on OpenRouter (reference prices, Dec 2026).
pub fn curated_models() -> Vec<ModelOption> {
    vec![
        ModelOption {
            id: "google/gemini-3.1-flash-lite".into(),
            name: "Gemini 3.1 Flash Lite".into(),
            provider: "Google".into(),
            tagline: "Melhor leitura de textos pequenos e sinais visuais.".into(),
            badge: Some("Recomendado".into()),
            input_per_million: 0.25,
            output_per_million: 1.50,
            approx_cost_usd: 0.0020,
        },
        ModelOption {
            id: "google/gemini-2.5-flash-lite".into(),
            name: "Gemini 2.5 Flash Lite".into(),
            provider: "Google".into(),
            tagline: "Muito rápido e ainda mais barato por análise.".into(),
            badge: Some("Mais econômico".into()),
            input_per_million: 0.10,
            output_per_million: 0.40,
            approx_cost_usd: 0.0006,
        },
        ModelOption {
            id: "qwen/qwen3-vl-30b-a3b-instruct".into(),
            name: "Qwen3 VL 30B".into(),
            provider: "Qwen".into(),
            tagline: "Forte em textos em chinês, japonês e coreano.".into(),
            badge: None,
            input_per_million: 0.15,
            output_per_million: 0.60,
            approx_cost_usd: 0.0009,
        },
        ModelOption {
            id: "openai/gpt-5-nano".into(),
            name: "GPT-5 Nano".into(),
            provider: "OpenAI".into(),
            tagline: "Econômico e consistente em páginas em inglês.".into(),
            badge: None,
            input_per_million: 0.05,
            output_per_million: 0.40,
            approx_cost_usd: 0.0005,
        },
        ModelOption {
            id: "mistralai/mistral-small-3.2-24b-instruct".into(),
            name: "Mistral Small 3.2".into(),
            provider: "Mistral".into(),
            tagline: "Ultrarrápido; bom para rascunhos e testes.".into(),
            badge: None,
            input_per_million: 0.075,
            output_per_million: 0.20,
            approx_cost_usd: 0.0004,
        },
    ]
}
