//! Local Ollama integration and Smart Notes setup (prefs next to the SQLite DB).

use crate::db::DbState;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tauri::State;

/// Default lightweight model for Smart Notes (override via prefs or env).
pub const RECOMMENDED_MODEL: &str = "phi3:mini";

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct AiPrefs {
  #[serde(default)]
  pub ollama_model: Option<String>,
  #[serde(default)]
  pub ollama_host: Option<String>,
}

fn prefs_path(db_path: &Path) -> PathBuf {
  db_path
    .parent()
    .unwrap_or_else(|| Path::new("."))
    .join("local_ai_prefs.json")
}

pub fn load_prefs(db_path: &Path) -> AiPrefs {
  let p = prefs_path(db_path);
  std::fs::read_to_string(&p)
    .ok()
    .and_then(|s| serde_json::from_str(&s).ok())
    .unwrap_or_default()
}

pub fn save_prefs(db_path: &Path, prefs: &AiPrefs) -> Result<(), String> {
  let p = prefs_path(db_path);
  if let Some(dir) = p.parent() {
    std::fs::create_dir_all(dir).map_err(|e| format!("create prefs dir: {e}"))?;
  }
  let raw = serde_json::to_string_pretty(prefs).map_err(|e| format!("encode prefs: {e}"))?;
  std::fs::write(&p, raw).map_err(|e| format!("write prefs: {e}"))?;
  Ok(())
}

pub fn resolve_ollama_host(db_path: &Path) -> String {
  if let Some(h) = load_prefs(db_path).ollama_host.as_ref() {
    let t = h.trim();
    if !t.is_empty() {
      return t.trim_end_matches('/').to_string();
    }
  }
  env::var("OLLAMA_HOST")
    .or_else(|_| env::var("NONLINEAR_OLLAMA_HOST"))
    .unwrap_or_else(|_| "http://127.0.0.1:11434".to_string())
    .trim_end_matches('/')
    .to_string()
}

pub fn resolve_ollama_model(db_path: &Path) -> String {
  if let Some(m) = load_prefs(db_path).ollama_model.as_ref() {
    let t = m.trim();
    if !t.is_empty() {
      return t.to_string();
    }
  }
  env::var("OLLAMA_MODEL")
    .or_else(|_| env::var("NONLINEAR_OLLAMA_MODEL"))
    .unwrap_or_else(|_| RECOMMENDED_MODEL.to_string())
    .trim()
    .to_string()
}

#[derive(Debug, Deserialize)]
struct OllamaGenerateResponse {
  #[serde(default)]
  response: String,
  #[serde(default)]
  error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TagsModel {
  name: String,
}

#[derive(Debug, Deserialize)]
struct TagsResponse {
  #[serde(default)]
  models: Vec<TagsModel>,
}

pub fn ollama_cli_available() -> bool {
  Command::new("ollama")
    .arg("--version")
    .output()
    .map(|o| o.status.success())
    .unwrap_or(false)
}

async fn fetch_installed_models(host: &str) -> Result<Vec<String>, String> {
  let url = format!("{host}/api/tags");
  let client = reqwest::Client::builder()
    .timeout(Duration::from_secs(8))
    .build()
    .map_err(|e| format!("client: {e}"))?;
  let response = client.get(&url).send().await.map_err(|e| e.to_string())?;
  if !response.status().is_success() {
    return Err(format!("tags HTTP {}", response.status()));
  }
  let body = response.text().await.map_err(|e| e.to_string())?;
  let parsed: TagsResponse = serde_json::from_str(&body).map_err(|e| format!("tags json: {e}"))?;
  Ok(parsed.models.into_iter().map(|m| m.name).collect())
}

/// Returns true if `configured` is installed (exact match or same base name family).
fn model_is_available(installed: &[String], configured: &str) -> bool {
  let cfg = configured.trim();
  if cfg.is_empty() {
    return false;
  }
  if installed.iter().any(|n| n == cfg) {
    return true;
  }
  let base = cfg.split(':').next().unwrap_or(cfg).to_lowercase();
  installed.iter().any(|n| {
    let nb = n.split(':').next().unwrap_or(n).to_lowercase();
    nb == base
  })
}

#[derive(Debug, Serialize, Clone)]
pub struct LocalAiStatus {
  pub status: String,
  pub ollama_host: String,
  pub configured_model: String,
  pub installed_models: Vec<String>,
  pub binary_found: bool,
}

#[tauri::command]
pub async fn check_local_ai_status(state: State<'_, DbState>) -> Result<LocalAiStatus, String> {
  let db_path = &state.db_path;
  let host = resolve_ollama_host(db_path);
  let configured_model = resolve_ollama_model(db_path);
  let binary_found = ollama_cli_available();

  let tags = fetch_installed_models(&host).await;
  let (status, installed_models) = match tags {
    Ok(models) => {
      if model_is_available(&models, &configured_model) {
        ("ready".to_string(), models)
      } else if models.is_empty() {
        ("no_model".to_string(), models)
      } else {
        ("no_model".to_string(), models)
      }
    }
    Err(_) => {
      if !binary_found {
        ("not_installed".to_string(), vec![])
      } else {
        ("not_running".to_string(), vec![])
      }
    }
  };

  Ok(LocalAiStatus {
    status,
    ollama_host: host,
    configured_model,
    installed_models,
    binary_found,
  })
}

#[tauri::command]
pub fn set_local_ai_model(model: String, state: State<'_, DbState>) -> Result<(), String> {
  let mut prefs = load_prefs(&state.db_path);
  prefs.ollama_model = Some(model.trim().to_string());
  save_prefs(&state.db_path, &prefs)
}

#[derive(Debug, Deserialize)]
pub struct LocalAiPrefsUpdate {
  pub host: String,
  pub model: String,
}

/// Save advanced engine URL and model tag (empty strings clear saved overrides).
#[tauri::command]
pub fn update_local_ai_prefs(payload: LocalAiPrefsUpdate, state: State<'_, DbState>) -> Result<(), String> {
  let mut prefs = load_prefs(&state.db_path);
  let h = payload.host.trim();
  prefs.ollama_host = if h.is_empty() { None } else { Some(h.to_string()) };
  let m = payload.model.trim();
  prefs.ollama_model = if m.is_empty() { None } else { Some(m.to_string()) };
  save_prefs(&state.db_path, &prefs)
}

#[tauri::command]
pub fn try_start_ollama_engine() -> Result<(), String> {
  if cfg!(target_os = "macos") {
    Command::new("open")
      .args(["-a", "Ollama"])
      .status()
      .map_err(|e| format!("Could not start Ollama: {e}"))?;
    return Ok(());
  }
  if cfg!(target_os = "windows") {
    Command::new("cmd")
      .args(["/C", "start", "", "ollama"])
      .status()
      .map_err(|e| format!("Could not start Ollama: {e}"))?;
    return Ok(());
  }
  let _ = Command::new("systemctl")
    .args(["--user", "start", "ollama"])
    .status();
  Ok(())
}

/// Opens the official AI engine download page in the default browser.
///
/// We intentionally do **not** attempt to install the engine from the app.
#[tauri::command]
pub fn open_ai_engine_download_page() -> Result<(), String> {
  let url = "https://ollama.com/download";
  if cfg!(target_os = "macos") {
    Command::new("open")
      .arg(url)
      .status()
      .map_err(|e| format!("Could not open download page: {e}"))?;
    return Ok(());
  }
  if cfg!(target_os = "windows") {
    Command::new("cmd")
      .args(["/C", "start", "", url])
      .status()
      .map_err(|e| format!("Could not open download page: {e}"))?;
    return Ok(());
  }
  Command::new("xdg-open")
    .arg(url)
    .status()
    .map_err(|e| format!("Could not open download page: {e}"))?;
  Ok(())
}

#[tauri::command]
pub async fn pull_local_ai_model(state: State<'_, DbState>) -> Result<(), String> {
  let db_path = state.db_path.clone();
  let model = resolve_ollama_model(&db_path);
  tokio::task::spawn_blocking(move || {
    Command::new("ollama")
      .args(["pull", &model])
      .status()
      .map_err(|_| "Could not run the model installer.".to_string())
      .and_then(|st| {
        if st.success() {
          Ok(())
        } else {
          Err("Model download failed.".to_string())
        }
      })
  })
  .await
  .map_err(|e| format!("Model download task failed: {e}"))??;
  Ok(())
}

#[tauri::command]
pub async fn verify_local_ai(state: State<'_, DbState>) -> Result<(), String> {
  let db_path = state.db_path.clone();
  ollama_generate(
    &db_path,
    "Reply with exactly the single word: OK".to_string(),
    45,
  )
  .await
  .map(|_| ())
}

/// Returns trimmed model reply for display in Advanced diagnostics.
#[tauri::command]
pub async fn test_smart_notes_engine(state: State<'_, DbState>) -> Result<String, String> {
  let db_path = state.db_path.clone();
  ollama_generate(
    &db_path,
    "Reply with exactly the single word: OK".to_string(),
    60,
  )
  .await
}

/// Low-level Ollama `/api/generate` used by note generation and verification.
pub async fn ollama_generate(
  db_path: &Path,
  prompt: String,
  timeout_secs: u64,
) -> Result<String, String> {
  let base = resolve_ollama_host(db_path);
  let model = resolve_ollama_model(db_path);
  let url = format!("{base}/api/generate");
  let request_body = json!({
    "model": &model,
    "prompt": prompt,
    "stream": false
  });

  let client = reqwest::Client::builder()
    .timeout(Duration::from_secs(timeout_secs))
    .build()
    .map_err(|e| format!("HTTP client build failed: {e}"))?;

  let response = client
    .post(&url)
    .json(&request_body)
    .send()
    .await
    .map_err(|e| {
      if e.is_timeout() {
        format!(
          "Ollama timed out after {timeout_secs}s calling {url}. Try a smaller model or check Smart Notes setup."
        )
      } else if e.is_connect() {
        format!(
          "Could not connect to Ollama at {base}. Start the Ollama app or open Smart Notes setup. ({e})"
        )
      } else {
        format!("Ollama request failed ({url}): {e}")
      }
    })?;

  let status = response.status();
  let body = response
    .text()
    .await
    .map_err(|e| format!("Failed to read Ollama response body: {e}"))?;

  if !status.is_success() {
    return Err(format!(
      "Ollama returned HTTP {} at {}. Body (truncated): {}",
      status.as_u16(),
      url,
      body.chars().take(400).collect::<String>()
    ));
  }

  let parsed: OllamaGenerateResponse = serde_json::from_str(&body).map_err(|e| {
    format!(
      "Ollama returned invalid JSON ({e}). Body starts: {}",
      body.chars().take(240).collect::<String>()
    )
  })?;

  if let Some(err) = parsed.error.filter(|s| !s.trim().is_empty()) {
    return Err(format!(
      "Ollama error for model `{model}`: {err}. Open Smart Notes setup to fix."
    ));
  }

  let out = parsed.response.trim().to_string();
  if out.is_empty() {
    return Err(format!(
      "Ollama returned an empty response for model `{model}`. Open Smart Notes setup."
    ));
  }

  Ok(out)
}
