//! Appointment billing snapshots and fee schedule lookups (SQLite only).

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::{append_audit_log, now_unix, open_conn, DbState};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppointmentBillingSnapshot {
  pub appointment_id: String,
  pub service_label: String,
  pub service_code: String,
  pub fee_cents: i64,
  pub client_owes_cents: i64,
  pub billing_no_charge: bool,
  pub insurance_label: String,
  pub primary_payer_name: Option<String>,
  pub eligibility_status: Option<String>,
  pub eligibility_checked_at: Option<i64>,
}

struct FeeScheduleRow {
  service_code: String,
  label: String,
  fee_cents: i64,
}

fn appointment_duration_minutes(start_time: i64, end_time: i64) -> i64 {
  ((end_time - start_time) / 60).max(1)
}

fn lookup_fee_schedule(
  conn: &Connection,
  service_code: &str,
  duration_mins: i64,
) -> Result<Option<FeeScheduleRow>, String> {
  let code = service_code.trim();
  if !code.is_empty() {
    let exact: Option<FeeScheduleRow> = conn
      .query_row(
        "SELECT service_code, label, fee_cents FROM fee_schedule WHERE service_code = ?1 ORDER BY sort_order ASC LIMIT 1",
        params![code],
        |row| {
          Ok(FeeScheduleRow {
            service_code: row.get(0)?,
            label: row.get(1)?,
            fee_cents: row.get(2)?,
          })
        },
      )
      .optional()
      .map_err(|e| format!("fee schedule by code: {e}"))?;
    if exact.is_some() {
      return Ok(exact);
    }
  }

  conn
    .query_row(
      "SELECT service_code, label, fee_cents FROM fee_schedule
       ORDER BY ABS(duration_minutes - ?1) ASC, sort_order ASC
       LIMIT 1",
      params![duration_mins],
      |row| {
        Ok(FeeScheduleRow {
          service_code: row.get(0)?,
          label: row.get(1)?,
          fee_cents: row.get(2)?,
        })
      },
    )
    .optional()
    .map_err(|e| format!("fee schedule by duration: {e}"))
}

fn build_service_label(
  appointment_type: &str,
  schedule_label: &str,
  service_code: &str,
  duration_mins: i64,
) -> String {
  let appt_type = appointment_type.trim();
  if !appt_type.is_empty() {
    return appt_type.to_string();
  }
  let label = schedule_label.trim();
  if !label.is_empty() {
    return label.to_string();
  }
  let code = service_code.trim();
  if !code.is_empty() {
    return format!("{code} Psychotherapy, {duration_mins} min");
  }
  format!("90837 Psychotherapy, {duration_mins} min")
}

pub(crate) fn resolve_billing_for_appointment(
  conn: &Connection,
  appointment_id: &str,
) -> Result<AppointmentBillingSnapshot, String> {
  let row = conn
    .query_row(
      "SELECT appointment_type, start_time, end_time,
              COALESCE(service_code, ''), fee_cents, client_owes_cents,
              COALESCE(billing_no_charge, 0), COALESCE(insurance_label, 'Insurance')
       FROM appointments
       WHERE id = ?1 AND deleted_at IS NULL",
      params![appointment_id],
      |row| {
        Ok((
          row.get::<_, String>(0)?,
          row.get::<_, i64>(1)?,
          row.get::<_, i64>(2)?,
          row.get::<_, String>(3)?,
          row.get::<_, Option<i64>>(4)?,
          row.get::<_, Option<i64>>(5)?,
          row.get::<_, i64>(6)?,
          row.get::<_, String>(7)?,
        ))
      },
    )
    .map_err(|e| format!("appointment billing row: {e}"))?;

  let (
    appointment_type,
    start_time,
    end_time,
    stored_code,
    fee_cents_opt,
    client_owes_opt,
    billing_no_charge_raw,
    insurance_label,
  ) = row;

  let duration_mins = appointment_duration_minutes(start_time, end_time);
  let schedule = lookup_fee_schedule(conn, &stored_code, duration_mins)?;
  let (service_code, schedule_label, schedule_fee) = schedule
    .map(|s| (s.service_code, s.label, s.fee_cents))
    .unwrap_or_else(|| {
      (
        if stored_code.is_empty() {
          "90837".to_string()
        } else {
          stored_code.clone()
        },
        "90837 Psychotherapy, 60 min".to_string(),
        19_500,
      )
    });

  let fee_cents = fee_cents_opt.unwrap_or(schedule_fee);
  let client_owes_cents = client_owes_opt.unwrap_or(0);
  let service_label = build_service_label(
    &appointment_type,
    &schedule_label,
    &service_code,
    duration_mins,
  );

  let client_id: String = conn
    .query_row(
      "SELECT client_id FROM appointments WHERE id = ?1",
      params![appointment_id],
      |row| row.get(0),
    )
    .map_err(|e| format!("appointment client: {e}"))?;

  let policy = crate::insurance_billing::primary_policy_for_client(&conn, &client_id).ok().flatten();

  let primary_payer_name = policy.as_ref().map(|p| p.payer_name.clone());
  let insurance_label = if let Some(ref p) = policy {
    if !p.payer_name.trim().is_empty() {
      p.payer_name.clone()
    } else {
      insurance_label
    }
  } else {
    insurance_label
  };

  let latest_eligibility =
    crate::insurance_billing::latest_eligibility_for_client(&conn, &client_id).ok().flatten();
  let eligibility_status = latest_eligibility.as_ref().map(|e| e.status.clone());
  let eligibility_checked_at = latest_eligibility.map(|e| e.checked_at);

  Ok(AppointmentBillingSnapshot {
    appointment_id: appointment_id.to_string(),
    service_label,
    service_code,
    fee_cents,
    client_owes_cents,
    billing_no_charge: billing_no_charge_raw != 0,
    insurance_label,
    primary_payer_name,
    eligibility_status,
    eligibility_checked_at,
  })
}

#[tauri::command]
pub fn get_appointment_billing(
  appointment_id: String,
  state: State<'_, DbState>,
) -> Result<AppointmentBillingSnapshot, String> {
  let id = appointment_id.trim();
  if id.is_empty() {
    return Err("appointment_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  resolve_billing_for_appointment(&conn, id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAppointmentBillingPayload {
  pub appointment_id: String,
  #[serde(default)]
  pub service_code: Option<String>,
  #[serde(default)]
  pub fee_cents: Option<i64>,
  #[serde(default)]
  pub client_owes_cents: Option<i64>,
  #[serde(default)]
  pub billing_no_charge: Option<bool>,
  #[serde(default)]
  pub insurance_label: Option<String>,
}

#[tauri::command]
pub fn update_appointment_billing(
  payload: UpdateAppointmentBillingPayload,
  state: State<'_, DbState>,
) -> Result<AppointmentBillingSnapshot, String> {
  let id = payload.appointment_id.trim();
  if id.is_empty() {
    return Err("appointment_id is required".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let exists: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM appointments WHERE id = ?1 AND deleted_at IS NULL",
      params![id],
      |r| r.get(0),
    )
    .map_err(|e| format!("appointment exists check: {e}"))?;
  if exists == 0 {
    return Err("appointment not found".to_string());
  }

  if let Some(ref code) = payload.service_code {
    let trimmed = code.trim();
    if trimmed.len() > 32 {
      return Err("service_code is too long".to_string());
    }
    conn
      .execute(
        "UPDATE appointments SET service_code = ?1, updated_at = ?2 WHERE id = ?3",
        params![trimmed, now_unix(), id],
      )
      .map_err(|e| format!("update service_code: {e}"))?;
  }
  if let Some(fee) = payload.fee_cents {
    if fee < 0 {
      return Err("fee_cents must be >= 0".to_string());
    }
    conn
      .execute(
        "UPDATE appointments SET fee_cents = ?1, updated_at = ?2 WHERE id = ?3",
        params![fee, now_unix(), id],
      )
      .map_err(|e| format!("update fee_cents: {e}"))?;
  }
  if let Some(owes) = payload.client_owes_cents {
    if owes < 0 {
      return Err("client_owes_cents must be >= 0".to_string());
    }
    conn
      .execute(
        "UPDATE appointments SET client_owes_cents = ?1, updated_at = ?2 WHERE id = ?3",
        params![owes, now_unix(), id],
      )
      .map_err(|e| format!("update client_owes_cents: {e}"))?;
  }
  if let Some(no_charge) = payload.billing_no_charge {
    conn
      .execute(
        "UPDATE appointments SET billing_no_charge = ?1, updated_at = ?2 WHERE id = ?3",
        params![if no_charge { 1i64 } else { 0i64 }, now_unix(), id],
      )
      .map_err(|e| format!("update billing_no_charge: {e}"))?;
  }
  if let Some(ref label) = payload.insurance_label {
    let trimmed = label.trim();
    if trimmed.is_empty() {
      return Err("insurance_label cannot be empty".to_string());
    }
    conn
      .execute(
        "UPDATE appointments SET insurance_label = ?1, updated_at = ?2 WHERE id = ?3",
        params![trimmed, now_unix(), id],
      )
      .map_err(|e| format!("update insurance_label: {e}"))?;
  }

  append_audit_log(
    &conn,
    "appointment",
    "billing_updated",
    id,
    "Updated appointment billing",
  )?;

  resolve_billing_for_appointment(&conn, id)
}

pub(crate) fn apply_default_billing_on_create(
  conn: &Connection,
  appointment_id: &str,
  start_time: i64,
  end_time: i64,
  appointment_type: &str,
) -> Result<(), String> {
  let duration_mins = appointment_duration_minutes(start_time, end_time);
  let schedule = lookup_fee_schedule(conn, "", duration_mins)?;
  let (code, fee) = schedule
    .map(|s| (s.service_code, s.fee_cents))
    .unwrap_or(("90837".to_string(), 19_500));
  let label_hint = appointment_type.trim();
  let service_code = if label_hint.contains("90834") {
    "90834".to_string()
  } else if label_hint.contains("90832") {
    "90832".to_string()
  } else if label_hint.contains("90837") {
    "90837".to_string()
  } else {
    code
  };
  conn
    .execute(
      "UPDATE appointments
       SET service_code = ?1, fee_cents = ?2, client_owes_cents = 0, billing_no_charge = 1
       WHERE id = ?3 AND fee_cents IS NULL",
      params![service_code, fee, appointment_id],
    )
    .map_err(|e| format!("default billing on create: {e}"))?;
  Ok(())
}
