//! Client insurance, eligibility, invoices, and claims (local SQLite).

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;
use uuid::Uuid;

use crate::billing;
use crate::db::{append_audit_log, now_unix, open_conn, DbState};

fn norm_policy_status(s: &str) -> String {
  match s.trim().to_lowercase().as_str() {
    "inactive" => "inactive".to_string(),
    "pending" => "pending".to_string(),
    _ => "active".to_string(),
  }
}

fn norm_eligibility_status(s: &str) -> String {
  match s.trim().to_lowercase().as_str() {
    "eligible" => "eligible".to_string(),
    "ineligible" => "ineligible".to_string(),
    "pending" => "pending".to_string(),
    _ => "unknown".to_string(),
  }
}

fn norm_invoice_status(s: &str) -> String {
  match s.trim().to_lowercase().as_str() {
    "issued" => "issued".to_string(),
    "paid" => "paid".to_string(),
    "partial" => "partial".to_string(),
    "void" => "void".to_string(),
    _ => "draft".to_string(),
  }
}

fn norm_claim_status(s: &str) -> String {
  match s.trim().to_lowercase().as_str() {
    "submitted" => "submitted".to_string(),
    "accepted" => "accepted".to_string(),
    "denied" => "denied".to_string(),
    "paid" => "paid".to_string(),
    "partial" => "partial".to_string(),
    "appealed" => "appealed".to_string(),
    _ => "draft".to_string(),
  }
}


fn parse_diagnosis_codes(json: &str) -> Vec<String> {
  serde_json::from_str::<Vec<String>>(json)
    .unwrap_or_default()
    .into_iter()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
    .collect()
}

fn diagnosis_codes_to_json(codes: &[String]) -> String {
  serde_json::to_string(codes).unwrap_or_else(|_| "[]".to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientInsurancePolicy {
  pub id: String,
  pub client_id: String,
  pub payer_name: String,
  pub member_id: String,
  pub group_number: String,
  pub plan_type: String,
  pub subscriber_name: String,
  pub subscriber_relationship: String,
  pub effective_date: String,
  pub termination_date: String,
  pub status: String,
  pub is_primary: bool,
  pub copay_cents: Option<i64>,
  pub deductible_remaining_cents: Option<i64>,
  pub notes: String,
  pub created_at: i64,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EligibilityCheck {
  pub id: String,
  pub client_id: String,
  pub policy_id: Option<String>,
  pub status: String,
  pub payer_name: String,
  pub member_id: String,
  pub copay_cents: Option<i64>,
  pub deductible_remaining_cents: Option<i64>,
  pub coverage_summary: String,
  pub checked_at: i64,
  pub source: String,
  pub created_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingInvoice {
  pub id: String,
  pub client_id: String,
  pub appointment_id: Option<String>,
  pub policy_id: Option<String>,
  pub invoice_number: String,
  pub status: String,
  pub total_cents: i64,
  pub amount_paid_cents: i64,
  pub client_responsibility_cents: i64,
  pub insurance_expected_cents: i64,
  pub issued_at: Option<i64>,
  pub due_at: Option<i64>,
  pub paid_at: Option<i64>,
  pub memo: String,
  pub created_at: i64,
  pub updated_at: i64,
}

pub(crate) const CLAIM_SELECT: &str = "id, client_id, appointment_id, invoice_id, policy_id, claim_number, status,
            service_code, service_date, billed_cents, allowed_cents, paid_cents,
            patient_responsibility_cents, payer_name, member_id,
            submitted_at, adjudicated_at, denial_reason, notes, created_at, updated_at,
            readiness_status, diagnosis_codes_json, place_of_service, rendering_clinician,
            service_modifiers_json, payer_note, denial_next_action, test_submission, submission_reference";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InsuranceClaim {
  pub id: String,
  pub client_id: String,
  pub appointment_id: Option<String>,
  pub invoice_id: Option<String>,
  pub policy_id: Option<String>,
  pub claim_number: String,
  pub status: String,
  pub service_code: String,
  pub service_date: i64,
  pub billed_cents: i64,
  pub allowed_cents: Option<i64>,
  pub paid_cents: Option<i64>,
  pub patient_responsibility_cents: i64,
  pub payer_name: String,
  pub member_id: String,
  pub submitted_at: Option<i64>,
  pub adjudicated_at: Option<i64>,
  pub denial_reason: String,
  pub notes: String,
  pub created_at: i64,
  pub updated_at: i64,
  pub readiness_status: String,
  pub diagnosis_codes_json: String,
  pub place_of_service: String,
  pub rendering_clinician: String,
  pub service_modifiers_json: String,
  pub payer_note: String,
  pub denial_next_action: String,
  pub test_submission: bool,
  pub submission_reference: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingWorkbenchSummary {
  pub active_policies: i64,
  pub eligible_clients: i64,
  pub draft_invoices: i64,
  pub open_claims: i64,
  pub outstanding_client_balance_cents: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientBillingProfile {
  pub client_id: String,
  pub policies: Vec<ClientInsurancePolicy>,
  pub latest_eligibility: Option<EligibilityCheck>,
  pub open_invoice_count: i64,
  pub open_claim_count: i64,
}

pub(crate) fn latest_eligibility_for_client(
  conn: &Connection,
  client_id: &str,
) -> Result<Option<EligibilityCheck>, String> {
  conn
    .query_row(
      "SELECT id, client_id, policy_id, status, payer_name, member_id,
              copay_cents, deductible_remaining_cents, coverage_summary,
              checked_at, source, created_at
       FROM insurance_eligibility_checks
       WHERE client_id = ?1
       ORDER BY checked_at DESC, created_at DESC
       LIMIT 1",
      params![client_id],
      map_eligibility_row,
    )
    .optional()
    .map_err(|e| format!("latest eligibility: {e}"))
}

pub(crate) fn primary_policy_for_client(
  conn: &Connection,
  client_id: &str,
) -> Result<Option<ClientInsurancePolicy>, String> {
  conn
    .query_row(
      "SELECT id, client_id, payer_name, member_id, group_number, plan_type,
              subscriber_name, subscriber_relationship, effective_date, termination_date,
              status, is_primary, copay_cents, deductible_remaining_cents, notes,
              created_at, updated_at
       FROM client_insurance_policies
       WHERE client_id = ?1 AND deleted_at IS NULL
       ORDER BY is_primary DESC, updated_at DESC
       LIMIT 1",
      params![client_id],
      map_policy_row,
    )
    .optional()
    .map_err(|e| format!("primary policy: {e}"))
}

pub(crate) fn map_policy_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ClientInsurancePolicy> {
  Ok(ClientInsurancePolicy {
    id: row.get(0)?,
    client_id: row.get(1)?,
    payer_name: row.get(2)?,
    member_id: row.get(3)?,
    group_number: row.get(4)?,
    plan_type: row.get(5)?,
    subscriber_name: row.get(6)?,
    subscriber_relationship: row.get(7)?,
    effective_date: row.get(8)?,
    termination_date: row.get(9)?,
    status: row.get(10)?,
    is_primary: row.get::<_, i64>(11)? != 0,
    copay_cents: row.get(12)?,
    deductible_remaining_cents: row.get(13)?,
    notes: row.get(14)?,
    created_at: row.get(15)?,
    updated_at: row.get(16)?,
  })
}

pub(crate) fn map_eligibility_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<EligibilityCheck> {
  Ok(EligibilityCheck {
    id: row.get(0)?,
    client_id: row.get(1)?,
    policy_id: row.get(2)?,
    status: row.get(3)?,
    payer_name: row.get(4)?,
    member_id: row.get(5)?,
    copay_cents: row.get(6)?,
    deductible_remaining_cents: row.get(7)?,
    coverage_summary: row.get(8)?,
    checked_at: row.get(9)?,
    source: row.get(10)?,
    created_at: row.get(11)?,
  })
}

pub(crate) fn map_invoice_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<BillingInvoice> {
  Ok(BillingInvoice {
    id: row.get(0)?,
    client_id: row.get(1)?,
    appointment_id: row.get(2)?,
    policy_id: row.get(3)?,
    invoice_number: row.get(4)?,
    status: row.get(5)?,
    total_cents: row.get(6)?,
    amount_paid_cents: row.get(7)?,
    client_responsibility_cents: row.get(8)?,
    insurance_expected_cents: row.get(9)?,
    issued_at: row.get(10)?,
    due_at: row.get(11)?,
    paid_at: row.get(12)?,
    memo: row.get(13)?,
    created_at: row.get(14)?,
    updated_at: row.get(15)?,
  })
}

pub(crate) fn map_claim_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<InsuranceClaim> {
  Ok(InsuranceClaim {
    id: row.get(0)?,
    client_id: row.get(1)?,
    appointment_id: row.get(2)?,
    invoice_id: row.get(3)?,
    policy_id: row.get(4)?,
    claim_number: row.get(5)?,
    status: row.get(6)?,
    service_code: row.get(7)?,
    service_date: row.get(8)?,
    billed_cents: row.get(9)?,
    allowed_cents: row.get(10)?,
    paid_cents: row.get(11)?,
    patient_responsibility_cents: row.get(12)?,
    payer_name: row.get(13)?,
    member_id: row.get(14)?,
    submitted_at: row.get(15)?,
    adjudicated_at: row.get(16)?,
    denial_reason: row.get(17)?,
    notes: row.get(18)?,
    created_at: row.get(19)?,
    updated_at: row.get(20)?,
    readiness_status: row.get(21)?,
    diagnosis_codes_json: row.get(22)?,
    place_of_service: row.get(23)?,
    rendering_clinician: row.get(24)?,
    service_modifiers_json: row.get(25)?,
    payer_note: row.get(26)?,
    denial_next_action: row.get(27)?,
    test_submission: row.get::<_, i64>(28)? != 0,
    submission_reference: row.get(29)?,
  })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientIdPayload {
  pub client_id: String,
}

#[tauri::command]
pub fn get_billing_workbench_summary(
  state: State<'_, DbState>,
) -> Result<BillingWorkbenchSummary, String> {
  let conn = open_conn(&state.db_path)?;
  let active_policies: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM client_insurance_policies WHERE deleted_at IS NULL AND status = 'active'",
      [],
      |r| r.get(0),
    )
    .map_err(|e| format!("count policies: {e}"))?;
  let eligible_clients: i64 = conn
    .query_row(
      "SELECT COUNT(DISTINCT client_id) FROM insurance_eligibility_checks WHERE status = 'eligible'",
      [],
      |r| r.get(0),
    )
    .map_err(|e| format!("count eligible: {e}"))?;
  let draft_invoices: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM billing_invoices WHERE deleted_at IS NULL AND status IN ('draft', 'issued', 'partial')",
      [],
      |r| r.get(0),
    )
    .map_err(|e| format!("count invoices: {e}"))?;
  let open_claims: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM insurance_claims WHERE deleted_at IS NULL AND status NOT IN ('paid', 'denied')",
      [],
      |r| r.get(0),
    )
    .map_err(|e| format!("count claims: {e}"))?;
  let outstanding: i64 = conn
    .query_row(
      "SELECT COALESCE(SUM(client_responsibility_cents - amount_paid_cents), 0)
       FROM billing_invoices
       WHERE deleted_at IS NULL AND status IN ('issued', 'partial')",
      [],
      |r| r.get(0),
    )
    .map_err(|e| format!("outstanding balance: {e}"))?;
  Ok(BillingWorkbenchSummary {
    active_policies,
    eligible_clients,
    draft_invoices,
    open_claims,
    outstanding_client_balance_cents: outstanding.max(0),
  })
}

#[tauri::command]
pub fn get_client_billing_profile(
  payload: ClientIdPayload,
  state: State<'_, DbState>,
) -> Result<ClientBillingProfile, String> {
  let client_id = payload.client_id.trim();
  if client_id.is_empty() {
    return Err("client_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let policies = list_policies_inner(&conn, client_id)?;
  let latest_eligibility = latest_eligibility_for_client(&conn, client_id)?;
  let open_invoice_count: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM billing_invoices WHERE client_id = ?1 AND deleted_at IS NULL AND status IN ('draft', 'issued', 'partial')",
      params![client_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("open invoices: {e}"))?;
  let open_claim_count: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM insurance_claims WHERE client_id = ?1 AND deleted_at IS NULL AND status NOT IN ('paid')",
      params![client_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("open claims: {e}"))?;
  Ok(ClientBillingProfile {
    client_id: client_id.to_string(),
    policies,
    latest_eligibility,
    open_invoice_count,
    open_claim_count,
  })
}

fn list_policies_inner(conn: &Connection, client_id: &str) -> Result<Vec<ClientInsurancePolicy>, String> {
  let mut stmt = conn
    .prepare(
      "SELECT id, client_id, payer_name, member_id, group_number, plan_type,
              subscriber_name, subscriber_relationship, effective_date, termination_date,
              status, is_primary, copay_cents, deductible_remaining_cents, notes,
              created_at, updated_at
       FROM client_insurance_policies
       WHERE client_id = ?1 AND deleted_at IS NULL
       ORDER BY is_primary DESC, payer_name ASC",
    )
    .map_err(|e| format!("prepare policies: {e}"))?;
  let rows = stmt
    .query_map(params![client_id], map_policy_row)
    .map_err(|e| format!("query policies: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect policies: {e}"))
}

#[tauri::command]
pub fn list_client_insurance_policies(
  payload: ClientIdPayload,
  state: State<'_, DbState>,
) -> Result<Vec<ClientInsurancePolicy>, String> {
  let client_id = payload.client_id.trim();
  if client_id.is_empty() {
    return Err("client_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  list_policies_inner(&conn, client_id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveInsurancePolicyPayload {
  pub id: Option<String>,
  pub client_id: String,
  pub payer_name: String,
  #[serde(default)]
  pub member_id: String,
  #[serde(default)]
  pub group_number: String,
  #[serde(default)]
  pub plan_type: String,
  #[serde(default)]
  pub subscriber_name: String,
  #[serde(default)]
  pub subscriber_relationship: String,
  #[serde(default)]
  pub effective_date: String,
  #[serde(default)]
  pub termination_date: String,
  #[serde(default)]
  pub status: String,
  #[serde(default)]
  pub is_primary: bool,
  #[serde(default)]
  pub copay_cents: Option<i64>,
  #[serde(default)]
  pub deductible_remaining_cents: Option<i64>,
  #[serde(default)]
  pub notes: String,
}

#[tauri::command]
pub fn save_client_insurance_policy(
  payload: SaveInsurancePolicyPayload,
  state: State<'_, DbState>,
) -> Result<ClientInsurancePolicy, String> {
  let client_id = payload.client_id.trim();
  if client_id.is_empty() {
    return Err("client_id is required".to_string());
  }
  let payer = payload.payer_name.trim();
  if payer.is_empty() {
    return Err("payer_name is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let status = norm_policy_status(&payload.status);
  let id = payload
    .id
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
    .unwrap_or_else(|| Uuid::new_v4().to_string());

  if payload.is_primary {
    conn
      .execute(
        "UPDATE client_insurance_policies SET is_primary = 0, updated_at = ?1 WHERE client_id = ?2 AND deleted_at IS NULL",
        params![now, client_id],
      )
      .map_err(|e| format!("clear primary flags: {e}"))?;
  }

  let exists: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM client_insurance_policies WHERE id = ?1",
      params![id],
      |r| r.get(0),
    )
    .map_err(|e| format!("policy exists: {e}"))?;

  if exists > 0 {
    conn
      .execute(
        "UPDATE client_insurance_policies SET
          payer_name = ?2, member_id = ?3, group_number = ?4, plan_type = ?5,
          subscriber_name = ?6, subscriber_relationship = ?7, effective_date = ?8,
          termination_date = ?9, status = ?10, is_primary = ?11, copay_cents = ?12,
          deductible_remaining_cents = ?13, notes = ?14, updated_at = ?15
         WHERE id = ?1 AND deleted_at IS NULL",
        params![
          id,
          payer,
          payload.member_id.trim(),
          payload.group_number.trim(),
          payload.plan_type.trim(),
          payload.subscriber_name.trim(),
          payload.subscriber_relationship.trim(),
          payload.effective_date.trim(),
          payload.termination_date.trim(),
          status,
          if payload.is_primary { 1i64 } else { 0i64 },
          payload.copay_cents,
          payload.deductible_remaining_cents,
          payload.notes.trim(),
          now,
        ],
      )
      .map_err(|e| format!("update policy: {e}"))?;
  } else {
    conn
      .execute(
        "INSERT INTO client_insurance_policies (
          id, client_id, payer_name, member_id, group_number, plan_type,
          subscriber_name, subscriber_relationship, effective_date, termination_date,
          status, is_primary, copay_cents, deductible_remaining_cents, notes,
          created_at, updated_at, deleted_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, NULL)",
        params![
          id,
          client_id,
          payer,
          payload.member_id.trim(),
          payload.group_number.trim(),
          payload.plan_type.trim(),
          payload.subscriber_name.trim(),
          payload.subscriber_relationship.trim(),
          payload.effective_date.trim(),
          payload.termination_date.trim(),
          status,
          if payload.is_primary { 1i64 } else { 0i64 },
          payload.copay_cents,
          payload.deductible_remaining_cents,
          payload.notes.trim(),
          now,
          now,
        ],
      )
      .map_err(|e| format!("insert policy: {e}"))?;
  }

  append_audit_log(
    &conn,
    "insurance_policy",
    if exists > 0 { "updated" } else { "created" },
    &id,
    &format!("Insurance policy for {payer}"),
  )?;

  conn
    .query_row(
      "SELECT id, client_id, payer_name, member_id, group_number, plan_type,
              subscriber_name, subscriber_relationship, effective_date, termination_date,
              status, is_primary, copay_cents, deductible_remaining_cents, notes,
              created_at, updated_at
       FROM client_insurance_policies WHERE id = ?1",
      params![id],
      map_policy_row,
    )
    .map_err(|e| format!("fetch saved policy: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyIdPayload {
  pub policy_id: String,
}

#[tauri::command]
pub fn soft_delete_client_insurance_policy(
  payload: PolicyIdPayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let id = payload.policy_id.trim();
  if id.is_empty() {
    return Err("policy_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  conn
    .execute(
      "UPDATE client_insurance_policies SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
      params![now, id],
    )
    .map_err(|e| format!("delete policy: {e}"))?;
  append_audit_log(&conn, "insurance_policy", "deleted", id, "Deleted insurance policy")?;
  Ok(())
}

fn parse_insurance_block_from_json(raw: &str) -> Option<(String, String, String)> {
  let v: Value = serde_json::from_str(raw).ok()?;
  let obj = v.as_object()?;
  for (_key, val) in obj {
    if let Some(block) = val.as_object() {
      if block.contains_key("payer") || block.contains_key("member_id") {
        let payer = block
          .get("payer")
          .and_then(|x| x.as_str())
          .unwrap_or("")
          .trim()
          .to_string();
        let member_id = block
          .get("member_id")
          .and_then(|x| x.as_str())
          .unwrap_or("")
          .trim()
          .to_string();
        let group = block
          .get("group")
          .and_then(|x| x.as_str())
          .unwrap_or("")
          .trim()
          .to_string();
        if !payer.is_empty() || !member_id.is_empty() {
          return Some((payer, member_id, group));
        }
      }
    }
  }
  None
}

#[tauri::command]
pub fn import_client_insurance_from_forms(
  payload: ClientIdPayload,
  state: State<'_, DbState>,
) -> Result<ClientInsurancePolicy, String> {
  let client_id = payload.client_id.trim();
  if client_id.is_empty() {
    return Err("client_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT cf.response_json
       FROM client_forms cf
       JOIN form_templates ft ON ft.id = cf.form_template_id
       WHERE cf.client_id = ?1
         AND cf.archived_at IS NULL
         AND cf.status IN ('completed', 'reviewed')
         AND (ft.slug = 'insurance_information' OR ft.category = 'Insurance')
       ORDER BY COALESCE(cf.completed_at, cf.updated_at) DESC
       LIMIT 20",
    )
    .map_err(|e| format!("prepare form import: {e}"))?;
  let rows = stmt
    .query_map(params![client_id], |row| row.get::<_, String>(0))
    .map_err(|e| format!("query forms import: {e}"))?;
  let mut imported: Option<(String, String, String)> = None;
  for row in rows {
    let json = row.map_err(|e| format!("read form json: {e}"))?;
    if let Some(parsed) = parse_insurance_block_from_json(&json) {
      imported = Some(parsed);
      break;
    }
  }
  let (payer, member_id, group) =
    imported.ok_or_else(|| "No completed insurance form responses found for this client.".to_string())?;

  save_client_insurance_policy(
    SaveInsurancePolicyPayload {
      id: None,
      client_id: client_id.to_string(),
      payer_name: payer,
      member_id,
      group_number: group,
      plan_type: "commercial".to_string(),
      subscriber_name: String::new(),
      subscriber_relationship: "self".to_string(),
      effective_date: String::new(),
      termination_date: String::new(),
      status: "active".to_string(),
      is_primary: true,
      copay_cents: None,
      deductible_remaining_cents: None,
      notes: "Imported from client insurance form.".to_string(),
    },
    state,
  )
}

#[tauri::command]
pub fn run_eligibility_check(
  payload: PolicyIdPayload,
  state: State<'_, DbState>,
) -> Result<EligibilityCheck, String> {
  let policy_id = payload.policy_id.trim();
  if policy_id.is_empty() {
    return Err("policy_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let policy = conn
    .query_row(
      "SELECT id, client_id, payer_name, member_id, group_number, plan_type,
              subscriber_name, subscriber_relationship, effective_date, termination_date,
              status, is_primary, copay_cents, deductible_remaining_cents, notes,
              created_at, updated_at
       FROM client_insurance_policies
       WHERE id = ?1 AND deleted_at IS NULL",
      params![policy_id],
      map_policy_row,
    )
    .map_err(|e| format!("policy for eligibility: {e}"))?;

  let status = if policy.status != "active" {
    "ineligible".to_string()
  } else if policy.payer_name.trim().is_empty() {
    "unknown".to_string()
  } else if policy.member_id.trim().is_empty() {
    "pending".to_string()
  } else {
    "eligible".to_string()
  };

  let summary = match status.as_str() {
    "eligible" => format!(
      "Active coverage with {}. Member ID on file. Local eligibility check only — verify with payer before billing.",
      policy.payer_name
    ),
    "pending" => "Payer on file but member ID is missing. Add member ID and re-check.".to_string(),
    "ineligible" => "Policy marked inactive or terminated.".to_string(),
    _ => "Insufficient payer information for eligibility.".to_string(),
  };

  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO insurance_eligibility_checks (
        id, client_id, policy_id, status, payer_name, member_id,
        copay_cents, deductible_remaining_cents, coverage_summary,
        checked_at, source, created_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'local', ?10)",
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
    .map_err(|e| format!("insert eligibility: {e}"))?;

  append_audit_log(
    &conn,
    "eligibility",
    "eligibility_checked",
    &id,
    &format!("Eligibility {status} for {}", policy.payer_name),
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
    .map_err(|e| format!("fetch eligibility: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListEligibilityParams {
  #[serde(default)]
  pub client_id: Option<String>,
  #[serde(default)]
  pub limit: Option<i64>,
}

#[tauri::command]
pub fn list_eligibility_checks(
  params: ListEligibilityParams,
  state: State<'_, DbState>,
) -> Result<Vec<EligibilityCheck>, String> {
  let conn = open_conn(&state.db_path)?;
  let limit = params.limit.unwrap_or(50).clamp(1, 200);
  let client_filter = params
    .client_id
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());

  let sql = if client_filter.is_some() {
    "SELECT id, client_id, policy_id, status, payer_name, member_id,
            copay_cents, deductible_remaining_cents, coverage_summary,
            checked_at, source, created_at
     FROM insurance_eligibility_checks
     WHERE client_id = ?1
     ORDER BY checked_at DESC
     LIMIT ?2"
  } else {
    "SELECT id, client_id, policy_id, status, payer_name, member_id,
            copay_cents, deductible_remaining_cents, coverage_summary,
            checked_at, source, created_at
     FROM insurance_eligibility_checks
     ORDER BY checked_at DESC
     LIMIT ?1"
  };

  let mut stmt = conn.prepare(sql).map_err(|e| format!("prepare eligibility list: {e}"))?;
  let rows = if let Some(ref cid) = client_filter {
    stmt.query_map(params![cid, limit], map_eligibility_row)
  } else {
    stmt.query_map(params![limit], map_eligibility_row)
  }
  .map_err(|e| format!("query eligibility list: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect eligibility: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListInvoicesParams {
  #[serde(default)]
  pub client_id: Option<String>,
  #[serde(default)]
  pub status: Option<String>,
  #[serde(default)]
  pub limit: Option<i64>,
}

#[tauri::command]
pub fn list_billing_invoices(
  params: ListInvoicesParams,
  state: State<'_, DbState>,
) -> Result<Vec<BillingInvoice>, String> {
  let conn = open_conn(&state.db_path)?;
  let limit = params.limit.unwrap_or(80).clamp(1, 300);
  let client_filter = params
    .client_id
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());
  let status_filter = params
    .status
    .as_ref()
    .map(|s| norm_invoice_status(s))
    .filter(|s| !s.is_empty() && s != "all");

  let mut sql = String::from(
    "SELECT id, client_id, appointment_id, policy_id, invoice_number, status,
            total_cents, amount_paid_cents, client_responsibility_cents, insurance_expected_cents,
            issued_at, due_at, paid_at, memo, created_at, updated_at
     FROM billing_invoices
     WHERE deleted_at IS NULL",
  );
  let mut bind_client = false;
  let mut bind_status = false;
  if client_filter.is_some() {
    sql.push_str(" AND client_id = ?1");
    bind_client = true;
  }
  if status_filter.is_some() {
    sql.push_str(if bind_client {
      " AND status = ?2"
    } else {
      " AND status = ?1"
    });
    bind_status = true;
  }
  sql.push_str(" ORDER BY created_at DESC LIMIT ?");
  sql.push_str(if bind_client && bind_status {
    "3"
  } else if bind_client || bind_status {
    "2"
  } else {
    "1"
  });

  let mut stmt = conn.prepare(&sql).map_err(|e| format!("prepare invoices: {e}"))?;
  let rows = match (client_filter.as_ref(), status_filter.as_ref()) {
    (Some(cid), Some(st)) => stmt.query_map(params![cid, st, limit], map_invoice_row),
    (Some(cid), None) => stmt.query_map(params![cid, limit], map_invoice_row),
    (None, Some(st)) => stmt.query_map(params![st, limit], map_invoice_row),
    (None, None) => stmt.query_map(params![limit], map_invoice_row),
  }
  .map_err(|e| format!("query invoices: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect invoices: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentIdPayload {
  pub appointment_id: String,
}

#[tauri::command]
pub fn create_invoice_from_appointment(
  payload: AppointmentIdPayload,
  state: State<'_, DbState>,
) -> Result<BillingInvoice, String> {
  let appointment_id = payload.appointment_id.trim();
  if appointment_id.is_empty() {
    return Err("appointment_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let (client_id, start_time): (String, i64) = conn
    .query_row(
      "SELECT client_id, start_time FROM appointments WHERE id = ?1 AND deleted_at IS NULL",
      params![appointment_id],
      |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map_err(|e| format!("appointment for invoice: {e}"))?;

  let existing: Option<String> = conn
    .query_row(
      "SELECT id FROM billing_invoices WHERE appointment_id = ?1 AND deleted_at IS NULL LIMIT 1",
      params![appointment_id],
      |r| r.get(0),
    )
    .optional()
    .map_err(|e| format!("invoice exists check: {e}"))?;
  if let Some(id) = existing {
    return Err(format!("An invoice already exists for this appointment ({id})."));
  }

  let billing = billing::resolve_billing_for_appointment(&conn, appointment_id)?;
  let policy = primary_policy_for_client(&conn, &client_id)?;
  let policy_id = policy.as_ref().map(|p| p.id.clone());
  let insurance_expected = if policy.is_some() && !billing.billing_no_charge {
    (billing.fee_cents - billing.client_owes_cents).max(0)
  } else {
    0
  };
  let client_resp = if billing.billing_no_charge {
    0
  } else {
    billing.client_owes_cents
  };

  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let invoice_number = format!("INV-{}", &id[..8].to_uppercase());
  let due_at = start_time + 30 * 86_400;

  conn
    .execute(
      "INSERT INTO billing_invoices (
        id, client_id, appointment_id, policy_id, invoice_number, status,
        total_cents, amount_paid_cents, client_responsibility_cents, insurance_expected_cents,
        issued_at, due_at, paid_at, memo, created_at, updated_at, deleted_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, 'draft', ?6, 0, ?7, ?8, NULL, ?9, NULL, '', ?10, ?10, NULL)",
      params![
        id,
        client_id,
        appointment_id,
        policy_id,
        invoice_number,
        billing.fee_cents,
        client_resp,
        insurance_expected,
        due_at,
        now,
      ],
    )
    .map_err(|e| format!("insert invoice: {e}"))?;

  append_audit_log(
    &conn,
    "invoice",
    "invoice_created_from_appointment",
    &id,
    "Invoice created from appointment",
  )?;
  let _ = append_balance_ledger(
    &conn,
    &client_id,
    "invoice_created",
    billing.fee_cents,
    "Invoice created from session",
    Some(appointment_id),
    Some(&id),
    None,
    None,
    now,
  );

  conn
    .query_row(
      "SELECT id, client_id, appointment_id, policy_id, invoice_number, status,
              total_cents, amount_paid_cents, client_responsibility_cents, insurance_expected_cents,
              issued_at, due_at, paid_at, memo, created_at, updated_at
       FROM billing_invoices WHERE id = ?1",
      params![id],
      map_invoice_row,
    )
    .map_err(|e| format!("fetch invoice: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInvoicePayload {
  pub id: String,
  #[serde(default)]
  pub status: Option<String>,
  #[serde(default)]
  pub amount_paid_cents: Option<i64>,
  #[serde(default)]
  pub memo: Option<String>,
}

#[tauri::command]
pub fn update_billing_invoice(
  payload: UpdateInvoicePayload,
  state: State<'_, DbState>,
) -> Result<BillingInvoice, String> {
  let id = payload.id.trim();
  if id.is_empty() {
    return Err("id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  if let Some(ref status) = payload.status {
    let st = norm_invoice_status(status);
    let issued_at: Option<i64> = if st == "issued" { Some(now) } else { None };
    let paid_at: Option<i64> = if st == "paid" { Some(now) } else { None };
    conn
      .execute(
        "UPDATE billing_invoices SET status = ?2, updated_at = ?3,
          issued_at = COALESCE(issued_at, ?4), paid_at = COALESCE(paid_at, ?5)
         WHERE id = ?1 AND deleted_at IS NULL",
        params![id, st, now, issued_at, paid_at],
      )
      .map_err(|e| format!("update invoice status: {e}"))?;
  }
  if let Some(paid) = payload.amount_paid_cents {
    conn
      .execute(
        "UPDATE billing_invoices SET amount_paid_cents = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, paid.max(0), now],
      )
      .map_err(|e| format!("update invoice paid: {e}"))?;
  }
  if let Some(ref memo) = payload.memo {
    conn
      .execute(
        "UPDATE billing_invoices SET memo = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, memo.trim(), now],
      )
      .map_err(|e| format!("update invoice memo: {e}"))?;
  }
  conn
    .query_row(
      "SELECT id, client_id, appointment_id, policy_id, invoice_number, status,
              total_cents, amount_paid_cents, client_responsibility_cents, insurance_expected_cents,
              issued_at, due_at, paid_at, memo, created_at, updated_at
       FROM billing_invoices WHERE id = ?1",
      params![id],
      map_invoice_row,
    )
    .map_err(|e| format!("fetch updated invoice: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListClaimsParams {
  #[serde(default)]
  pub client_id: Option<String>,
  #[serde(default)]
  pub status: Option<String>,
  #[serde(default)]
  pub limit: Option<i64>,
}

#[tauri::command]
pub fn list_insurance_claims(
  params: ListClaimsParams,
  state: State<'_, DbState>,
) -> Result<Vec<InsuranceClaim>, String> {
  let conn = open_conn(&state.db_path)?;
  let limit = params.limit.unwrap_or(80).clamp(1, 300);
  let client_filter = params
    .client_id
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());
  let status_filter = params
    .status
    .as_ref()
    .map(|s| norm_claim_status(s))
    .filter(|s| !s.is_empty() && s != "all");

  let mut sql = String::from("SELECT ");
  sql.push_str(CLAIM_SELECT);
  sql.push_str(
    " FROM insurance_claims
     WHERE deleted_at IS NULL",
  );
  if client_filter.is_some() {
    sql.push_str(" AND client_id = ?1");
  }
  if status_filter.is_some() {
    sql.push_str(if client_filter.is_some() {
      " AND status = ?2"
    } else {
      " AND status = ?1"
    });
  }
  sql.push_str(" ORDER BY created_at DESC LIMIT ?");
  sql.push_str(if client_filter.is_some() && status_filter.is_some() {
    "3"
  } else if client_filter.is_some() || status_filter.is_some() {
    "2"
  } else {
    "1"
  });

  let mut stmt = conn.prepare(&sql).map_err(|e| format!("prepare claims: {e}"))?;
  let rows = match (client_filter.as_ref(), status_filter.as_ref()) {
    (Some(cid), Some(st)) => stmt.query_map(params![cid, st, limit], map_claim_row),
    (Some(cid), None) => stmt.query_map(params![cid, limit], map_claim_row),
    (None, Some(st)) => stmt.query_map(params![st, limit], map_claim_row),
    (None, None) => stmt.query_map(params![limit], map_claim_row),
  }
  .map_err(|e| format!("query claims: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect claims: {e}"))
}

#[tauri::command]
pub fn create_claim_from_appointment(
  payload: AppointmentIdPayload,
  state: State<'_, DbState>,
) -> Result<InsuranceClaim, String> {
  let appointment_id = payload.appointment_id.trim();
  if appointment_id.is_empty() {
    return Err("appointment_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let (client_id, start_time): (String, i64) = conn
    .query_row(
      "SELECT client_id, start_time FROM appointments WHERE id = ?1 AND deleted_at IS NULL",
      params![appointment_id],
      |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map_err(|e| format!("appointment for claim: {e}"))?;

  let existing: Option<String> = conn
    .query_row(
      "SELECT id FROM insurance_claims WHERE appointment_id = ?1 AND deleted_at IS NULL LIMIT 1",
      params![appointment_id],
      |r| r.get(0),
    )
    .optional()
    .map_err(|e| format!("claim exists: {e}"))?;
  if let Some(id) = existing {
    return Err(format!("A claim already exists for this appointment ({id})."));
  }

  let readiness = validate_claim_readiness_for_appointment(&conn, appointment_id)?;
  if !readiness.ready {
    return Err(readiness.checklist_message);
  }

  let billing = billing::resolve_billing_for_appointment(&conn, appointment_id)?;
  let policy = primary_policy_for_client(&conn, &client_id)?;
  let clinical = load_appointment_clinical(&conn, appointment_id)?;
  let (policy_id, payer_name, member_id) = policy
    .as_ref()
    .map(|p| (Some(p.id.clone()), p.payer_name.clone(), p.member_id.clone()))
    .unwrap_or((None, billing.insurance_label.clone(), String::new()));

  let invoice_id: Option<String> = conn
    .query_row(
      "SELECT id FROM billing_invoices WHERE appointment_id = ?1 AND deleted_at IS NULL LIMIT 1",
      params![appointment_id],
      |r| r.get(0),
    )
    .optional()
    .map_err(|e| format!("invoice for claim: {e}"))?;

  let patient_resp = if billing.billing_no_charge {
    0
  } else {
    billing.client_owes_cents
  };

  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let claim_number = format!("CLM-{}", &id[..8].to_uppercase());

  conn
    .execute(
      "INSERT INTO insurance_claims (
        id, client_id, appointment_id, invoice_id, policy_id, claim_number, status,
        service_code, service_date, billed_cents, allowed_cents, paid_cents,
        patient_responsibility_cents, payer_name, member_id,
        submitted_at, adjudicated_at, denial_reason, notes, created_at, updated_at, deleted_at,
        readiness_status, diagnosis_codes_json, place_of_service, rendering_clinician,
        service_modifiers_json, payer_note, denial_next_action, test_submission, submission_reference
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'draft', ?7, ?8, ?9, NULL, NULL, ?10, ?11, ?12,
                NULL, NULL, '', '', ?13, ?13, NULL, 'ready_to_submit', ?14, ?15, ?16, ?17, '', '', 0, '')",
      params![
        id,
        client_id,
        appointment_id,
        invoice_id,
        policy_id,
        claim_number,
        billing.service_code,
        start_time,
        billing.fee_cents,
        patient_resp,
        payer_name,
        member_id,
        now,
        clinical.diagnosis_codes_json,
        clinical.place_of_service,
        clinical.rendering_clinician,
        clinical.service_modifiers_json,
      ],
    )
    .map_err(|e| format!("insert claim: {e}"))?;

  append_audit_log(
    &conn,
    "claim",
    "claim_created_from_appointment",
    &id,
    "Created claim from appointment",
  )?;
  append_audit_log(
    &conn,
    "claim",
    "claim_marked_ready_to_submit",
    &id,
    "Claim marked ready to submit",
  )?;

  conn
    .query_row(
      &format!("SELECT {CLAIM_SELECT} FROM insurance_claims WHERE id = ?1"),
      params![id],
      map_claim_row,
    )
    .map_err(|e| format!("fetch claim: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateClaimPayload {
  pub id: String,
  #[serde(default)]
  pub status: Option<String>,
  #[serde(default)]
  pub allowed_cents: Option<i64>,
  #[serde(default)]
  pub paid_cents: Option<i64>,
  #[serde(default)]
  pub denial_reason: Option<String>,
  #[serde(default)]
  pub payer_note: Option<String>,
  #[serde(default)]
  pub denial_next_action: Option<String>,
  #[serde(default)]
  pub notes: Option<String>,
  #[serde(default)]
  pub diagnosis_codes: Option<Vec<String>>,
  #[serde(default)]
  pub service_code: Option<String>,
  #[serde(default)]
  pub place_of_service: Option<String>,
  #[serde(default)]
  pub rendering_clinician: Option<String>,
  #[serde(default)]
  pub service_modifiers: Option<Vec<String>>,
}

#[tauri::command]
pub fn update_insurance_claim(
  payload: UpdateClaimPayload,
  state: State<'_, DbState>,
) -> Result<InsuranceClaim, String> {
  let id = payload.id.trim();
  if id.is_empty() {
    return Err("id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  if let Some(ref status) = payload.status {
    let st = norm_claim_status(status);
    let submitted_at: Option<i64> = if st == "submitted" { Some(now) } else { None };
    let adjudicated_at: Option<i64> =
      if matches!(st.as_str(), "paid" | "denied" | "accepted") {
        Some(now)
      } else {
        None
      };
    conn
      .execute(
        "UPDATE insurance_claims SET status = ?2, updated_at = ?3,
          submitted_at = COALESCE(submitted_at, ?4),
          adjudicated_at = COALESCE(adjudicated_at, ?5)
         WHERE id = ?1 AND deleted_at IS NULL",
        params![id, st, now, submitted_at, adjudicated_at],
      )
      .map_err(|e| format!("update claim status: {e}"))?;
    if st == "submitted" {
      let _ = append_audit_log(&conn, "claim", "claim_submitted", id, "Claim submitted manually");
    }
    if st == "denied" {
      let _ = append_audit_log(
        &conn,
        "claim",
        "billing_item_marked_needs_review",
        id,
        "Claim denied — needs review",
      );
    }
  }
  if let Some(allowed) = payload.allowed_cents {
    conn
      .execute(
        "UPDATE insurance_claims SET allowed_cents = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, allowed.max(0), now],
      )
      .map_err(|e| format!("update claim allowed: {e}"))?;
  }
  if let Some(paid) = payload.paid_cents {
    conn
      .execute(
        "UPDATE insurance_claims SET paid_cents = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, paid.max(0), now],
      )
      .map_err(|e| format!("update claim paid: {e}"))?;
  }
  if let Some(ref reason) = payload.denial_reason {
    conn
      .execute(
        "UPDATE insurance_claims SET denial_reason = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, reason.trim(), now],
      )
      .map_err(|e| format!("update claim denial: {e}"))?;
  }
  if let Some(ref notes) = payload.notes {
    conn
      .execute(
        "UPDATE insurance_claims SET notes = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, notes.trim(), now],
      )
      .map_err(|e| format!("update claim notes: {e}"))?;
  }
  if let Some(ref payer_note) = payload.payer_note {
    conn
      .execute(
        "UPDATE insurance_claims SET payer_note = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, payer_note.trim(), now],
      )
      .map_err(|e| format!("update payer note: {e}"))?;
  }
  if let Some(ref next_action) = payload.denial_next_action {
    conn
      .execute(
        "UPDATE insurance_claims SET denial_next_action = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, next_action.trim(), now],
      )
      .map_err(|e| format!("update denial next action: {e}"))?;
  }
  if let Some(ref codes) = payload.diagnosis_codes {
    let json = diagnosis_codes_to_json(codes);
    conn
      .execute(
        "UPDATE insurance_claims SET diagnosis_codes_json = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, json, now],
      )
      .map_err(|e| format!("update claim diagnosis: {e}"))?;
  }
  if let Some(ref code) = payload.service_code {
    conn
      .execute(
        "UPDATE insurance_claims SET service_code = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, code.trim(), now],
      )
      .map_err(|e| format!("update claim service code: {e}"))?;
  }
  if let Some(ref pos) = payload.place_of_service {
    conn
      .execute(
        "UPDATE insurance_claims SET place_of_service = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, pos.trim(), now],
      )
      .map_err(|e| format!("update claim pos: {e}"))?;
  }
  if let Some(ref clinician) = payload.rendering_clinician {
    conn
      .execute(
        "UPDATE insurance_claims SET rendering_clinician = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, clinician.trim(), now],
      )
      .map_err(|e| format!("update claim clinician: {e}"))?;
  }
  if let Some(ref mods) = payload.service_modifiers {
    let json = diagnosis_codes_to_json(mods);
    conn
      .execute(
        "UPDATE insurance_claims SET service_modifiers_json = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, json, now],
      )
      .map_err(|e| format!("update claim modifiers: {e}"))?;
  }

  if let Ok(claim) = conn.query_row(
    &format!("SELECT {CLAIM_SELECT} FROM insurance_claims WHERE id = ?1"),
    params![id],
    map_claim_row,
  ) {
    if claim.status == "draft" {
      if let Some(appt_id) = claim.appointment_id.as_deref() {
        if let Ok(readiness) = validate_claim_readiness_for_appointment(&conn, appt_id) {
          let rs = if readiness.ready {
            "ready_to_submit"
          } else {
            "missing_info"
          };
          conn
            .execute(
              "UPDATE insurance_claims SET readiness_status = ?2, updated_at = ?3 WHERE id = ?1",
              params![id, rs, now],
            )
            .map_err(|e| format!("sync claim readiness: {e}"))?;
        }
      }
    }
  }
  conn
    .query_row(
      &format!("SELECT {CLAIM_SELECT} FROM insurance_claims WHERE id = ?1"),
      params![id],
      map_claim_row,
    )
    .map_err(|e| format!("fetch updated claim: {e}"))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillableAppointmentRow {
  pub appointment_id: String,
  pub client_id: String,
  pub start_time: i64,
  pub end_time: i64,
  pub title: String,
  pub appointment_type: String,
  pub fee_cents: i64,
  pub has_invoice: bool,
  pub has_claim: bool,
  pub invoice_id: Option<String>,
  pub claim_id: Option<String>,
  pub invoice_status: Option<String>,
  pub claim_status: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListBillableAppointmentsParams {
  pub client_id: String,
  #[serde(default)]
  pub from_ts: Option<i64>,
  #[serde(default)]
  pub to_ts: Option<i64>,
}

#[tauri::command]
pub fn list_client_billable_appointments(
  params: ListBillableAppointmentsParams,
  state: State<'_, DbState>,
) -> Result<Vec<BillableAppointmentRow>, String> {
  let client_id = params.client_id.trim();
  if client_id.is_empty() {
    return Err("client_id is required".to_string());
  }
  let now = now_unix();
  let from_ts = params.from_ts.unwrap_or(now - 90 * 86_400);
  let to_ts = params.to_ts.unwrap_or(now + 30 * 86_400);
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT a.id, a.client_id, a.start_time, a.end_time, a.title, a.appointment_type,
              COALESCE(a.fee_cents, 0),
              inv.id, inv.status, clm.id, clm.status
       FROM appointments a
       LEFT JOIN billing_invoices inv ON inv.appointment_id = a.id AND inv.deleted_at IS NULL
       LEFT JOIN insurance_claims clm ON clm.appointment_id = a.id AND clm.deleted_at IS NULL
       WHERE a.client_id = ?1 AND a.deleted_at IS NULL
         AND a.start_time >= ?2 AND a.start_time < ?3
       ORDER BY a.start_time DESC",
    )
    .map_err(|e| format!("prepare billable appointments: {e}"))?;
  let rows = stmt
    .query_map(params![client_id, from_ts, to_ts], |row| {
      let invoice_id: Option<String> = row.get(7)?;
      let claim_id: Option<String> = row.get(9)?;
      Ok(BillableAppointmentRow {
        appointment_id: row.get(0)?,
        client_id: row.get(1)?,
        start_time: row.get(2)?,
        end_time: row.get(3)?,
        title: row.get(4)?,
        appointment_type: row.get(5)?,
        fee_cents: row.get(6)?,
        has_invoice: invoice_id.is_some(),
        has_claim: claim_id.is_some(),
        invoice_id,
        claim_id,
        invoice_status: row.get(8)?,
        claim_status: row.get(10)?,
      })
    })
    .map_err(|e| format!("query billable appointments: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect billable appointments: {e}"))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EraRemittance {
  pub id: String,
  pub payer_name: String,
  pub trace_number: String,
  pub check_or_eft_number: String,
  pub total_paid_cents: i64,
  pub remittance_date: i64,
  pub status: String,
  pub raw_835_summary: String,
  pub created_at: i64,
  pub posted_at: Option<i64>,
  pub line_count: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EraPaymentLine {
  pub id: String,
  pub remittance_id: String,
  pub claim_id: Option<String>,
  pub claim_number: String,
  pub client_id: Option<String>,
  pub paid_cents: i64,
  pub allowed_cents: Option<i64>,
  pub adjustment_cents: i64,
  pub patient_responsibility_cents: i64,
  pub remark_codes: String,
  pub matched: bool,
  pub posted: bool,
  pub created_at: i64,
}

pub(crate) fn map_era_remittance_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<EraRemittance> {
  Ok(EraRemittance {
    id: row.get(0)?,
    payer_name: row.get(1)?,
    trace_number: row.get(2)?,
    check_or_eft_number: row.get(3)?,
    total_paid_cents: row.get(4)?,
    remittance_date: row.get(5)?,
    status: row.get(6)?,
    raw_835_summary: row.get(7)?,
    created_at: row.get(8)?,
    posted_at: row.get(9)?,
    line_count: row.get(10)?,
  })
}

pub(crate) fn map_era_line_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<EraPaymentLine> {
  Ok(EraPaymentLine {
    id: row.get(0)?,
    remittance_id: row.get(1)?,
    claim_id: row.get(2)?,
    claim_number: row.get(3)?,
    client_id: row.get(4)?,
    paid_cents: row.get(5)?,
    allowed_cents: row.get(6)?,
    adjustment_cents: row.get(7)?,
    patient_responsibility_cents: row.get(8)?,
    remark_codes: row.get(9)?,
    matched: row.get::<_, i64>(10)? != 0,
    posted: row.get::<_, i64>(11)? != 0,
    created_at: row.get(12)?,
  })
}

#[tauri::command]
pub fn list_era_remittances(state: State<'_, DbState>) -> Result<Vec<EraRemittance>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT r.id, r.payer_name, r.trace_number, r.check_or_eft_number, r.total_paid_cents,
              r.remittance_date, r.status, r.raw_835_summary, r.created_at, r.posted_at,
              (SELECT COUNT(*) FROM era_payment_lines l WHERE l.remittance_id = r.id)
       FROM era_remittances r
       ORDER BY r.remittance_date DESC, r.created_at DESC
       LIMIT 100",
    )
    .map_err(|e| format!("prepare era list: {e}"))?;
  let rows = stmt
    .query_map([], map_era_remittance_row)
    .map_err(|e| format!("query era list: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect era list: {e}"))
}

#[tauri::command]
pub fn list_era_payment_lines(
  remittance_id: String,
  state: State<'_, DbState>,
) -> Result<Vec<EraPaymentLine>, String> {
  let id = remittance_id.trim();
  if id.is_empty() {
    return Err("remittance_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, remittance_id, claim_id, claim_number, client_id, paid_cents, allowed_cents,
              adjustment_cents, patient_responsibility_cents, remark_codes, matched, posted, created_at
       FROM era_payment_lines WHERE remittance_id = ?1 ORDER BY created_at ASC",
    )
    .map_err(|e| format!("prepare era lines: {e}"))?;
  let rows = stmt
    .query_map(params![id], map_era_line_row)
    .map_err(|e| format!("query era lines: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect era lines: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Era835PaymentLineInput {
  pub claim_number: String,
  pub paid_cents: i64,
  #[serde(default)]
  pub allowed_cents: Option<i64>,
  #[serde(default)]
  pub adjustment_cents: Option<i64>,
  #[serde(default)]
  pub patient_responsibility_cents: Option<i64>,
  #[serde(default)]
  pub remark_codes: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportEra835Payload {
  pub payer_name: String,
  #[serde(default)]
  pub trace_number: String,
  #[serde(default)]
  pub check_or_eft_number: String,
  pub remittance_date: i64,
  #[serde(default)]
  pub payments: Vec<Era835PaymentLineInput>,
  #[serde(default)]
  pub raw_835_summary: String,
}

fn match_claim_for_line(
  conn: &Connection,
  claim_number: &str,
) -> Result<Option<(String, String)>, String> {
  let num = claim_number.trim();
  if num.is_empty() {
    return Ok(None);
  }
  conn
    .query_row(
      "SELECT id, client_id FROM insurance_claims
       WHERE claim_number = ?1 AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 1",
      params![num],
      |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
    .map_err(|e| format!("match claim: {e}"))
}

fn insert_era_line(
  conn: &Connection,
  remittance_id: &str,
  input: &Era835PaymentLineInput,
  now: i64,
) -> Result<i64, String> {
  let matched = match_claim_for_line(conn, &input.claim_number)?;
  let (claim_id, client_id) = matched
    .map(|(c, cl)| (Some(c), Some(cl)))
    .unwrap_or((None, None));
  let line_id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO era_payment_lines (
        id, remittance_id, claim_id, claim_number, client_id, paid_cents, allowed_cents,
        adjustment_cents, patient_responsibility_cents, remark_codes, matched, posted, created_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12)",
      params![
        line_id,
        remittance_id,
        claim_id,
        input.claim_number.trim(),
        client_id,
        input.paid_cents.max(0),
        input.allowed_cents,
        input.adjustment_cents.unwrap_or(0).max(0),
        input.patient_responsibility_cents.unwrap_or(0).max(0),
        input.remark_codes.trim(),
        if claim_id.is_some() { 1i64 } else { 0i64 },
        now,
      ],
    )
    .map_err(|e| format!("insert era line: {e}"))?;
  Ok(input.paid_cents.max(0))
}

#[tauri::command]
pub fn import_era_835(
  payload: ImportEra835Payload,
  state: State<'_, DbState>,
) -> Result<EraRemittance, String> {
  if payload.payments.is_empty() {
    return Err("At least one payment line is required.".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let remittance_id = Uuid::new_v4().to_string();
  let mut total_paid: i64 = 0;
  for payment in &payload.payments {
    total_paid += payment.paid_cents.max(0);
  }
  conn
    .execute(
      "INSERT INTO era_remittances (
        id, payer_name, trace_number, check_or_eft_number, total_paid_cents,
        remittance_date, status, raw_835_summary, created_at, posted_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7, ?8, NULL)",
      params![
        remittance_id,
        payload.payer_name.trim(),
        payload.trace_number.trim(),
        payload.check_or_eft_number.trim(),
        total_paid,
        payload.remittance_date,
        payload.raw_835_summary.trim(),
        now,
      ],
    )
    .map_err(|e| format!("insert era remittance: {e}"))?;

  for payment in &payload.payments {
    insert_era_line(&conn, &remittance_id, payment, now)?;
  }

  append_audit_log(
    &conn,
    "era",
    "payment_report_imported",
    &remittance_id,
    &format!("Imported insurance payment report with {} lines", payload.payments.len()),
  )?;

  conn
    .query_row(
      "SELECT r.id, r.payer_name, r.trace_number, r.check_or_eft_number, r.total_paid_cents,
              r.remittance_date, r.status, r.raw_835_summary, r.created_at, r.posted_at,
              (SELECT COUNT(*) FROM era_payment_lines l WHERE l.remittance_id = r.id)
       FROM era_remittances r WHERE r.id = ?1",
      params![remittance_id],
      map_era_remittance_row,
    )
    .map_err(|e| format!("fetch imported era: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemittanceIdPayload {
  pub remittance_id: String,
}

#[tauri::command]
pub fn post_era_remittance(
  payload: RemittanceIdPayload,
  state: State<'_, DbState>,
) -> Result<EraRemittance, String> {
  let remittance_id = payload.remittance_id.trim();
  if remittance_id.is_empty() {
    return Err("remittance_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let preview = build_era_posting_preview(&conn, remittance_id)?;
  if !preview.can_post {
    return Err(preview.blocking_message.unwrap_or_else(|| {
      "This payment report cannot be posted yet.".to_string()
    }));
  }

  let status: String = conn
    .query_row(
      "SELECT status FROM era_remittances WHERE id = ?1",
      params![remittance_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("era status: {e}"))?;
  if status == "posted" {
    return Err("This remittance was already posted.".to_string());
  }

  let now = now_unix();
  for line in &preview.lines {
    if !line.matched || line.already_posted {
      continue;
    }
    let Some(ref cid) = line.claim_id else {
      continue;
    };

    let (claim_status, readiness) = outcome_status_for_payment(
      line.billed_cents,
      line.insurance_paid_cents,
      line.needs_review,
    );

    conn
      .execute(
        "UPDATE insurance_claims SET
          paid_cents = ?2, allowed_cents = ?3, patient_responsibility_cents = ?4,
          status = ?5, readiness_status = ?6,
          adjudicated_at = ?7, updated_at = ?7
         WHERE id = ?1",
        params![
          cid,
          line.insurance_paid_cents,
          line.allowed_amount_cents,
          line.client_responsibility_cents,
          claim_status,
          readiness,
          now,
        ],
      )
      .map_err(|e| format!("post claim payment: {e}"))?;

    if let Some(ref inv_id) = line.invoice_id {
      conn
        .execute(
          "UPDATE billing_invoices SET amount_paid_cents = ?2, status = ?3, updated_at = ?4 WHERE id = ?1",
          params![inv_id, line.invoice_paid_after_cents, line.invoice_status_after, now],
        )
        .map_err(|e| format!("post invoice payment: {e}"))?;
    }

    if let Some(ref client_id) = line.client_id {
      let _ = append_balance_ledger(
        &conn,
        client_id,
        "insurance_payment",
        line.insurance_paid_cents,
        &format!("Insurance payment posted for claim {}", line.claim_number),
        None,
        line.invoice_id.as_deref(),
        Some(cid),
        None,
        now,
      );
      if line.client_responsibility_cents > 0 {
        let _ = append_balance_ledger(
          &conn,
          client_id,
          "balance_change",
          line.client_responsibility_cents,
          "Client responsibility updated after insurance payment",
          None,
          line.invoice_id.as_deref(),
          Some(cid),
          None,
          now,
        );
      }
    }

    conn
      .execute(
        "UPDATE era_payment_lines SET posted = 1 WHERE id = ?1",
        params![line.line_id],
      )
      .map_err(|e| format!("mark line posted: {e}"))?;

    if line.needs_review {
      let _ = append_audit_log(
        &conn,
        "claim",
        "billing_item_marked_needs_review",
        cid,
        "Payment amounts need review before closing this claim",
      );
    }
  }

  conn
    .execute(
      "UPDATE era_remittances SET status = 'posted', posted_at = ?2 WHERE id = ?1",
      params![remittance_id, now],
    )
    .map_err(|e| format!("mark era posted: {e}"))?;

  append_audit_log(
    &conn,
    "era",
    "payment_posted",
    remittance_id,
    "Posted insurance payments to claims and invoices",
  )?;

  conn
    .query_row(
      "SELECT r.id, r.payer_name, r.trace_number, r.check_or_eft_number, r.total_paid_cents,
              r.remittance_date, r.status, r.raw_835_summary, r.created_at, r.posted_at,
              (SELECT COUNT(*) FROM era_payment_lines l WHERE l.remittance_id = r.id)
       FROM era_remittances r WHERE r.id = ?1",
      params![remittance_id],
      map_era_remittance_row,
    )
    .map_err(|e| format!("fetch posted era: {e}"))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimReadinessResult {
  pub ready: bool,
  pub readiness_status: String,
  pub missing_items: Vec<String>,
  pub checklist_message: String,
}

#[derive(Debug, Clone)]
struct AppointmentClinical {
  diagnosis_codes_json: String,
  place_of_service: String,
  rendering_clinician: String,
  service_modifiers_json: String,
}

fn load_appointment_clinical(conn: &Connection, appointment_id: &str) -> Result<AppointmentClinical, String> {
  conn
    .query_row(
      "SELECT COALESCE(diagnosis_codes_json, '[]'), COALESCE(place_of_service, ''),
              COALESCE(rendering_clinician, ''), COALESCE(service_modifiers_json, '[]')
       FROM appointments WHERE id = ?1",
      params![appointment_id],
      |row| {
        Ok(AppointmentClinical {
          diagnosis_codes_json: row.get(0)?,
          place_of_service: row.get(1)?,
          rendering_clinician: row.get(2)?,
          service_modifiers_json: row.get(3)?,
        })
      },
    )
    .map_err(|e| format!("appointment clinical: {e}"))
}

pub(crate) fn validate_claim_readiness_for_appointment(
  conn: &Connection,
  appointment_id: &str,
) -> Result<ClaimReadinessResult, String> {
  let (client_id, start_time): (String, i64) = conn
    .query_row(
      "SELECT client_id, start_time FROM appointments WHERE id = ?1 AND deleted_at IS NULL",
      params![appointment_id],
      |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map_err(|e| format!("readiness appt: {e}"))?;

  let (name, dob, contact): (String, Option<String>, Option<String>) = conn
    .query_row(
      "SELECT COALESCE(NULLIF(TRIM(preferred_name), ''), NULLIF(TRIM(name), ''), full_name),
              date_of_birth, contact_info
       FROM clients WHERE id = ?1 AND deleted_at IS NULL",
      params![client_id],
      |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .map_err(|e| format!("readiness client: {e}"))?;

  let billing = billing::resolve_billing_for_appointment(conn, appointment_id)?;
  let policy = primary_policy_for_client(conn, &client_id)?;
  let clinical = load_appointment_clinical(conn, appointment_id)?;
  let diagnoses = parse_diagnosis_codes(&clinical.diagnosis_codes_json);
  let for_insurance = policy.is_some();

  let mut missing: Vec<String> = Vec::new();
  if name.trim().is_empty() {
    missing.push("client name".to_string());
  }
  if dob.as_ref().map(|d| d.trim().is_empty()).unwrap_or(true) {
    missing.push("date of birth".to_string());
  }
  if for_insurance && contact.as_ref().map(|c| c.trim().is_empty()).unwrap_or(true) {
    missing.push("client contact or address".to_string());
  }
  if for_insurance && policy.is_none() {
    missing.push("insurance policy".to_string());
  }
  if let Some(ref p) = policy {
    if p.payer_name.trim().is_empty() {
      missing.push("payer name".to_string());
    }
    if p.member_id.trim().is_empty() {
      missing.push("member ID".to_string());
    }
    if p.subscriber_name.trim().is_empty() {
      missing.push("subscriber name".to_string());
    }
  }
  if start_time <= 0 {
    missing.push("service date".to_string());
  }
  if billing.service_code.trim().is_empty() {
    missing.push("service code".to_string());
  }
  if billing.fee_cents <= 0 && !billing.billing_no_charge {
    missing.push("session fee".to_string());
  }
  if clinical.rendering_clinician.trim().is_empty() {
    missing.push("rendering clinician".to_string());
  }
  if clinical.place_of_service.trim().is_empty() {
    missing.push("place of service".to_string());
  }
  if diagnoses.is_empty() {
    missing.push("diagnosis".to_string());
  }

  let ready = missing.is_empty();
  let readiness_status = if ready {
    "ready_to_submit".to_string()
  } else {
    "missing_info".to_string()
  };
  let checklist_message = if ready {
    String::new()
  } else {
    format!(
      "Before this claim can be submitted, add: {}.",
      missing.join(", ")
    )
  };
  Ok(ClaimReadinessResult {
    ready,
    readiness_status,
    missing_items: missing,
    checklist_message,
  })
}

pub(crate) fn validate_claim_readiness_for_claim(
  conn: &Connection,
  claim_id: &str,
) -> Result<ClaimReadinessResult, String> {
  let appointment_id: Option<String> = conn
    .query_row(
      "SELECT appointment_id FROM insurance_claims WHERE id = ?1 AND deleted_at IS NULL",
      params![claim_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("readiness claim: {e}"))?;
  if let Some(appt_id) = appointment_id.filter(|s| !s.trim().is_empty()) {
    return validate_claim_readiness_for_appointment(conn, &appt_id);
  }
  Ok(ClaimReadinessResult {
    ready: false,
    readiness_status: "missing_info".to_string(),
    missing_items: vec!["linked session".to_string()],
    checklist_message: "Before this claim can be submitted, add: linked session.".to_string(),
  })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentReadinessParams {
  pub appointment_id: String,
}

#[tauri::command]
pub fn get_claim_readiness_for_appointment(
  params: AppointmentReadinessParams,
  state: State<'_, DbState>,
) -> Result<ClaimReadinessResult, String> {
  let appointment_id = params.appointment_id.trim();
  if appointment_id.is_empty() {
    return Err("appointment_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  validate_claim_readiness_for_appointment(&conn, appointment_id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimReadinessParams {
  pub claim_id: String,
}

#[tauri::command]
pub fn get_claim_readiness(
  params: ClaimReadinessParams,
  state: State<'_, DbState>,
) -> Result<ClaimReadinessResult, String> {
  let claim_id = params.claim_id.trim();
  if claim_id.is_empty() {
    return Err("claim_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  validate_claim_readiness_for_claim(&conn, claim_id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAppointmentClinicalPayload {
  pub appointment_id: String,
  #[serde(default)]
  pub diagnosis_codes: Option<Vec<String>>,
  #[serde(default)]
  pub service_code: Option<String>,
  #[serde(default)]
  pub place_of_service: Option<String>,
  #[serde(default)]
  pub rendering_clinician: Option<String>,
  #[serde(default)]
  pub service_modifiers: Option<Vec<String>>,
}

#[tauri::command]
pub fn update_appointment_billing_clinical(
  payload: UpdateAppointmentClinicalPayload,
  state: State<'_, DbState>,
) -> Result<AppointmentClinicalFields, String> {
  let appointment_id = payload.appointment_id.trim();
  if appointment_id.is_empty() {
    return Err("appointment_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  if let Some(ref codes) = payload.diagnosis_codes {
    conn
      .execute(
        "UPDATE appointments SET diagnosis_codes_json = ?1, updated_at = ?2 WHERE id = ?3",
        params![diagnosis_codes_to_json(codes), now, appointment_id],
      )
      .map_err(|e| format!("update diagnosis: {e}"))?;
  }
  if let Some(ref code) = payload.service_code {
    conn
      .execute(
        "UPDATE appointments SET service_code = ?1, updated_at = ?2 WHERE id = ?3",
        params![code.trim(), now, appointment_id],
      )
      .map_err(|e| format!("update service code: {e}"))?;
  }
  if let Some(ref pos) = payload.place_of_service {
    conn
      .execute(
        "UPDATE appointments SET place_of_service = ?1, updated_at = ?2 WHERE id = ?3",
        params![pos.trim(), now, appointment_id],
      )
      .map_err(|e| format!("update pos: {e}"))?;
  }
  if let Some(ref clinician) = payload.rendering_clinician {
    conn
      .execute(
        "UPDATE appointments SET rendering_clinician = ?1, updated_at = ?2 WHERE id = ?3",
        params![clinician.trim(), now, appointment_id],
      )
      .map_err(|e| format!("update clinician: {e}"))?;
  }
  if let Some(ref mods) = payload.service_modifiers {
    conn
      .execute(
        "UPDATE appointments SET service_modifiers_json = ?1, updated_at = ?2 WHERE id = ?3",
        params![diagnosis_codes_to_json(mods), now, appointment_id],
      )
      .map_err(|e| format!("update modifiers: {e}"))?;
  }
  load_appointment_clinical_fields(&conn, appointment_id)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentClinicalFields {
  pub appointment_id: String,
  pub diagnosis_codes: Vec<String>,
  pub service_code: String,
  pub place_of_service: String,
  pub rendering_clinician: String,
  pub service_modifiers: Vec<String>,
}

pub(crate) fn load_appointment_clinical_fields(
  conn: &Connection,
  appointment_id: &str,
) -> Result<AppointmentClinicalFields, String> {
  let billing = billing::resolve_billing_for_appointment(conn, appointment_id)?;
  let clinical = load_appointment_clinical(conn, appointment_id)?;
  Ok(AppointmentClinicalFields {
    appointment_id: appointment_id.to_string(),
    diagnosis_codes: parse_diagnosis_codes(&clinical.diagnosis_codes_json),
    service_code: billing.service_code,
    place_of_service: clinical.place_of_service,
    rendering_clinician: clinical.rendering_clinician,
    service_modifiers: parse_diagnosis_codes(&clinical.service_modifiers_json),
  })
}

pub(crate) fn client_outstanding_balance_cents(conn: &Connection, client_id: &str) -> Result<i64, String> {
  conn
    .query_row(
      "SELECT COALESCE(SUM(client_responsibility_cents - amount_paid_cents), 0)
       FROM billing_invoices
       WHERE client_id = ?1 AND deleted_at IS NULL AND status IN ('issued', 'partial', 'draft')",
      params![client_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("outstanding balance: {e}"))
}

pub(crate) fn append_balance_ledger(
  conn: &Connection,
  client_id: &str,
  entry_type: &str,
  amount_cents: i64,
  description: &str,
  appointment_id: Option<&str>,
  invoice_id: Option<&str>,
  claim_id: Option<&str>,
  payment_id: Option<&str>,
  entry_date: i64,
) -> Result<(), String> {
  let balance_after = client_outstanding_balance_cents(conn, client_id)?.max(0);
  let id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO client_balance_ledger (
        id, client_id, entry_type, amount_cents, balance_after_cents, description,
        appointment_id, invoice_id, claim_id, payment_id, entry_date, created_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
      params![
        id,
        client_id,
        entry_type,
        amount_cents,
        balance_after,
        description,
        appointment_id,
        invoice_id,
        claim_id,
        payment_id,
        entry_date,
        now_unix(),
      ],
    )
    .map_err(|e| format!("insert ledger: {e}"))?;
  let _ = append_audit_log(
    conn,
    "client_balance",
    "client_balance_updated",
    client_id,
    description,
  );
  Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientBalanceLedgerEntry {
  pub id: String,
  pub client_id: String,
  pub entry_type: String,
  pub amount_cents: i64,
  pub balance_after_cents: i64,
  pub description: String,
  pub appointment_id: Option<String>,
  pub invoice_id: Option<String>,
  pub claim_id: Option<String>,
  pub payment_id: Option<String>,
  pub entry_date: i64,
  pub created_at: i64,
}

#[tauri::command]
pub fn list_client_balance_ledger(
  payload: ClientIdPayload,
  state: State<'_, DbState>,
) -> Result<Vec<ClientBalanceLedgerEntry>, String> {
  let client_id = payload.client_id.trim();
  if client_id.is_empty() {
    return Err("client_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, client_id, entry_type, amount_cents, balance_after_cents, description,
              appointment_id, invoice_id, claim_id, payment_id, entry_date, created_at
       FROM client_balance_ledger
       WHERE client_id = ?1
       ORDER BY entry_date DESC, created_at DESC
       LIMIT 120",
    )
    .map_err(|e| format!("prepare ledger: {e}"))?;
  let rows = stmt
    .query_map(params![client_id], |row| {
      Ok(ClientBalanceLedgerEntry {
        id: row.get(0)?,
        client_id: row.get(1)?,
        entry_type: row.get(2)?,
        amount_cents: row.get(3)?,
        balance_after_cents: row.get(4)?,
        description: row.get(5)?,
        appointment_id: row.get(6)?,
        invoice_id: row.get(7)?,
        claim_id: row.get(8)?,
        payment_id: row.get(9)?,
        entry_date: row.get(10)?,
        created_at: row.get(11)?,
      })
    })
    .map_err(|e| format!("query ledger: {e}"))?;
  rows.collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect ledger: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordClientPaymentPayload {
  pub client_id: String,
  pub amount_cents: i64,
  pub payment_method: String,
  pub payment_date: i64,
  #[serde(default)]
  pub note: String,
  #[serde(default)]
  pub invoice_id: Option<String>,
}

#[tauri::command]
pub fn record_client_payment(
  payload: RecordClientPaymentPayload,
  state: State<'_, DbState>,
) -> Result<ClientBalanceLedgerEntry, String> {
  let client_id = payload.client_id.trim();
  if client_id.is_empty() {
    return Err("client_id is required".to_string());
  }
  if payload.amount_cents <= 0 {
    return Err("Payment amount must be greater than zero.".to_string());
  }
  let method = payload.payment_method.trim();
  if method.is_empty() {
    return Err("payment_method is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let payment_id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO client_payments (id, client_id, invoice_id, amount_cents, payment_method, payment_date, note, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
      params![
        payment_id,
        client_id,
        payload.invoice_id.as_deref(),
        payload.amount_cents,
        method,
        payload.payment_date,
        payload.note.trim(),
        now,
      ],
    )
    .map_err(|e| format!("insert client payment: {e}"))?;

  if let Some(ref inv_id) = payload.invoice_id {
    let (inv_paid, inv_total, inv_client_resp): (i64, i64, i64) = conn
      .query_row(
        "SELECT amount_paid_cents, total_cents, client_responsibility_cents
         FROM billing_invoices WHERE id = ?1 AND deleted_at IS NULL",
        params![inv_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
      )
      .map_err(|e| format!("invoice for payment: {e}"))?;
    let new_paid = inv_paid + payload.amount_cents;
    if new_paid > inv_client_resp.max(inv_total) {
      return Err("Payment amount exceeds invoice balance.".to_string());
    }
    let new_status = if new_paid >= inv_client_resp && inv_client_resp > 0 {
      "paid"
    } else if new_paid > 0 {
      "partial"
    } else {
      "issued"
    };
    conn
      .execute(
        "UPDATE billing_invoices SET amount_paid_cents = ?2, status = ?3, updated_at = ?4,
          paid_at = CASE WHEN ?3 = 'paid' THEN ?4 ELSE paid_at END
         WHERE id = ?1",
        params![inv_id, new_paid, new_status, now],
      )
      .map_err(|e| format!("apply client payment to invoice: {e}"))?;
  }

  append_balance_ledger(
    &conn,
    client_id,
    "client_payment",
    payload.amount_cents,
    &format!("Client payment recorded ({method})"),
    None,
    payload.invoice_id.as_deref(),
    None,
    Some(&payment_id),
    payload.payment_date,
  )?;

  append_audit_log(
    &conn,
    "payment",
    "client_payment_recorded",
    &payment_id,
    "Client payment recorded",
  )?;

  conn
    .query_row(
      "SELECT id, client_id, entry_type, amount_cents, balance_after_cents, description,
              appointment_id, invoice_id, claim_id, payment_id, entry_date, created_at
       FROM client_balance_ledger
       WHERE payment_id = ?1
       ORDER BY created_at DESC LIMIT 1",
      params![payment_id],
      |row| {
        Ok(ClientBalanceLedgerEntry {
          id: row.get(0)?,
          client_id: row.get(1)?,
          entry_type: row.get(2)?,
          amount_cents: row.get(3)?,
          balance_after_cents: row.get(4)?,
          description: row.get(5)?,
          appointment_id: row.get(6)?,
          invoice_id: row.get(7)?,
          claim_id: row.get(8)?,
          payment_id: row.get(9)?,
          entry_date: row.get(10)?,
          created_at: row.get(11)?,
        })
      },
    )
    .map_err(|e| format!("fetch ledger entry: {e}"))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EraPostingPreviewLine {
  pub line_id: String,
  pub claim_id: Option<String>,
  pub claim_number: String,
  pub client_id: Option<String>,
  pub invoice_id: Option<String>,
  pub matched: bool,
  pub already_posted: bool,
  pub billed_cents: i64,
  pub insurance_paid_cents: i64,
  pub allowed_amount_cents: Option<i64>,
  pub client_responsibility_cents: i64,
  pub adjustment_cents: i64,
  pub remaining_client_balance_cents: i64,
  pub invoice_paid_after_cents: i64,
  pub invoice_status_after: String,
  pub claim_status_after: String,
  pub validation_issues: Vec<String>,
  pub needs_review: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EraPostingPreview {
  pub remittance_id: String,
  pub lines: Vec<EraPostingPreviewLine>,
  pub total_insurance_paid_cents: i64,
  pub total_allowed_cents: i64,
  pub total_client_responsibility_cents: i64,
  pub total_adjustment_cents: i64,
  pub unmatched_line_count: i64,
  pub can_post: bool,
  pub blocking_message: Option<String>,
}

fn payment_validation_issues(
  billed: i64,
  paid: i64,
  allowed: Option<i64>,
  patient_resp: i64,
  adjustment: i64,
) -> Vec<String> {
  let mut issues = Vec::new();
  if paid > billed {
    issues.push("Insurance paid exceeds billed amount".to_string());
  }
  if let Some(a) = allowed {
    if a > billed {
      issues.push("Allowed amount exceeds billed amount".to_string());
    }
    let cap = a.max(billed);
    if paid + patient_resp + adjustment > cap {
      issues.push("Insurance paid plus client responsibility exceeds allowed amount".to_string());
    }
  } else if paid + patient_resp > billed {
    issues.push("Insurance paid plus client responsibility exceeds billed amount".to_string());
  }
  issues
}

fn outcome_status_for_payment(billed: i64, paid: i64, needs_review: bool) -> (String, String) {
  if needs_review {
    return ("partial".to_string(), "needs_review".to_string());
  }
  if paid <= 0 {
    return ("denied".to_string(), "denied".to_string());
  }
  if paid < billed {
    return ("partial".to_string(), "needs_review".to_string());
  }
  ("paid".to_string(), "paid".to_string())
}

pub(crate) fn build_era_posting_preview(
  conn: &Connection,
  remittance_id: &str,
) -> Result<EraPostingPreview, String> {
  let mut stmt = conn
    .prepare(
      "SELECT l.id, l.claim_id, l.claim_number, l.client_id, l.paid_cents, l.allowed_cents,
              l.adjustment_cents, l.patient_responsibility_cents, l.matched, l.posted,
              c.billed_cents, c.invoice_id
       FROM era_payment_lines l
       LEFT JOIN insurance_claims c ON c.id = l.claim_id
       WHERE l.remittance_id = ?1",
    )
    .map_err(|e| format!("prepare preview lines: {e}"))?;
  let raw_lines: Vec<(String, Option<String>, String, Option<String>, i64, Option<i64>, i64, i64, i64, i64, i64, Option<String>)> = stmt
    .query_map(params![remittance_id], |row| {
      Ok((
        row.get(0)?,
        row.get(1)?,
        row.get(2)?,
        row.get(3)?,
        row.get(4)?,
        row.get(5)?,
        row.get(6)?,
        row.get(7)?,
        row.get(8)?,
        row.get(9)?,
        row.get(10)?,
        row.get(11)?,
      ))
    })
    .map_err(|e| format!("query preview lines: {e}"))?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect preview lines: {e}"))?;

  let mut lines = Vec::new();
  let mut total_paid = 0i64;
  let mut total_allowed = 0i64;
  let mut total_patient = 0i64;
  let mut total_adj = 0i64;
  let mut unmatched = 0i64;

  for (
    line_id,
    claim_id,
    claim_number,
    client_id,
    paid,
    allowed,
    adjustment,
    patient_resp,
    matched,
    posted,
    billed,
    invoice_id,
  ) in raw_lines
  {
    if matched == 0 {
      unmatched += 1;
    }
    if posted != 0 {
      continue;
    }
    total_paid += paid;
    total_allowed += allowed.unwrap_or(0);
    total_patient += patient_resp;
    total_adj += adjustment;

    let issues = payment_validation_issues(billed, paid, allowed, patient_resp, adjustment);
    let needs_review = !issues.is_empty() || matched == 0;
    let (claim_status_after, _) = outcome_status_for_payment(billed, paid, needs_review);

    let (inv_paid, inv_client_resp, inv_status) = if let Some(ref inv_id) = invoice_id {
      conn
        .query_row(
          "SELECT amount_paid_cents, client_responsibility_cents, status
           FROM billing_invoices WHERE id = ?1",
          params![inv_id],
          |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?)),
        )
        .unwrap_or((0, 0, "issued".to_string()))
    } else {
      (0, 0, "none".to_string())
    };
    let invoice_paid_after = inv_paid + paid;
    let remaining = (inv_client_resp - invoice_paid_after).max(0);
    let invoice_status_after = if invoice_id.is_none() {
      "none".to_string()
    } else if invoice_paid_after >= inv_client_resp && inv_client_resp > 0 {
      "paid".to_string()
    } else if invoice_paid_after > 0 {
      "partial".to_string()
    } else {
      inv_status
    };

    lines.push(EraPostingPreviewLine {
      line_id,
      claim_id,
      claim_number,
      client_id,
      invoice_id,
      matched: matched != 0,
      already_posted: false,
      billed_cents: billed,
      insurance_paid_cents: paid,
      allowed_amount_cents: allowed,
      client_responsibility_cents: patient_resp,
      adjustment_cents: adjustment,
      remaining_client_balance_cents: remaining,
      invoice_paid_after_cents: invoice_paid_after,
      invoice_status_after,
      claim_status_after,
      validation_issues: issues,
      needs_review,
    });
  }

  let postable = lines.iter().any(|l| l.matched);
  let blocking_message = if !postable {
    Some("No matched payment lines to post. Match claims or review unmatched lines first.".to_string())
  } else {
    None
  };

  Ok(EraPostingPreview {
    remittance_id: remittance_id.to_string(),
    lines,
    total_insurance_paid_cents: total_paid,
    total_allowed_cents: total_allowed,
    total_client_responsibility_cents: total_patient,
    total_adjustment_cents: total_adj,
    unmatched_line_count: unmatched,
    can_post: postable,
    blocking_message,
  })
}

#[tauri::command]
pub fn preview_era_posting(
  payload: RemittanceIdPayload,
  state: State<'_, DbState>,
) -> Result<EraPostingPreview, String> {
  let remittance_id = payload.remittance_id.trim();
  if remittance_id.is_empty() {
    return Err("remittance_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  build_era_posting_preview(&conn, remittance_id)
}

pub(crate) fn readiness_label(status: &str) -> (&'static str, &'static str) {
  match status {
    "ready_to_submit" => ("ready_to_submit", "Ready to submit"),
    "submitted" => ("submitted", "Submitted"),
    "needs_review" => ("needs_review", "Needs review"),
    "paid" => ("paid", "Paid"),
    "denied" => ("denied", "Denied"),
    _ => ("missing_info", "Missing info"),
  }
}
