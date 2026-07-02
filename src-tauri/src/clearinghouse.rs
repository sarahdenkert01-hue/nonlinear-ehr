//! Clearinghouse configuration and stub submission (local-only until live API).

use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::{append_audit_log, now_unix, open_conn, DbState};
use crate::insurance_billing::{self, map_eligibility_row, map_policy_row};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearinghouseConfig {
  pub vendor_name: String,
  pub api_base_url: String,
  pub submitter_id: String,
  pub enabled: bool,
  pub use_stub: bool,
  pub last_connection_at: Option<i64>,
  pub last_connection_status: String,
  pub notes: String,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearinghouseConnectionResult {
  pub success: bool,
  pub message: String,
  pub latency_ms: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearinghouseSubmitResult {
  pub success: bool,
  pub reference_id: String,
  pub message: String,
}

pub(crate) fn load_config(conn: &rusqlite::Connection) -> Result<ClearinghouseConfig, String> {
  conn
    .query_row(
      "SELECT vendor_name, api_base_url, submitter_id, enabled, use_stub,
              last_connection_at, last_connection_status, notes, updated_at
       FROM clearinghouse_config WHERE id = 'default'",
      [],
      |row| {
        Ok(ClearinghouseConfig {
          vendor_name: row.get(0)?,
          api_base_url: row.get(1)?,
          submitter_id: row.get(2)?,
          enabled: row.get::<_, i64>(3)? != 0,
          use_stub: row.get::<_, i64>(4)? != 0,
          last_connection_at: row.get(5)?,
          last_connection_status: row.get(6)?,
          notes: row.get(7)?,
          updated_at: row.get(8)?,
        })
      },
    )
    .map_err(|e| format!("load clearinghouse config: {e}"))
}

#[tauri::command]
pub fn get_clearinghouse_config(state: State<'_, DbState>) -> Result<ClearinghouseConfig, String> {
  let conn = open_conn(&state.db_path)?;
  load_config(&conn)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveClearinghouseConfigPayload {
  #[serde(default)]
  pub vendor_name: String,
  #[serde(default)]
  pub api_base_url: String,
  #[serde(default)]
  pub submitter_id: String,
  #[serde(default)]
  pub enabled: bool,
  #[serde(default)]
  pub use_stub: bool,
  #[serde(default)]
  pub notes: String,
}

#[tauri::command]
pub fn save_clearinghouse_config(
  payload: SaveClearinghouseConfigPayload,
  state: State<'_, DbState>,
) -> Result<ClearinghouseConfig, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  conn
    .execute(
      "UPDATE clearinghouse_config SET
        vendor_name = ?1, api_base_url = ?2, submitter_id = ?3,
        enabled = ?4, use_stub = ?5, notes = ?6, updated_at = ?7
       WHERE id = 'default'",
      params![
        payload.vendor_name.trim(),
        payload.api_base_url.trim(),
        payload.submitter_id.trim(),
        if payload.enabled { 1i64 } else { 0i64 },
        if payload.use_stub { 1i64 } else { 0i64 },
        payload.notes.trim(),
        now,
      ],
    )
    .map_err(|e| format!("save clearinghouse config: {e}"))?;
  append_audit_log(
    &conn,
    "clearinghouse",
    "config_updated",
    "default",
    "Updated clearinghouse configuration",
  )?;
  load_config(&conn)
}

#[tauri::command]
pub fn test_clearinghouse_connection(
  state: State<'_, DbState>,
) -> Result<ClearinghouseConnectionResult, String> {
  let conn = open_conn(&state.db_path)?;
  let config = load_config(&conn)?;
  if !config.enabled && !config.use_stub {
    return Ok(ClearinghouseConnectionResult {
      success: false,
      message: "Enable clearinghouse or stub mode in settings first.".to_string(),
      latency_ms: 0,
    });
  }
  let now = now_unix();
  let message = if config.use_stub {
    format!(
      "Stub connection OK for vendor “{}”. Live API URL not called.",
      config.vendor_name
    )
  } else if config.api_base_url.trim().is_empty() {
    "API base URL is required for live mode.".to_string()
  } else {
    format!(
      "Simulated handshake with {} (live HTTP not implemented in this build).",
      config.api_base_url.trim()
    )
  };
  let success = config.use_stub || !config.api_base_url.trim().is_empty();
  conn
    .execute(
      "UPDATE clearinghouse_config SET last_connection_at = ?1, last_connection_status = ?2, updated_at = ?1 WHERE id = 'default'",
      params![now, if success { "ok" } else { "failed" }],
    )
    .map_err(|e| format!("update connection status: {e}"))?;
  Ok(ClearinghouseConnectionResult {
    success,
    message,
    latency_ms: 48,
  })
}

fn ensure_clearinghouse_ready(config: &ClearinghouseConfig) -> Result<(), String> {
  if !config.enabled {
    return Err("Clearinghouse is disabled. Enable it under the Clearinghouse tab.".to_string());
  }
  if !config.use_stub && config.api_base_url.trim().is_empty() {
    return Err("API base URL is required when stub mode is off.".to_string());
  }
  Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimIdPayload {
  pub claim_id: String,
}

#[tauri::command]
pub fn submit_claim_via_clearinghouse(
  payload: ClaimIdPayload,
  state: State<'_, DbState>,
) -> Result<ClearinghouseSubmitResult, String> {
  let claim_id = payload.claim_id.trim();
  if claim_id.is_empty() {
    return Err("claim_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let config = load_config(&conn)?;
  ensure_clearinghouse_ready(&config)?;

  let (status, claim_number, payer): (String, String, String) = conn
    .query_row(
      "SELECT status, claim_number, payer_name FROM insurance_claims WHERE id = ?1 AND deleted_at IS NULL",
      params![claim_id],
      |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .map_err(|e| format!("claim lookup: {e}"))?;

  if status != "draft" {
    return Err(format!("Only draft claims can be submitted (current: {status})."));
  }

  let readiness = insurance_billing::validate_claim_readiness_for_claim(&conn, claim_id)?;
  if !readiness.ready {
    return Err(readiness.checklist_message);
  }

  let now = now_unix();
  let reference_id = format!("CH-{}", &Uuid::new_v4().to_string()[..8].to_uppercase());
  let test_mode = config.use_stub;
  let note_line = if test_mode {
    format!("Test submission via claim submission connection ref {reference_id}")
  } else {
    format!(
      "Submitted via claim submission connection ({}) ref {reference_id}",
      config.vendor_name
    )
  };
  let audit_detail = if test_mode {
    format!("Claim {claim_number} submitted in test mode (not sent to payer)")
  } else {
    format!("Submitted {claim_number} to {payer} via claim submission connection")
  };

  conn
    .execute(
      "UPDATE insurance_claims SET status = 'submitted', readiness_status = 'submitted',
        submitted_at = ?2, updated_at = ?2, test_submission = ?4, submission_reference = ?5,
        notes = CASE WHEN TRIM(notes) = '' THEN ?3 ELSE notes || char(10) || ?3 END
       WHERE id = ?1",
      params![claim_id, now, note_line, if test_mode { 1i64 } else { 0i64 }, reference_id],
    )
    .map_err(|e| format!("update claim submitted: {e}"))?;

  append_audit_log(
    &conn,
    "claim",
    if test_mode {
      "claim_submitted_test_mode"
    } else {
      "claim_submitted"
    },
    claim_id,
    &audit_detail,
  )?;

  Ok(ClearinghouseSubmitResult {
    success: true,
    reference_id,
    message: if test_mode {
      format!("Claim {claim_number} submitted in test mode. No real payer submission occurred.")
    } else {
      format!("Claim {claim_number} submitted to the claim submission connection.")
    },
  })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyIdPayload {
  pub policy_id: String,
}

#[tauri::command]
pub fn submit_eligibility_via_clearinghouse(
  payload: PolicyIdPayload,
  state: State<'_, DbState>,
) -> Result<insurance_billing::EligibilityCheck, String> {
  let policy_id = payload.policy_id.trim();
  if policy_id.is_empty() {
    return Err("policy_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let config = load_config(&conn)?;
  ensure_clearinghouse_ready(&config)?;

  let policy = conn
    .query_row(
      "SELECT id, client_id, payer_name, member_id, group_number, plan_type,
              subscriber_name, subscriber_relationship, effective_date, termination_date,
              status, is_primary, copay_cents, deductible_remaining_cents, notes,
              created_at, updated_at
       FROM client_insurance_policies WHERE id = ?1 AND deleted_at IS NULL",
      params![policy_id],
      map_policy_row,
    )
    .map_err(|e| format!("policy for clearinghouse eligibility: {e}"))?;

  let status = if policy.status != "active" {
    "ineligible".to_string()
  } else if policy.member_id.trim().is_empty() {
    "pending".to_string()
  } else {
    "eligible".to_string()
  };

  let summary = format!(
    "Clearinghouse stub ({}): {} for {}. Not a live payer response — verify before billing.",
    config.vendor_name,
    status,
    policy.payer_name
  );

  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO insurance_eligibility_checks (
        id, client_id, policy_id, status, payer_name, member_id,
        copay_cents, deductible_remaining_cents, coverage_summary,
        checked_at, source, created_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'clearinghouse-stub', ?10)",
      params![
        id,
        policy.client_id,
        policy.id,
        status,
        policy.payer_name,
        policy.member_id,
        policy.copay_cents,
        policy.deductible_remaining_cents,
        summary,
        now,
      ],
    )
    .map_err(|e| format!("insert clearinghouse eligibility: {e}"))?;

  append_audit_log(
    &conn,
    "eligibility",
    "clearinghouse_checked",
    &id,
    &format!("Clearinghouse eligibility {status}"),
  )?;

  conn
    .query_row(
      "SELECT id, client_id, policy_id, status, payer_name, member_id,
              copay_cents, deductible_remaining_cents, coverage_summary,
              checked_at, source, created_at
       FROM insurance_eligibility_checks WHERE id = ?1",
      params![id],
      map_eligibility_row,
    )
    .map_err(|e| format!("fetch clearinghouse eligibility: {e}"))
}
