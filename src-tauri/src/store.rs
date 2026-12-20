use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};

use crate::models::{AnalysisResult, AppConfig, SpendStats, TokenUsage, estimated_cost_usd};

pub const HISTORY_LIMIT: usize = 12;
const KEYCHAIN_SERVICE: &str = "com.geogass.desktop";
const KEYCHAIN_ACCOUNT: &str = "openrouter-api-key";
const CREDENTIALS_FILE: &str = "credentials.json";

#[derive(Debug, Clone)]
pub struct Credential {
    pub key: Option<String>,
    /// keychain | file | env | none
    pub source: &'static str,
}

impl Credential {
    pub fn has_key(&self) -> bool {
        self.key.as_deref().is_some_and(|k| !k.is_empty())
    }
}

fn config_path(data_dir: &Path) -> PathBuf {
    data_dir.join("config.json")
}

fn history_path(data_dir: &Path) -> PathBuf {
    data_dir.join("history.json")
}

fn credentials_path(data_dir: &Path) -> PathBuf {
    data_dir.join(CREDENTIALS_FILE)
}

fn stats_path(data_dir: &Path) -> PathBuf {
    data_dir.join("stats.json")
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes).with_context(|| format!("falha ao escrever {}", tmp.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).with_context(|| format!("falha ao salvar {}", path.display()))?;
    Ok(())
}

pub fn valid_model_id(model: &str) -> bool {
    let trimmed = model.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 120
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ':' | '/'))
}

pub fn load_config(data_dir: &Path) -> AppConfig {
    let mut config: AppConfig = fs::read_to_string(config_path(data_dir))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    if !valid_model_id(&config.model) {
        config.model = AppConfig::default().model;
    }
    config
}

pub fn save_config(data_dir: &Path, config: &AppConfig) -> Result<()> {
    let bytes = serde_json::to_vec_pretty(config)?;
    write_atomic(&config_path(data_dir), &bytes)
}

pub fn load_history(data_dir: &Path) -> Vec<AnalysisResult> {
    let mut items: Vec<AnalysisResult> = fs::read_to_string(history_path(data_dir))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    items.truncate(HISTORY_LIMIT);
    items
}

pub fn save_history(data_dir: &Path, history: &[AnalysisResult]) -> Result<()> {
    let bytes = serde_json::to_vec(history)?;
    write_atomic(&history_path(data_dir), &bytes)
}

// ---------------------------------------------------------------------------
// Spending stats: a lifetime ledger that survives history cleanup.
// ---------------------------------------------------------------------------

/// Real cost of one analysis: prefers the value reported by OpenRouter and
/// falls back to the curated reference price when the provider omits it.
pub fn analysis_cost_usd(model: &str, usage: Option<&TokenUsage>) -> f64 {
    if let Some(cost) = usage.and_then(|u| u.cost_usd) {
        if cost.is_finite() && cost > 0.0 {
            return cost;
        }
    }
    let estimated = estimated_cost_usd(model);
    if estimated > 0.0 {
        return estimated;
    }
    usage
        .and_then(|u| u.cost_usd)
        .filter(|cost| cost.is_finite() && *cost >= 0.0)
        .unwrap_or(0.0)
}

fn money(value: f64) -> f64 {
    (value * 1_000_000.0).round() / 1_000_000.0
}

/// Adds one analysis to the ledger and returns the cost attributed to it.
pub fn record_spend(
    stats: &mut SpendStats,
    model: &str,
    usage: Option<&TokenUsage>,
    created_at: &str,
) -> f64 {
    let cost = analysis_cost_usd(model, usage);
    stats.total_cost_usd = money(stats.total_cost_usd + cost);
    stats.analysis_count += 1;
    stats.last_cost_usd = Some(cost);
    stats.last_analysis_at = Some(created_at.to_string());
    cost
}

/// Rebuilds the ledger from an existing history (newest first). Used only when
/// `stats.json` does not exist yet, e.g. after upgrading from an older build.
pub fn derive_stats_from_history(history: &[AnalysisResult]) -> SpendStats {
    let mut stats = SpendStats::default();
    for item in history.iter().rev() {
        record_spend(&mut stats, &item.model, item.usage.as_ref(), &item.created_at);
    }
    stats
}

pub fn load_stats(data_dir: &Path) -> Option<SpendStats> {
    fs::read_to_string(stats_path(data_dir))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
}

pub fn save_stats(data_dir: &Path, stats: &SpendStats) -> Result<()> {
    let bytes = serde_json::to_vec_pretty(stats)?;
    write_atomic(&stats_path(data_dir), &bytes)
}

pub fn load_or_init_stats(data_dir: &Path, history: &[AnalysisResult]) -> SpendStats {
    if let Some(stats) = load_stats(data_dir) {
        return stats;
    }
    let derived = derive_stats_from_history(history);
    let _ = save_stats(data_dir, &derived);
    derived
}

pub fn key_hint(key: &str) -> Option<String> {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() < 4 {
        return None;
    }
    let tail: String = chars[chars.len() - 4..].iter().collect();
    Some(format!("••••{tail}"))
}

// ---------------------------------------------------------------------------
// Credentials: OS keychain first, 0600 local file as fallback, then env var.
// ---------------------------------------------------------------------------

fn keychain_entry() -> Result<keyring::Entry, keyring::Error> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
}

fn keychain_get() -> Option<String> {
    let entry = keychain_entry().ok()?;
    entry
        .get_password()
        .ok()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
}

fn keychain_set(key: &str) -> Result<(), String> {
    let entry = keychain_entry().map_err(|e| e.to_string())?;
    entry.set_password(key).map_err(|e| e.to_string())
}

fn keychain_delete() -> Result<(), String> {
    let entry = match keychain_entry() {
        Ok(entry) => entry,
        // No keychain backend available on this machine: nothing to delete.
        Err(_) => return Ok(()),
    };
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

fn read_credentials_file(data_dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(credentials_path(data_dir)).ok()?;
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    value
        .get("api_key")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn write_credentials_file(data_dir: &Path, key: &str) -> Result<()> {
    let bytes = serde_json::to_vec(&serde_json::json!({ "api_key": key }))?;
    write_atomic(&credentials_path(data_dir), &bytes)
}

fn env_api_key() -> Option<String> {
    std::env::var("OPENROUTER_API_KEY")
        .ok()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
}

pub fn resolve_credential(data_dir: &Path) -> Credential {
    if let Some(key) = keychain_get() {
        return Credential {
            key: Some(key),
            source: "keychain",
        };
    }
    if let Some(key) = read_credentials_file(data_dir) {
        return Credential {
            key: Some(key),
            source: "file",
        };
    }
    if let Some(key) = env_api_key() {
        return Credential {
            key: Some(key),
            source: "env",
        };
    }
    Credential {
        key: None,
        source: "none",
    }
}

pub fn store_api_key(data_dir: &Path, key: &str) -> Result<Credential> {
    let key = key.trim();
    match keychain_set(key) {
        Ok(()) => {
            // A previous fallback file is no longer needed.
            let _ = fs::remove_file(credentials_path(data_dir));
            Ok(Credential {
                key: Some(key.to_string()),
                source: "keychain",
            })
        }
        Err(_) => {
            write_credentials_file(data_dir, key)?;
            Ok(Credential {
                key: Some(key.to_string()),
                source: "file",
            })
        }
    }
}

pub fn remove_stored_credential(data_dir: &Path) -> Result<Credential> {
    let _ = fs::remove_file(credentials_path(data_dir));
    keychain_delete()
        .map_err(|e| anyhow::anyhow!("Não foi possível remover a chave do cofre do sistema: {e}"))?;
    Ok(resolve_credential(data_dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hint_masks_everything_but_the_last_four_chars() {
        assert_eq!(key_hint("sk-or-v1-abcdef1234").as_deref(), Some("••••1234"));
        assert_eq!(key_hint("abc"), None);
    }

    #[test]
    fn model_ids_are_validated() {
        assert!(valid_model_id("google/gemini-3.1-flash-lite"));
        assert!(valid_model_id("openai/gpt-5-nano"));
        assert!(valid_model_id("vendor/model:free"));
        assert!(!valid_model_id(""));
        assert!(!valid_model_id("model with spaces"));
        assert!(!valid_model_id("model;rm -rf"));
    }

    #[test]
    fn config_roundtrip_and_corrupt_history_fallback() {
        let dir = std::env::temp_dir().join(format!("geogass-store-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let config = AppConfig {
            model: "openai/gpt-5-nano".into(),
            save_history: false,
        };
        save_config(&dir, &config).unwrap();
        let loaded = load_config(&dir);
        assert_eq!(loaded, config);

        fs::write(history_path(&dir), b"not json").unwrap();
        assert!(load_history(&dir).is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    fn history_item(id: &str, model: &str, cost: Option<f64>, created_at: &str) -> AnalysisResult {
        let usage = match cost {
            Some(cost) => serde_json::json!({
                "promptTokens": 100, "completionTokens": 50, "totalTokens": 150, "costUsd": cost
            }),
            None => serde_json::Value::Null,
        };
        serde_json::from_value(serde_json::json!({
            "id": id,
            "createdAt": created_at,
            "elapsedMs": 1000,
            "window": {"id": 1, "title": "t", "appName": "Google Chrome", "browser": "chrome", "width": 1000, "height": 700},
            "model": model,
            "screenshot": "data:image/jpeg;base64,AAAA",
            "ocrText": "",
            "summary": "",
            "location": {
                "located": false, "placeName": "", "city": "", "region": "", "country": "", "countryCode": "",
                "latitude": null, "longitude": null, "confidence": 0.0, "precision": "unknown",
                "geocodeStatus": "none", "mapContext": null
            },
            "evidence": [],
            "alternatives": [],
            "limitations": [],
            "usage": usage
        }))
        .unwrap()
    }

    #[test]
    fn spend_uses_reported_cost_or_reference_price() {
        let reported = TokenUsage {
            cost_usd: Some(0.0012),
            ..Default::default()
        };
        assert!((analysis_cost_usd("google/gemini-3.1-flash-lite", Some(&reported)) - 0.0012).abs() < 1e-12);
        assert!((analysis_cost_usd("google/gemini-3.1-flash-lite", None) - 0.0020).abs() < 1e-12);
        assert_eq!(analysis_cost_usd("custom/unknown-model", None), 0.0);

        let mut stats = SpendStats::default();
        let first = record_spend(&mut stats, "google/gemini-3.1-flash-lite", Some(&reported), "2026-12-19T22:00:00Z");
        let second = record_spend(&mut stats, "google/gemini-3.1-flash-lite", None, "2026-12-19T22:05:00Z");
        assert!((first - 0.0012).abs() < 1e-12);
        assert!((second - 0.0020).abs() < 1e-12);
        assert_eq!(stats.analysis_count, 2);
        assert!((stats.total_cost_usd - 0.0032).abs() < 1e-9);
        assert_eq!(stats.last_analysis_at.as_deref(), Some("2026-12-19T22:05:00Z"));
    }

    #[test]
    fn stats_are_derived_from_history_and_persisted() {
        let dir = std::env::temp_dir().join(format!("geogass-stats-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let history = vec![
            history_item("new", "custom/model", Some(0.0030), "2026-12-19T22:05:00Z"),
            history_item("old", "google/gemini-3.1-flash-lite", Some(0.0012), "2026-12-19T22:00:00Z"),
        ];
        let derived = derive_stats_from_history(&history);
        assert_eq!(derived.analysis_count, 2);
        assert!((derived.total_cost_usd - 0.0042).abs() < 1e-9);
        assert_eq!(derived.last_cost_usd, Some(0.0030));
        assert_eq!(derived.last_analysis_at.as_deref(), Some("2026-12-19T22:05:00Z"));

        // First boot derives and writes stats.json; later boots keep it even if
        // the history is emptied.
        let initialized = load_or_init_stats(&dir, &history);
        assert!((initialized.total_cost_usd - 0.0042).abs() < 1e-9);
        let persisted = load_stats(&dir).unwrap();
        assert_eq!(persisted, initialized);
        let after_clear = load_or_init_stats(&dir, &[]);
        assert_eq!(after_clear, initialized);

        let _ = fs::remove_dir_all(&dir);
    }
}
