//! Therapist-facing billing workbench queues (aggregated views).

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::clearinghouse;
use crate::db::{now_unix, open_conn, DbState};
use crate::insurance_billing::{
  self, map_claim_row, map_era_line_row, map_era_remittance_row, map_invoice_row, readiness_label,
  CLAIM_SELECT,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingWorkbenchRow {
  pub id: String,
  pub kind: String,
  pub client_id: String,
  pub client_name: String,
  pub title: String,
  pub subtitle: String,
  pub status_label: String,
  pub status_key: String,
  pub workflow_step: Option<String>,
  pub needs_review: bool,
  pub next_action: String,
  pub appointment_id: Option<String>,
  pub invoice_id: Option<String>,
  pub claim_id: Option<String>,
  pub remittance_id: Option<String>,
  pub amount_cents: Option<i64>,
  pub fee_cents: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingWorkbenchSections {
  pub ready_to_bill: Vec<BillingWorkbenchRow>,
  pub draft_claims: Vec<BillingWorkbenchRow>,
  pub submitted_claims: Vec<BillingWorkbenchRow>,
  pub payments_to_post: Vec<BillingWorkbenchRow>,
  pub client_balances: Vec<BillingWorkbenchRow>,
  pub needs_review: Vec<BillingWorkbenchRow>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingWorkbenchHome {
  pub connection_label: String,
  pub connection_ok: bool,
  pub stub_mode: bool,
  pub local_only_notice: String,
  pub sections: BillingWorkbenchSections,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchHomeParams {
  #[serde(default)]
  pub client_id: Option<String>,
}

fn client_display_name(preferred: Option<String>, name: String) -> String {
  let p = preferred.unwrap_or_default();
  let t = p.trim();
  if !t.is_empty() {
    return t.to_string();
  }
  let n = name.trim();
  if n.is_empty() {
    "Client".to_string()
  } else {
    n.to_string()
  }
}

fn format_session_date(start: i64) -> String {
  // Frontend will format; subtitle uses simple date hint from unix
  format!("Session on {}", start)
}

fn invoice_status_label(status: &str) -> (&'static str, &'static str) {
  match status {
    "draft" => ("draft", "Draft"),
    "issued" => ("open", "Open"),
    "partial" => ("partially_paid", "Partially paid"),
    "paid" => ("paid", "Paid"),
    "void" => ("void", "Void"),
    _ => ("draft", "Draft"),
  }
}

fn claim_status_label(status: &str, readiness: &str, test_submission: bool) -> (&'static str, &'static str) {
  if test_submission && matches!(readiness, "submitted") {
    return ("submitted_test", "Submitted in test mode");
  }
  if !readiness.is_empty() && readiness != "missing_info" {
    return readiness_label(readiness);
  }
  match status {
    "draft" => readiness_label("ready_to_submit"),
    "submitted" => ("submitted", "Submitted"),
    "accepted" => ("submitted", "Submitted"),
    "partial" => ("needs_review", "Partially paid"),
    "denied" => ("denied", "Denied"),
    "paid" => ("paid", "Paid"),
    "appealed" => ("needs_review", "Needs review"),
    _ => ("missing_info", "Missing info"),
  }
}

fn session_workflow(
  has_invoice: bool,
  invoice_status: Option<&str>,
  has_claim: bool,
  claim_status: Option<&str>,
  fee_cents: i64,
  has_policy: bool,
  billing_no_charge: bool,
) -> (Option<&'static str>, &'static str, bool, &'static str) {
  if fee_cents <= 0 && !billing_no_charge {
    return (
      Some("needs_review"),
      "Needs review",
      true,
      "Add session fee before billing",
    );
  }
  if !has_invoice {
    return (
      Some("ready_to_bill"),
      "Ready to bill",
      false,
      "Create invoice",
    );
  }
  let inv_st = invoice_status.unwrap_or("draft");
  if inv_st == "paid" || inv_st == "void" {
    if has_claim {
      let cs = claim_status.unwrap_or("draft");
      if cs == "paid" {
        return (
          Some("client_balance_updated"),
          "Client balance updated",
          false,
          "Review client balance",
        );
      }
    }
    return (
      Some("payment_received"),
      "Payment received",
      false,
      "Review billing",
    );
  }
  if !has_claim && has_policy {
    return (
      Some("invoice_created"),
      "Invoice created",
      false,
      "Create insurance claim",
    );
  }
  if has_claim {
    let cs = claim_status.unwrap_or("draft");
    return match cs {
      "draft" => (
        Some("claim_ready"),
        "Claim ready",
        false,
        "Submit claim",
      ),
      "submitted" | "accepted" => (
        Some("claim_submitted"),
        "Claim submitted",
        false,
        "Wait for insurance payment",
      ),
      "paid" => (
        Some("payment_received"),
        "Payment received",
        false,
        "Post or review payment",
      ),
      "denied" => (
        Some("needs_review"),
        "Needs review",
        true,
        "Review denial",
      ),
      _ => (
        Some("claim_created"),
        "Claim created",
        false,
        "Submit claim",
      ),
    };
  }
  (
    Some("invoice_created"),
    "Invoice created",
    false,
    if has_policy {
      "Create claim if using insurance"
    } else {
      "Issue invoice or collect payment"
    },
  )
}

#[tauri::command]
pub fn get_billing_workbench_home(
  params: WorkbenchHomeParams,
  state: State<'_, DbState>,
) -> Result<BillingWorkbenchHome, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let client_filter = params
    .client_id
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());

  let ch = clearinghouse::load_config(&conn)?;
  let connection_ok = ch.enabled && (ch.use_stub || !ch.api_base_url.trim().is_empty());
  let connection_label = if !ch.enabled {
    "Not connected — enable in Settings → Billing integrations".to_string()
  } else if ch.use_stub {
    "Test mode (stub)".to_string()
  } else if ch.last_connection_status == "ok" {
    "Connected".to_string()
  } else {
    "Setup incomplete".to_string()
  };

  let mut ready_to_bill = Vec::new();
  let mut draft_claims = Vec::new();
  let mut submitted_claims = Vec::new();
  let mut payments_to_post = Vec::new();
  let mut client_balances = Vec::new();
  let mut needs_review = Vec::new();

  let appt_sql = if client_filter.is_some() {
    "SELECT a.id, a.client_id, COALESCE(c.preferred_name, ''), c.name, a.start_time, a.end_time,
            a.title, a.appointment_type, COALESCE(a.fee_cents, 0), COALESCE(a.billing_no_charge, 0),
            inv.id, inv.status, clm.id, clm.status
     FROM appointments a
     JOIN clients c ON c.id = a.client_id AND c.deleted_at IS NULL
     LEFT JOIN billing_invoices inv ON inv.appointment_id = a.id AND inv.deleted_at IS NULL
     LEFT JOIN insurance_claims clm ON clm.appointment_id = a.id AND clm.deleted_at IS NULL
     WHERE a.deleted_at IS NULL AND a.end_time <= ?1 AND a.client_id = ?2
     ORDER BY a.start_time DESC LIMIT 120"
  } else {
    "SELECT a.id, a.client_id, COALESCE(c.preferred_name, ''), c.name, a.start_time, a.end_time,
            a.title, a.appointment_type, COALESCE(a.fee_cents, 0), COALESCE(a.billing_no_charge, 0),
            inv.id, inv.status, clm.id, clm.status
     FROM appointments a
     JOIN clients c ON c.id = a.client_id AND c.deleted_at IS NULL
     LEFT JOIN billing_invoices inv ON inv.appointment_id = a.id AND inv.deleted_at IS NULL
     LEFT JOIN insurance_claims clm ON clm.appointment_id = a.id AND clm.deleted_at IS NULL
     WHERE a.deleted_at IS NULL AND a.end_time <= ?1
     ORDER BY a.start_time DESC LIMIT 120"
  };

  let mut appt_stmt = conn.prepare(appt_sql).map_err(|e| format!("appt queue: {e}"))?;
  type ApptTuple = (
    String,
    String,
    String,
    String,
    i64,
    i64,
    String,
    String,
    i64,
    i64,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
  );
  let appt_rows: Vec<ApptTuple> = if let Some(ref cid) = client_filter {
    appt_stmt
      .query_map(params![now, cid], |row| {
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
          row.get(12)?,
          row.get(13)?,
        ))
      })
      .map_err(|e| format!("appt query: {e}"))?
      .collect::<Result<Vec<_>, _>>()
      .map_err(|e| format!("appt collect: {e}"))?
  } else {
    appt_stmt
      .query_map(params![now], |row| {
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
          row.get(12)?,
          row.get(13)?,
        ))
      })
      .map_err(|e| format!("appt query: {e}"))?
      .collect::<Result<Vec<_>, _>>()
      .map_err(|e| format!("appt collect: {e}"))?
  };

  for (
    appt_id,
    client_id,
    pref,
    name,
    start,
    _end,
    title,
    appt_type,
    fee_cents,
    no_charge,
    inv_id,
    inv_status,
    clm_id,
    clm_status,
  ) in appt_rows
  {

    let cname = client_display_name(Some(pref), name);
    let has_invoice = inv_id.is_some();
    let has_claim = clm_id.is_some();
    let policy_count: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM client_insurance_policies WHERE client_id = ?1 AND deleted_at IS NULL AND status = 'active'",
        params![client_id],
        |r| r.get(0),
      )
      .unwrap_or(0);
    let has_policy = policy_count > 0;

    let (workflow_step, status_label, session_needs_review, next_action) = session_workflow(
      has_invoice,
      inv_status.as_deref(),
      has_claim,
      clm_status.as_deref(),
      fee_cents,
      has_policy,
      no_charge != 0,
    );

    let service = if !appt_type.trim().is_empty() {
      appt_type.clone()
    } else {
      title.clone()
    };

    let item = BillingWorkbenchRow {
      id: format!("session-{appt_id}"),
      kind: "session".to_string(),
      client_id: client_id.clone(),
      client_name: cname.clone(),
      title: format!("{service} with {cname}"),
      subtitle: format_session_date(start),
      status_label: status_label.to_string(),
      status_key: workflow_step.unwrap_or("not_billed").to_string(),
      workflow_step: workflow_step.map(|s| s.to_string()),
      needs_review: session_needs_review,
      next_action: next_action.to_string(),
      appointment_id: Some(appt_id),
      invoice_id: inv_id,
      claim_id: clm_id,
      remittance_id: None,
      amount_cents: Some(fee_cents),
      fee_cents: Some(fee_cents),
    };

    if session_needs_review {
      needs_review.push(item.clone());
    } else if !has_invoice || workflow_step == Some("ready_to_bill") {
      ready_to_bill.push(item);
    } else if workflow_step == Some("invoice_created") && !has_claim && has_policy {
      ready_to_bill.push(item);
    }
  }

  // Claims queues
  let claim_sql = if client_filter.is_some() {
    format!(
      "SELECT {CLAIM_SELECT}
     FROM insurance_claims WHERE deleted_at IS NULL AND client_id = ?1
     ORDER BY created_at DESC LIMIT 80"
    )
  } else {
    format!(
      "SELECT {CLAIM_SELECT}
     FROM insurance_claims WHERE deleted_at IS NULL
     ORDER BY created_at DESC LIMIT 80"
    )
  };
  let mut claim_stmt = conn.prepare(&claim_sql).map_err(|e| format!("claims queue: {e}"))?;
  let claim_iter = if let Some(ref cid) = client_filter {
    claim_stmt.query_map(params![cid], map_claim_row)
  } else {
    claim_stmt.query_map([], map_claim_row)
  }
  .map_err(|e| format!("claims query: {e}"))?;

  for claim in claim_iter {
    let claim = claim.map_err(|e| format!("claim row: {e}"))?;
    let (key, label) = claim_status_label(&claim.status, &claim.readiness_status, claim.test_submission);
    let cname: String = conn
      .query_row(
        "SELECT COALESCE(NULLIF(TRIM(preferred_name), ''), name) FROM clients WHERE id = ?1",
        params![claim.client_id],
        |r| r.get(0),
      )
      .unwrap_or_else(|_| "Client".to_string());

    let mut review = key == "needs_review"
      || claim.status == "denied"
      || claim.readiness_status == "missing_info"
      || claim.readiness_status == "needs_review";
    if claim.policy_id.is_none() {
      review = true;
    }

    let item = BillingWorkbenchRow {
      id: format!("claim-{}", claim.id),
      kind: "claim".to_string(),
      client_id: claim.client_id.clone(),
      client_name: cname.clone(),
      title: format!("Insurance claim for {cname}"),
      subtitle: format!("{} · {}", claim.payer_name, claim.service_code),
      status_label: label.to_string(),
      status_key: key.to_string(),
      workflow_step: None,
      needs_review: review,
      next_action: if claim.readiness_status == "missing_info" {
        "Complete missing claim info".to_string()
      } else if claim.status == "draft" {
        "Submit claim".to_string()
      } else if review {
        "Review claim".to_string()
      } else {
        "View claim details".to_string()
      },
      appointment_id: claim.appointment_id.clone(),
      invoice_id: claim.invoice_id.clone(),
      claim_id: Some(claim.id.clone()),
      remittance_id: None,
      amount_cents: Some(claim.billed_cents),
      fee_cents: None,
    };

    if review {
      needs_review.push(item.clone());
    } else if claim.status == "draft" && claim.readiness_status != "missing_info" {
      draft_claims.push(item);
    } else if matches!(claim.status.as_str(), "submitted" | "accepted") {
      submitted_claims.push(item);
    }
  }

  // Payments to post (pending remittances)
  let mut era_stmt = conn
    .prepare(
      "SELECT r.id, r.payer_name, r.trace_number, r.check_or_eft_number, r.total_paid_cents,
              r.remittance_date, r.status, r.raw_835_summary, r.created_at, r.posted_at,
              (SELECT COUNT(*) FROM era_payment_lines l WHERE l.remittance_id = r.id)
       FROM era_remittances r
       WHERE r.status = 'pending'
       ORDER BY r.remittance_date DESC LIMIT 40",
    )
    .map_err(|e| format!("era queue: {e}"))?;
  for rem in era_stmt
    .query_map([], map_era_remittance_row)
    .map_err(|e| format!("era rows: {e}"))?
  {
    let rem = rem.map_err(|e| format!("era: {e}"))?;
    let unmatched: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM era_payment_lines WHERE remittance_id = ?1 AND matched = 0",
        params![rem.id],
        |r| r.get(0),
      )
      .unwrap_or(0);
    let needs_rev = unmatched > 0;
    let item = BillingWorkbenchRow {
      id: format!("payment-{}", rem.id),
      kind: "payment".to_string(),
      client_id: String::new(),
      client_name: String::new(),
      title: format!("Payment from {}", rem.payer_name),
      subtitle: if !rem.check_or_eft_number.is_empty() {
        format!("Ref {}", rem.check_or_eft_number)
      } else {
        "Insurance payment report".to_string()
      },
      status_label: if needs_rev {
        "Needs review".to_string()
      } else {
        "Unposted".to_string()
      },
      status_key: if needs_rev {
        "needs_review".to_string()
      } else {
        "unposted".to_string()
      },
      workflow_step: None,
      needs_review: needs_rev,
      next_action: "Post payments".to_string(),
      appointment_id: None,
      invoice_id: None,
      claim_id: None,
      remittance_id: Some(rem.id),
      amount_cents: Some(rem.total_paid_cents),
      fee_cents: None,
    };
    if needs_rev {
      needs_review.push(item.clone());
    }
    payments_to_post.push(item);
  }

  // Unmatched ERA lines on posted remittances also need review
  let mut unmatched_stmt = conn
    .prepare(
      "SELECT l.id, l.remittance_id, l.claim_id, l.claim_number, l.client_id, l.paid_cents,
              l.allowed_cents, l.adjustment_cents, l.patient_responsibility_cents, l.remark_codes,
              l.matched, l.posted, l.created_at
       FROM era_payment_lines l
       JOIN era_remittances r ON r.id = l.remittance_id
       WHERE l.matched = 0 AND l.posted = 0
       LIMIT 30",
    )
    .map_err(|e| format!("unmatched lines: {e}"))?;
  for line in unmatched_stmt
    .query_map([], map_era_line_row)
    .map_err(|e| format!("unmatched query: {e}"))?
  {
    let line = line.map_err(|e| format!("line: {e}"))?;
    if payments_to_post.iter().any(|p| p.remittance_id.as_deref() == Some(line.remittance_id.as_str()))
    {
      continue;
    }
    let item = BillingWorkbenchRow {
      id: format!("era-line-{}", line.id),
      kind: "payment_line".to_string(),
      client_id: line.client_id.clone().unwrap_or_default(),
      client_name: String::new(),
      title: format!("Unmatched payment for claim {}", line.claim_number),
      subtitle: "Could not match to a claim".to_string(),
      status_label: "Needs review".to_string(),
      status_key: "needs_review".to_string(),
      workflow_step: None,
      needs_review: true,
      next_action: "Match or review payment line".to_string(),
      appointment_id: None,
      invoice_id: None,
      claim_id: line.claim_id.clone(),
      remittance_id: Some(line.remittance_id),
      amount_cents: Some(line.paid_cents),
      fee_cents: None,
    };
    needs_review.push(item);
  }

  // Client balances
  let bal_sql = if client_filter.is_some() {
    "SELECT id, client_id, appointment_id, policy_id, invoice_number, status,
            total_cents, amount_paid_cents, client_responsibility_cents, insurance_expected_cents,
            issued_at, due_at, paid_at, memo, created_at, updated_at
     FROM billing_invoices
     WHERE deleted_at IS NULL AND client_id = ?1
       AND status IN ('issued', 'partial')
       AND client_responsibility_cents > amount_paid_cents
     ORDER BY due_at ASC LIMIT 40"
  } else {
    "SELECT id, client_id, appointment_id, policy_id, invoice_number, status,
            total_cents, amount_paid_cents, client_responsibility_cents, insurance_expected_cents,
            issued_at, due_at, paid_at, memo, created_at, updated_at
     FROM billing_invoices
     WHERE deleted_at IS NULL AND status IN ('issued', 'partial')
       AND client_responsibility_cents > amount_paid_cents
     ORDER BY due_at ASC LIMIT 40"
  };
  let mut bal_stmt = conn.prepare(bal_sql).map_err(|e| format!("balance queue: {e}"))?;
  let bal_iter = if let Some(ref cid) = client_filter {
    bal_stmt.query_map(params![cid], map_invoice_row)
  } else {
    bal_stmt.query_map([], map_invoice_row)
  }
  .map_err(|e| format!("balance query: {e}"))?;

  for inv in bal_iter {
    let inv = inv.map_err(|e| format!("inv: {e}"))?;
    let due = inv.client_responsibility_cents - inv.amount_paid_cents;
    if due <= 0 {
      continue;
    }
    let cname: String = conn
      .query_row(
        "SELECT COALESCE(NULLIF(TRIM(preferred_name), ''), name) FROM clients WHERE id = ?1",
        params![inv.client_id],
        |r| r.get(0),
      )
      .unwrap_or_else(|_| "Client".to_string());
    let (_, _label) = invoice_status_label(&inv.status);
    client_balances.push(BillingWorkbenchRow {
      id: format!("balance-{}", inv.id),
      kind: "balance".to_string(),
      client_id: inv.client_id.clone(),
      client_name: cname.clone(),
      title: format!("{cname} owes on invoice"),
      subtitle: inv.invoice_number.clone(),
      status_label: "Balance due".to_string(),
      status_key: "balance_due".to_string(),
      workflow_step: None,
      needs_review: false,
      next_action: "Collect or adjust balance".to_string(),
      appointment_id: inv.appointment_id.clone(),
      invoice_id: Some(inv.id),
      claim_id: None,
      remittance_id: None,
      amount_cents: Some(due),
      fee_cents: None,
    });
  }

  Ok(BillingWorkbenchHome {
    connection_label,
    connection_ok,
    stub_mode: ch.use_stub,
    local_only_notice: "Billing data is stored only on this device. Live payer submission requires a real clearinghouse integration.".to_string(),
    sections: BillingWorkbenchSections {
      ready_to_bill,
      draft_claims,
      submitted_claims,
      payments_to_post,
      client_balances,
      needs_review,
    },
  })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingItemDetail {
  pub row: BillingWorkbenchRow,
  pub service_label: String,
  pub payer_name: Option<String>,
  pub eligibility_status: Option<String>,
  pub invoice_status: Option<String>,
  pub claim_status: Option<String>,
  pub workflow_steps: Vec<String>,
  pub advanced: BillingItemAdvanced,
  pub readiness: Option<insurance_billing::ClaimReadinessResult>,
  pub clinical: Option<insurance_billing::AppointmentClinicalFields>,
  pub claim_clinical: Option<BillingClaimClinical>,
  pub audit_trail: Vec<BillingAuditEntry>,
  pub test_submission_warning: Option<String>,
  pub denial: Option<BillingDenialDetail>,
  pub payment_preview: Option<insurance_billing::EraPostingPreview>,
  pub ledger: Vec<insurance_billing::ClientBalanceLedgerEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingClaimClinical {
  pub diagnosis_codes: Vec<String>,
  pub service_code: String,
  pub place_of_service: String,
  pub rendering_clinician: String,
  pub service_modifiers: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingAuditEntry {
  pub action: String,
  pub details: String,
  pub created_at: i64,
  pub entity_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingDenialDetail {
  pub denial_reason: String,
  pub payer_note: String,
  pub next_action: String,
  pub outcome: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingItemAdvanced {
  pub claim_number: Option<String>,
  pub invoice_number: Option<String>,
  pub clearinghouse_reference: Option<String>,
  pub era_raw_summary: Option<String>,
  pub trace_number: Option<String>,
  pub claim_notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingItemDetailParams {
  pub kind: String,
  pub id: String,
}

fn load_client_ledger(conn: &rusqlite::Connection, client_id: &str) -> Vec<insurance_billing::ClientBalanceLedgerEntry> {
  let mut out = Vec::new();
  if let Ok(mut stmt) = conn.prepare(
    "SELECT id, client_id, entry_type, amount_cents, balance_after_cents, description,
            appointment_id, invoice_id, claim_id, payment_id, entry_date, created_at
     FROM client_balance_ledger
     WHERE client_id = ?1
     ORDER BY entry_date DESC, created_at DESC
     LIMIT 40",
  ) {
    if let Ok(rows) = stmt.query_map(params![client_id], |row| {
      Ok(insurance_billing::ClientBalanceLedgerEntry {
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
    }) {
      out.extend(rows.flatten());
    }
  }
  out
}

fn load_audit_trail(conn: &rusqlite::Connection, entity_type: &str, entity_id: &str) -> Vec<BillingAuditEntry> {
  let mut out = Vec::new();
  if let Ok(mut stmt) = conn.prepare(
    "SELECT action, details, created_at, entity_id
     FROM audit_logs
     WHERE entity_type = ?1 AND entity_id = ?2
     ORDER BY created_at DESC LIMIT 30",
  ) {
    if let Ok(rows) = stmt.query_map(params![entity_type, entity_id], |row| {
      Ok(BillingAuditEntry {
        action: row.get(0)?,
        details: row.get(1)?,
        created_at: row.get(2)?,
        entity_id: Some(row.get(3)?),
      })
    }) {
      for row in rows.flatten() {
        out.push(row);
      }
    }
  }
  out
}

#[tauri::command]
pub fn get_billing_item_detail(
  params: BillingItemDetailParams,
  state: State<'_, DbState>,
) -> Result<BillingItemDetail, String> {
  let conn = open_conn(&state.db_path)?;
  let kind = params.kind.trim();
  let id_input = params.id.trim();
  let raw_id = id_input
    .strip_prefix("session-")
    .or_else(|| id_input.strip_prefix("claim-"))
    .or_else(|| id_input.strip_prefix("payment-"))
    .or_else(|| id_input.strip_prefix("balance-"))
    .unwrap_or(id_input);

  if kind == "session" {
    let appt_id = raw_id;
    let billing = crate::billing::resolve_billing_for_appointment(&conn, appt_id)?;
    let (client_id, start, _end, title, appt_type): (String, i64, i64, String, String) = conn
      .query_row(
        "SELECT client_id, start_time, end_time, title, appointment_type FROM appointments WHERE id = ?1",
        params![appt_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
      )
      .map_err(|e| format!("appt detail: {e}"))?;
    let cname: String = conn
      .query_row(
        "SELECT COALESCE(NULLIF(TRIM(preferred_name), ''), name) FROM clients WHERE id = ?1",
        params![client_id],
        |r| r.get(0),
      )
      .unwrap_or_else(|_| "Client".to_string());
    let inv_id: Option<String> = conn
      .query_row(
        "SELECT id FROM billing_invoices WHERE appointment_id = ?1 AND deleted_at IS NULL LIMIT 1",
        params![appt_id],
        |r| r.get(0),
      )
      .optional()
      .ok()
      .flatten();
    let clm_id: Option<String> = conn
      .query_row(
        "SELECT id FROM insurance_claims WHERE appointment_id = ?1 AND deleted_at IS NULL LIMIT 1",
        params![appt_id],
        |r| r.get(0),
      )
      .optional()
      .ok()
      .flatten();
    let inv_st = inv_id.as_ref().and_then(|id| {
      conn
        .query_row(
          "SELECT status FROM billing_invoices WHERE id = ?1",
          params![id],
          |r| r.get::<_, String>(0),
        )
        .ok()
    });
    let clm_st = clm_id.as_ref().and_then(|id| {
      conn
        .query_row(
          "SELECT status FROM insurance_claims WHERE id = ?1",
          params![id],
          |r| r.get::<_, String>(0),
        )
        .ok()
    });
    let policy_count: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM client_insurance_policies WHERE client_id = ?1 AND deleted_at IS NULL",
        params![client_id],
        |r| r.get(0),
      )
      .unwrap_or(0);
    let (wf, label, review, next) = session_workflow(
      inv_id.is_some(),
      inv_st.as_deref(),
      clm_id.is_some(),
      clm_st.as_deref(),
      billing.fee_cents,
      policy_count > 0,
      billing.billing_no_charge,
    );
    let service = if !appt_type.trim().is_empty() {
      appt_type
    } else {
      title
    };
    let row = BillingWorkbenchRow {
      id: format!("session-{appt_id}"),
      kind: "session".to_string(),
      client_id: client_id.clone(),
      client_name: cname.clone(),
      title: format!("{service} with {cname}"),
      subtitle: format_session_date(start),
      status_label: label.to_string(),
      status_key: wf.unwrap_or("ready").to_string(),
      workflow_step: wf.map(|s| s.to_string()),
      needs_review: review,
      next_action: next.to_string(),
      appointment_id: Some(appt_id.to_string()),
      invoice_id: inv_id.clone(),
      claim_id: clm_id,
      remittance_id: None,
      amount_cents: Some(billing.fee_cents),
      fee_cents: Some(billing.fee_cents),
    };
    let readiness = insurance_billing::validate_claim_readiness_for_appointment(&conn, appt_id).ok();
    let clinical = insurance_billing::load_appointment_clinical_fields(&conn, appt_id).ok();
    let mut audit = load_audit_trail(&conn, "appointment", appt_id);
    if let Some(ref iid) = inv_id {
      audit.extend(load_audit_trail(&conn, "invoice", iid));
    }
    audit.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    audit.truncate(30);
    let ledger = load_client_ledger(&conn, &client_id);
    return Ok(BillingItemDetail {
      row,
      service_label: billing.service_label,
      payer_name: billing.primary_payer_name,
      eligibility_status: billing.eligibility_status,
      invoice_status: inv_st,
      claim_status: clm_st,
      workflow_steps: vec![
        "Ready to bill".to_string(),
        "Invoice created".to_string(),
        "Claim ready".to_string(),
        "Claim submitted".to_string(),
        "Payment received".to_string(),
        "Client balance updated".to_string(),
      ],
      advanced: BillingItemAdvanced {
        claim_number: None,
        invoice_number: None,
        clearinghouse_reference: None,
        era_raw_summary: None,
        trace_number: None,
        claim_notes: None,
      },
      readiness,
      clinical,
      claim_clinical: None,
      audit_trail: audit,
      test_submission_warning: None,
      denial: None,
      payment_preview: None,
      ledger,
    });
  }

  if kind == "claim" {
    let claim_id = raw_id;
    let claim = conn
      .query_row(
        &format!("SELECT {CLAIM_SELECT} FROM insurance_claims WHERE id = ?1"),
        params![claim_id],
        map_claim_row,
      )
      .map_err(|e| format!("claim detail: {e}"))?;
    let (key, label) = claim_status_label(&claim.status, &claim.readiness_status, claim.test_submission);
    let cname: String = conn
      .query_row(
        "SELECT COALESCE(NULLIF(TRIM(preferred_name), ''), name) FROM clients WHERE id = ?1",
        params![claim.client_id],
        |r| r.get(0),
      )
      .unwrap_or_else(|_| "Client".to_string());
    let review = key == "needs_review"
      || claim.readiness_status == "missing_info"
      || claim.status == "denied";
    let row = BillingWorkbenchRow {
      id: format!("claim-{claim_id}"),
      kind: "claim".to_string(),
      client_id: claim.client_id.clone(),
      client_name: cname.clone(),
      title: format!("Insurance claim for {cname}"),
      subtitle: format!("{} · {}", claim.payer_name, claim.service_code),
      status_label: label.to_string(),
      status_key: key.to_string(),
      workflow_step: None,
      needs_review: review,
      next_action: if claim.readiness_status == "missing_info" {
        "Complete missing claim info".to_string()
      } else if claim.status == "draft" {
        "Submit claim".to_string()
      } else {
        "Review claim".to_string()
      },
      appointment_id: claim.appointment_id.clone(),
      invoice_id: claim.invoice_id.clone(),
      claim_id: Some(claim.id.clone()),
      remittance_id: None,
      amount_cents: Some(claim.billed_cents),
      fee_cents: None,
    };
    let readiness = insurance_billing::validate_claim_readiness_for_claim(&conn, claim_id).ok();
    let clinical = claim
      .appointment_id
      .as_deref()
      .and_then(|appt| insurance_billing::load_appointment_clinical_fields(&conn, appt).ok());
    let claim_clinical = Some(BillingClaimClinical {
      diagnosis_codes: serde_json::from_str(&claim.diagnosis_codes_json).unwrap_or_default(),
      service_code: claim.service_code.clone(),
      place_of_service: claim.place_of_service.clone(),
      rendering_clinician: claim.rendering_clinician.clone(),
      service_modifiers: serde_json::from_str(&claim.service_modifiers_json).unwrap_or_default(),
    });
    let test_warning = if claim.test_submission {
      Some("This claim was submitted in test mode. No real payer submission occurred.".to_string())
    } else {
      None
    };
    let denial = if claim.status == "denied" || claim.readiness_status == "denied" {
      Some(BillingDenialDetail {
        denial_reason: claim.denial_reason.clone(),
        payer_note: claim.payer_note.clone(),
        next_action: claim.denial_next_action.clone(),
        outcome: if claim.status == "partial" {
          "Partially paid".to_string()
        } else if claim.status == "denied" {
          "Denied".to_string()
        } else {
          "Needs review".to_string()
        },
      })
    } else {
      None
    };
    let mut audit = load_audit_trail(&conn, "claim", claim_id);
    audit.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    let ledger = load_client_ledger(&conn, &claim.client_id);
    return Ok(BillingItemDetail {
      row,
      service_label: claim.service_code.clone(),
      payer_name: Some(claim.payer_name.clone()),
      eligibility_status: None,
      invoice_status: claim.invoice_id.as_ref().and_then(|id| {
        conn
          .query_row(
            "SELECT status FROM billing_invoices WHERE id = ?1",
            params![id],
            |r| r.get(0),
          )
          .ok()
      }),
      claim_status: Some(claim.status.clone()),
      workflow_steps: vec![],
      advanced: BillingItemAdvanced {
        claim_number: Some(claim.claim_number.clone()),
        invoice_number: claim.invoice_id.as_ref().and_then(|id| {
          conn
            .query_row(
              "SELECT invoice_number FROM billing_invoices WHERE id = ?1",
              params![id],
              |r| r.get(0),
            )
            .ok()
        }),
        clearinghouse_reference: if claim.submission_reference.is_empty() {
          None
        } else {
          Some(claim.submission_reference.clone())
        },
        era_raw_summary: None,
        trace_number: None,
        claim_notes: if claim.notes.is_empty() {
          None
        } else {
          Some(claim.notes.clone())
        },
      },
      readiness,
      clinical,
      claim_clinical,
      audit_trail: audit,
      test_submission_warning: test_warning,
      denial,
      payment_preview: None,
      ledger,
    });
  }

  if kind == "payment" {
    let remittance_id = raw_id;
    let preview = insurance_billing::build_era_posting_preview(&conn, remittance_id)?;
    let rem = conn
      .query_row(
        "SELECT payer_name, total_paid_cents FROM era_remittances WHERE id = ?1",
        params![remittance_id],
        |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
      )
      .map_err(|e| format!("remittance detail: {e}"))?;
    let row = BillingWorkbenchRow {
      id: format!("payment-{remittance_id}"),
      kind: "payment".to_string(),
      client_id: String::new(),
      client_name: String::new(),
      title: format!("Payment from {}", rem.0),
      subtitle: "Insurance payment report".to_string(),
      status_label: "Unposted".to_string(),
      status_key: "unposted".to_string(),
      workflow_step: None,
      needs_review: preview.unmatched_line_count > 0,
      next_action: "Post payment".to_string(),
      appointment_id: None,
      invoice_id: None,
      claim_id: None,
      remittance_id: Some(remittance_id.to_string()),
      amount_cents: Some(rem.1),
      fee_cents: None,
    };
    let audit = load_audit_trail(&conn, "era", remittance_id);
    return Ok(BillingItemDetail {
      row,
      service_label: String::new(),
      payer_name: Some(rem.0),
      eligibility_status: None,
      invoice_status: None,
      claim_status: None,
      workflow_steps: vec![],
      advanced: BillingItemAdvanced {
        claim_number: None,
        invoice_number: None,
        clearinghouse_reference: None,
        era_raw_summary: conn
          .query_row(
            "SELECT raw_835_summary FROM era_remittances WHERE id = ?1",
            params![remittance_id],
            |r| r.get(0),
          )
          .ok(),
        trace_number: conn
          .query_row(
            "SELECT trace_number FROM era_remittances WHERE id = ?1",
            params![remittance_id],
            |r| r.get(0),
          )
          .ok(),
        claim_notes: None,
      },
      readiness: None,
      clinical: None,
      claim_clinical: None,
      audit_trail: audit,
      test_submission_warning: None,
      denial: None,
      payment_preview: Some(preview),
      ledger: vec![],
    });
  }

  if kind == "balance" {
    let invoice_id = raw_id;
    let inv = conn
      .query_row(
        "SELECT id, client_id, appointment_id, invoice_number, status, total_cents,
                amount_paid_cents, client_responsibility_cents
         FROM billing_invoices WHERE id = ?1",
        params![invoice_id],
        |r| {
          Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, i64>(5)?,
            r.get::<_, i64>(6)?,
            r.get::<_, i64>(7)?,
          ))
        },
      )
      .map_err(|e| format!("balance detail: {e}"))?;
    let due = inv.7 - inv.6;
    let cname: String = conn
      .query_row(
        "SELECT COALESCE(NULLIF(TRIM(preferred_name), ''), name) FROM clients WHERE id = ?1",
        params![inv.1],
        |r| r.get(0),
      )
      .unwrap_or_else(|_| "Client".to_string());
    let row = BillingWorkbenchRow {
      id: format!("balance-{invoice_id}"),
      kind: "balance".to_string(),
      client_id: inv.1.clone(),
      client_name: cname.clone(),
      title: format!("{cname} owes on invoice"),
      subtitle: inv.3.clone(),
      status_label: "Balance due".to_string(),
      status_key: "balance_due".to_string(),
      workflow_step: None,
      needs_review: false,
      next_action: "Record payment".to_string(),
      appointment_id: inv.2.clone(),
      invoice_id: Some(invoice_id.to_string()),
      claim_id: None,
      remittance_id: None,
      amount_cents: Some(due.max(0)),
      fee_cents: None,
    };
    let ledger = load_client_ledger(&conn, &inv.1);
    let audit = load_audit_trail(&conn, "invoice", invoice_id);
    return Ok(BillingItemDetail {
      row,
      service_label: String::new(),
      payer_name: None,
      eligibility_status: None,
      invoice_status: Some(inv.4),
      claim_status: None,
      workflow_steps: vec![],
      advanced: BillingItemAdvanced {
        claim_number: None,
        invoice_number: Some(inv.3),
        clearinghouse_reference: None,
        era_raw_summary: None,
        trace_number: None,
        claim_notes: None,
      },
      readiness: None,
      clinical: None,
      claim_clinical: None,
      audit_trail: audit,
      test_submission_warning: None,
      denial: None,
      payment_preview: None,
      ledger,
    });
  }

  Err("Detail not found for this item type.".to_string())
}
