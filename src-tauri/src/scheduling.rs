//! Local appointments and reusable color tags (SQLite only).

use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::{append_audit_log, now_unix, open_conn, DbState};

#[derive(Debug, Serialize)]
pub struct AppointmentTag {
  pub id: String,
  pub name: String,
  pub color_hex: String,
  pub created_at: i64,
}

#[derive(Debug, Serialize)]
pub struct Appointment {
  pub id: String,
  pub client_id: String,
  pub title: String,
  pub appointment_type: String,
  pub start_time: i64,
  pub end_time: i64,
  pub location: String,
  pub status: String,
  pub color_tag: String,
  pub memo: String,
  pub created_at: i64,
  pub updated_at: i64,
  pub deleted_at: Option<i64>,
}

fn norm_hex_color(raw: &str) -> Result<String, String> {
  let s = raw.trim();
  let hex: String = if let Some(stripped) = s.strip_prefix('#') {
    stripped.to_string()
  } else {
    s.to_string()
  };
  if hex.len() != 6 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
    return Err("color_hex must be 6 hex digits, e.g. #4A7C9E".to_string());
  }
  Ok(format!("#{}", hex.to_ascii_uppercase()))
}

fn norm_status(s: &str) -> String {
  match s.trim().to_lowercase().as_str() {
    "completed" => "completed".to_string(),
    "cancelled" => "cancelled".to_string(),
    "no_show" | "no-show" | "noshow" => "no_show".to_string(),
    _ => "scheduled".to_string(),
  }
}

#[tauri::command]
pub fn list_appointment_tags(state: State<'_, DbState>) -> Result<Vec<AppointmentTag>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, name, color_hex, created_at FROM appointment_tags ORDER BY name COLLATE NOCASE",
    )
    .map_err(|e| format!("list tags: {e}"))?;
  let rows = stmt
    .query_map([], |row| {
      Ok(AppointmentTag {
        id: row.get(0)?,
        name: row.get(1)?,
        color_hex: row.get(2)?,
        created_at: row.get(3)?,
      })
    })
    .map_err(|e| format!("list tags query: {e}"))?;
  rows
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("list tags collect: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateAppointmentTagPayload {
  pub name: String,
  pub color_hex: String,
}

#[tauri::command]
pub fn create_appointment_tag(
  payload: CreateAppointmentTagPayload,
  state: State<'_, DbState>,
) -> Result<AppointmentTag, String> {
  let name = payload.name.trim().to_string();
  if name.is_empty() {
    return Err("tag name is required".to_string());
  }
  let color_hex = norm_hex_color(&payload.color_hex)?;
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO appointment_tags (id, name, color_hex, created_at) VALUES (?1, ?2, ?3, ?4)",
      params![id, name, color_hex, now],
    )
    .map_err(|e| format!("create tag: {e}"))?;
  append_audit_log(
    &conn,
    "appointment_tag",
    "created",
    &id,
    "Created appointment tag",
  )?;
  Ok(AppointmentTag {
    id,
    name,
    color_hex,
    created_at: now,
  })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAppointmentTagPayload {
  pub id: String,
  pub name: String,
  pub color_hex: String,
}

#[tauri::command]
pub fn update_appointment_tag(
  payload: UpdateAppointmentTagPayload,
  state: State<'_, DbState>,
) -> Result<AppointmentTag, String> {
  let name = payload.name.trim().to_string();
  if name.is_empty() {
    return Err("tag name is required".to_string());
  }
  let color_hex = norm_hex_color(&payload.color_hex)?;
  let conn = open_conn(&state.db_path)?;
  let changed = conn
    .execute(
      "UPDATE appointment_tags SET name = ?1, color_hex = ?2 WHERE id = ?3",
      params![name, color_hex, payload.id],
    )
    .map_err(|e| format!("update tag: {e}"))?;
  if changed == 0 {
    return Err("tag not found".to_string());
  }
  append_audit_log(
    &conn,
    "appointment_tag",
    "updated",
    &payload.id,
    "Updated appointment tag",
  )?;
  let row = conn
    .query_row(
      "SELECT id, name, color_hex, created_at FROM appointment_tags WHERE id = ?1",
      params![payload.id],
      |r| {
        Ok(AppointmentTag {
          id: r.get(0)?,
          name: r.get(1)?,
          color_hex: r.get(2)?,
          created_at: r.get(3)?,
        })
      },
    )
    .map_err(|e| format!("read tag: {e}"))?;
  Ok(row)
}

#[tauri::command]
pub fn delete_appointment_tag(tag_id: String, state: State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let in_use: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM appointments
       WHERE deleted_at IS NULL AND color_tag = ?1",
      params![tag_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("tag in use check: {e}"))?;
  if in_use > 0 {
    return Err("tag is still assigned to active appointments".to_string());
  }
  let changed = conn
    .execute(
      "DELETE FROM appointment_tags WHERE id = ?1",
      params![tag_id],
    )
    .map_err(|e| format!("delete tag: {e}"))?;
  if changed == 0 {
    return Err("tag not found".to_string());
  }
  append_audit_log(
    &conn,
    "appointment_tag",
    "deleted",
    &tag_id,
    "Deleted appointment tag",
  )?;
  Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAppointmentsParams {
  pub from_ts: i64,
  pub to_ts: i64,
  #[serde(default)]
  pub client_id: Option<String>,
  #[serde(default)]
  pub status: Option<String>,
  #[serde(default)]
  pub tag_id: Option<String>,
  #[serde(default)]
  pub include_deleted: bool,
}

#[tauri::command]
pub fn list_appointments(
  filters: ListAppointmentsParams,
  state: State<'_, DbState>,
) -> Result<Vec<Appointment>, String> {
  if filters.to_ts < filters.from_ts {
    return Err("to_ts must be >= from_ts".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let client_filter: Option<String> = filters
    .client_id
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());
  let status_filter: Option<String> = filters
    .status
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
    .map(|s| norm_status(&s));
  let tag_filter: Option<String> = filters
    .tag_id
    .as_ref()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());
  let include_deleted = if filters.include_deleted { 1i64 } else { 0i64 };
  let mut stmt = conn
    .prepare(
      "SELECT a.id, a.client_id, a.title, a.appointment_type, a.start_time, a.end_time, a.location, a.status, a.color_tag, a.memo, a.created_at, a.updated_at, a.deleted_at
       FROM appointments a
       JOIN clients c ON c.id = a.client_id AND c.deleted_at IS NULL
       WHERE a.start_time >= ?1 AND a.start_time < ?2
         AND (?3 = 1 OR a.deleted_at IS NULL)
         AND (?4 IS NULL OR a.client_id = ?4)
         AND (?5 IS NULL OR a.status = ?5)
         AND (?6 IS NULL OR a.color_tag = ?6)
       ORDER BY a.start_time ASC, a.id ASC",
    )
    .map_err(|e| format!("list appts: {e}"))?;
  let rows = stmt
    .query_map(
      params![
        filters.from_ts,
        filters.to_ts,
        include_deleted,
        client_filter,
        status_filter,
        tag_filter,
      ],
      |row| {
        Ok(Appointment {
          id: row.get(0)?,
          client_id: row.get(1)?,
          title: row.get(2)?,
          appointment_type: row.get(3)?,
          start_time: row.get(4)?,
          end_time: row.get(5)?,
          location: row.get(6)?,
          status: row.get(7)?,
          color_tag: row.get(8)?,
          memo: row.get(9)?,
          created_at: row.get(10)?,
          updated_at: row.get(11)?,
          deleted_at: row.get(12)?,
        })
      },
    )
    .map_err(|e| format!("list appts query: {e}"))?;
  rows
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("list appts collect: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateAppointmentPayload {
  pub client_id: String,
  pub title: String,
  #[serde(default)]
  pub appointment_type: String,
  pub start_time: i64,
  pub end_time: i64,
  #[serde(default)]
  pub location: String,
  #[serde(default)]
  pub status: String,
  #[serde(default)]
  pub color_tag: String,
  #[serde(default)]
  pub memo: String,
}

#[tauri::command]
pub fn create_appointment(
  payload: CreateAppointmentPayload,
  state: State<'_, DbState>,
) -> Result<Appointment, String> {
  if payload.end_time <= payload.start_time {
    return Err("end_time must be after start_time".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let client_ok: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM clients WHERE id = ?1 AND deleted_at IS NULL",
      params![payload.client_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("client check: {e}"))?;
  if client_ok == 0 {
    return Err("client not found".to_string());
  }
  let color_tag = payload.color_tag.trim().to_string();
  if !color_tag.is_empty() {
    let tag_ok: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM appointment_tags WHERE id = ?1",
        params![color_tag],
        |r| r.get(0),
      )
      .map_err(|e| format!("tag check: {e}"))?;
    if tag_ok == 0 {
      return Err("color tag not found".to_string());
    }
  }
  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let status = norm_status(&payload.status);
  conn
    .execute(
      "INSERT INTO appointments (id, client_id, title, appointment_type, start_time, end_time, location, status, color_tag, memo, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL)",
      params![
        id,
        payload.client_id,
        payload.title.trim(),
        payload.appointment_type.trim(),
        payload.start_time,
        payload.end_time,
        payload.location.trim(),
        status,
        color_tag,
        payload.memo.trim(),
        now,
        now,
      ],
    )
    .map_err(|e| format!("create appointment: {e}"))?;
  crate::billing::apply_default_billing_on_create(
    &conn,
    &id,
    payload.start_time,
    payload.end_time,
    &payload.appointment_type,
  )?;
  append_audit_log(
    &conn,
    "appointment",
    "created",
    &id,
    "Created appointment",
  )?;
  Ok(Appointment {
    id,
    client_id: payload.client_id,
    title: payload.title.trim().to_string(),
    appointment_type: payload.appointment_type.trim().to_string(),
    start_time: payload.start_time,
    end_time: payload.end_time,
    location: payload.location.trim().to_string(),
    status,
    color_tag,
    memo: payload.memo.trim().to_string(),
    created_at: now,
    updated_at: now,
    deleted_at: None,
  })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAppointmentPayload {
  pub id: String,
  pub client_id: String,
  pub title: String,
  #[serde(default)]
  pub appointment_type: String,
  pub start_time: i64,
  pub end_time: i64,
  #[serde(default)]
  pub location: String,
  #[serde(default)]
  pub status: String,
  #[serde(default)]
  pub color_tag: String,
  #[serde(default)]
  pub memo: String,
}

#[tauri::command]
pub fn update_appointment(
  payload: UpdateAppointmentPayload,
  state: State<'_, DbState>,
) -> Result<Appointment, String> {
  if payload.end_time <= payload.start_time {
    return Err("end_time must be after start_time".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let client_ok: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM clients WHERE id = ?1 AND deleted_at IS NULL",
      params![payload.client_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("client check: {e}"))?;
  if client_ok == 0 {
    return Err("client not found".to_string());
  }
  let color_tag = payload.color_tag.trim().to_string();
  if !color_tag.is_empty() {
    let tag_ok: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM appointment_tags WHERE id = ?1",
        params![color_tag],
        |r| r.get(0),
      )
      .map_err(|e| format!("tag check: {e}"))?;
    if tag_ok == 0 {
      return Err("color tag not found".to_string());
    }
  }
  let now = now_unix();
  let status = norm_status(&payload.status);
  let changed = conn
    .execute(
      "UPDATE appointments SET client_id = ?1, title = ?2, appointment_type = ?3, start_time = ?4, end_time = ?5, location = ?6, status = ?7, color_tag = ?8, memo = ?9, updated_at = ?10
       WHERE id = ?11 AND deleted_at IS NULL",
      params![
        payload.client_id,
        payload.title.trim(),
        payload.appointment_type.trim(),
        payload.start_time,
        payload.end_time,
        payload.location.trim(),
        status,
        color_tag,
        payload.memo.trim(),
        now,
        payload.id,
      ],
    )
    .map_err(|e| format!("update appointment: {e}"))?;
  if changed == 0 {
    return Err("appointment not found".to_string());
  }
  append_audit_log(
    &conn,
    "appointment",
    "updated",
    &payload.id,
    "Updated appointment",
  )?;
  conn
    .query_row(
      "SELECT id, client_id, title, appointment_type, start_time, end_time, location, status, color_tag, memo, created_at, updated_at, deleted_at FROM appointments WHERE id = ?1",
      params![payload.id],
      |row| {
        Ok(Appointment {
          id: row.get(0)?,
          client_id: row.get(1)?,
          title: row.get(2)?,
          appointment_type: row.get(3)?,
          start_time: row.get(4)?,
          end_time: row.get(5)?,
          location: row.get(6)?,
          status: row.get(7)?,
          color_tag: row.get(8)?,
          memo: row.get(9)?,
          created_at: row.get(10)?,
          updated_at: row.get(11)?,
          deleted_at: row.get(12)?,
        })
      },
    )
    .map_err(|e| format!("read appointment: {e}"))
}

#[tauri::command]
pub fn soft_delete_appointment(
  appointment_id: String,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE appointments SET deleted_at = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
      params![now, now, appointment_id],
    )
    .map_err(|e| format!("soft-delete appointment: {e}"))?;
  if changed == 0 {
    return Err("appointment not found".to_string());
  }
  append_audit_log(
    &conn,
    "appointment",
    "deleted",
    &appointment_id,
    "Archived appointment",
  )?;
  Ok(())
}

#[tauri::command]
pub fn restore_appointment(
  appointment_id: String,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE appointments SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NOT NULL",
      params![now, appointment_id],
    )
    .map_err(|e| format!("restore appointment: {e}"))?;
  if changed == 0 {
    return Err("appointment not found for restore".to_string());
  }
  append_audit_log(
    &conn,
    "appointment",
    "restored",
    &appointment_id,
    "Restored archived appointment",
  )?;
  Ok(())
}
