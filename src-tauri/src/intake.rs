//! Clinician-entered intake forms (local SQLite only).

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::{append_audit_log, now_unix, open_conn, DbState};

fn default_symptoms_json() -> String {
  "{}".to_string()
}

#[derive(Debug, Serialize)]
pub struct IntakeForm {
  pub id: String,
  pub client_id: String,
  pub presenting_concerns: String,
  pub client_stated_goals: String,
  pub reason_for_seeking_services: String,
  pub symptoms_checked_json: String,
  pub symptom_notes: String,
  pub onset_duration: String,
  pub frequency_intensity: String,
  pub functional_impact: String,
  pub work_school_impact: String,
  pub relationship_impact: String,
  pub daily_living_impact: String,
  pub strengths_protective_factors: String,
  pub coping_skills: String,
  pub barriers: String,
  pub trauma_history_summary: String,
  pub risk_concerns: String,
  pub current_medications: String,
  pub prior_treatment: String,
  pub diagnosis_or_clinical_focus: String,
  pub cultural_identity_considerations: String,
  pub sleep: String,
  pub appetite: String,
  pub substance_use: String,
  pub medical_concerns: String,
  pub clinician_summary: String,
  pub created_at: i64,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
pub struct IntakeFormListRow {
  pub id: String,
  pub client_id: String,
  pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
pub struct SaveIntakeFormPayload {
  pub client_id: String,
  #[serde(default)]
  pub presenting_concerns: String,
  #[serde(default)]
  pub client_stated_goals: String,
  #[serde(default)]
  pub reason_for_seeking_services: String,
  #[serde(default = "default_symptoms_json")]
  pub symptoms_checked_json: String,
  #[serde(default)]
  pub symptom_notes: String,
  #[serde(default)]
  pub onset_duration: String,
  #[serde(default)]
  pub frequency_intensity: String,
  #[serde(default)]
  pub functional_impact: String,
  #[serde(default)]
  pub work_school_impact: String,
  #[serde(default)]
  pub relationship_impact: String,
  #[serde(default)]
  pub daily_living_impact: String,
  #[serde(default)]
  pub strengths_protective_factors: String,
  #[serde(default)]
  pub coping_skills: String,
  #[serde(default)]
  pub barriers: String,
  #[serde(default)]
  pub trauma_history_summary: String,
  #[serde(default)]
  pub risk_concerns: String,
  #[serde(default)]
  pub current_medications: String,
  #[serde(default)]
  pub prior_treatment: String,
  #[serde(default)]
  pub diagnosis_or_clinical_focus: String,
  #[serde(default)]
  pub cultural_identity_considerations: String,
  #[serde(default)]
  pub sleep: String,
  #[serde(default)]
  pub appetite: String,
  #[serde(default)]
  pub substance_use: String,
  #[serde(default)]
  pub medical_concerns: String,
  #[serde(default)]
  pub clinician_summary: String,
}

fn map_intake_row(row: &rusqlite::Row) -> rusqlite::Result<IntakeForm> {
  Ok(IntakeForm {
    id: row.get(0)?,
    client_id: row.get(1)?,
    presenting_concerns: row.get(2)?,
    client_stated_goals: row.get(3)?,
    reason_for_seeking_services: row.get(4)?,
    symptoms_checked_json: row.get(5)?,
    symptom_notes: row.get(6)?,
    onset_duration: row.get(7)?,
    frequency_intensity: row.get(8)?,
    functional_impact: row.get(9)?,
    work_school_impact: row.get(10)?,
    relationship_impact: row.get(11)?,
    daily_living_impact: row.get(12)?,
    strengths_protective_factors: row.get(13)?,
    coping_skills: row.get(14)?,
    barriers: row.get(15)?,
    trauma_history_summary: row.get(16)?,
    risk_concerns: row.get(17)?,
    current_medications: row.get(18)?,
    prior_treatment: row.get(19)?,
    diagnosis_or_clinical_focus: row.get(20)?,
    cultural_identity_considerations: row.get(21)?,
    sleep: row.get(22)?,
    appetite: row.get(23)?,
    substance_use: row.get(24)?,
    medical_concerns: row.get(25)?,
    clinician_summary: row.get(26)?,
    created_at: row.get(27)?,
    updated_at: row.get(28)?,
  })
}

const INTAKE_SELECT: &str = "SELECT id, client_id, presenting_concerns, client_stated_goals, reason_for_seeking_services, symptoms_checked_json, symptom_notes, onset_duration, frequency_intensity, functional_impact, work_school_impact, relationship_impact, daily_living_impact, strengths_protective_factors, coping_skills, barriers, trauma_history_summary, risk_concerns, current_medications, prior_treatment, diagnosis_or_clinical_focus, cultural_identity_considerations, sleep, appetite, substance_use, medical_concerns, clinician_summary, created_at, updated_at FROM intake_forms";

#[tauri::command]
pub fn get_latest_intake_form(
  client_id: String,
  state: State<'_, DbState>,
) -> Result<Option<IntakeForm>, String> {
  let conn = open_conn(&state.db_path)?;
  let row = conn
    .query_row(
      &format!(
        "{INTAKE_SELECT} WHERE client_id = ?1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1"
      ),
      params![client_id],
      map_intake_row,
    )
    .optional()
    .map_err(|e| format!("failed to load intake: {e}"))?;
  Ok(row)
}

#[tauri::command]
pub fn list_deleted_intake_forms(
  client_id: String,
  state: State<'_, DbState>,
) -> Result<Vec<IntakeFormListRow>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, client_id, updated_at FROM intake_forms
       WHERE client_id = ?1 AND deleted_at IS NOT NULL
       ORDER BY updated_at DESC",
    )
    .map_err(|e| format!("prep deleted intakes: {e}"))?;
  let mapped = stmt
    .query_map(params![client_id], |row| {
      Ok(IntakeFormListRow {
        id: row.get(0)?,
        client_id: row.get(1)?,
        updated_at: row.get(2)?,
      })
    })
    .map_err(|e| format!("query deleted intakes: {e}"))?;
  mapped
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect deleted intakes: {e}"))
}

#[tauri::command]
pub fn save_intake_form(
  payload: SaveIntakeFormPayload,
  state: State<'_, DbState>,
) -> Result<IntakeForm, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let sx = payload.symptoms_checked_json.trim();
  let symptoms_json = if sx.is_empty() {
    "{}".to_string()
  } else {
    serde_json::from_str::<serde_json::Value>(sx)
      .map_err(|_| "symptoms_checked_json must be valid JSON".to_string())?
      .to_string()
  };

  let existing_id: Option<String> = conn
    .query_row(
      "SELECT id FROM intake_forms WHERE client_id = ?1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1",
      params![payload.client_id],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read existing intake: {e}"))?;

  let (id, action) = if let Some(id) = existing_id {
    conn
      .execute(
        "UPDATE intake_forms SET
          presenting_concerns = ?1, client_stated_goals = ?2, reason_for_seeking_services = ?3,
          symptoms_checked_json = ?4, symptom_notes = ?5, onset_duration = ?6, frequency_intensity = ?7,
          functional_impact = ?8, work_school_impact = ?9, relationship_impact = ?10, daily_living_impact = ?11,
          strengths_protective_factors = ?12, coping_skills = ?13, barriers = ?14, trauma_history_summary = ?15,
          risk_concerns = ?16, current_medications = ?17, prior_treatment = ?18, diagnosis_or_clinical_focus = ?19,
          cultural_identity_considerations = ?20, sleep = ?21, appetite = ?22, substance_use = ?23,
          medical_concerns = ?24, clinician_summary = ?25, updated_at = ?26
        WHERE id = ?27",
        params![
          payload.presenting_concerns,
          payload.client_stated_goals,
          payload.reason_for_seeking_services,
          symptoms_json,
          payload.symptom_notes,
          payload.onset_duration,
          payload.frequency_intensity,
          payload.functional_impact,
          payload.work_school_impact,
          payload.relationship_impact,
          payload.daily_living_impact,
          payload.strengths_protective_factors,
          payload.coping_skills,
          payload.barriers,
          payload.trauma_history_summary,
          payload.risk_concerns,
          payload.current_medications,
          payload.prior_treatment,
          payload.diagnosis_or_clinical_focus,
          payload.cultural_identity_considerations,
          payload.sleep,
          payload.appetite,
          payload.substance_use,
          payload.medical_concerns,
          payload.clinician_summary,
          now,
          id,
        ],
      )
      .map_err(|e| format!("failed to update intake: {e}"))?;
    (id, "updated")
  } else {
    let id = Uuid::new_v4().to_string();
    conn
      .execute(
        "INSERT INTO intake_forms (
          id, client_id, presenting_concerns, client_stated_goals, reason_for_seeking_services,
          symptoms_checked_json, symptom_notes, onset_duration, frequency_intensity, functional_impact,
          work_school_impact, relationship_impact, daily_living_impact, strengths_protective_factors,
          coping_skills, barriers, trauma_history_summary, risk_concerns, current_medications,
          prior_treatment, diagnosis_or_clinical_focus, cultural_identity_considerations, sleep, appetite,
          substance_use, medical_concerns, clinician_summary, created_at, updated_at, deleted_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, NULL)",
        params![
          id,
          payload.client_id,
          payload.presenting_concerns,
          payload.client_stated_goals,
          payload.reason_for_seeking_services,
          symptoms_json,
          payload.symptom_notes,
          payload.onset_duration,
          payload.frequency_intensity,
          payload.functional_impact,
          payload.work_school_impact,
          payload.relationship_impact,
          payload.daily_living_impact,
          payload.strengths_protective_factors,
          payload.coping_skills,
          payload.barriers,
          payload.trauma_history_summary,
          payload.risk_concerns,
          payload.current_medications,
          payload.prior_treatment,
          payload.diagnosis_or_clinical_focus,
          payload.cultural_identity_considerations,
          payload.sleep,
          payload.appetite,
          payload.substance_use,
          payload.medical_concerns,
          payload.clinician_summary,
          now,
          now,
        ],
      )
      .map_err(|e| format!("failed to insert intake: {e}"))?;
    (id, "created")
  };

  append_audit_log(
    &conn,
    "intake_form",
    action,
    &id,
    "Saved clinician intake form",
  )?;

  conn
    .query_row(
      &format!("{INTAKE_SELECT} WHERE id = ?1"),
      params![id],
      map_intake_row,
    )
    .map_err(|e| format!("failed to read intake after save: {e}"))
}

#[tauri::command]
pub fn soft_delete_intake_form(intake_id: String, state: State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let n = conn
    .execute(
      "UPDATE intake_forms SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
      params![now, intake_id],
    )
    .map_err(|e| format!("soft delete intake: {e}"))?;
  if n == 0 {
    return Err("intake not found".to_owned());
  }
  append_audit_log(
    &conn,
    "intake_form",
    "deleted",
    &intake_id,
    "Soft-deleted intake form",
  )?;
  Ok(())
}

#[tauri::command]
pub fn restore_intake_form(intake_id: String, state: State<'_, DbState>) -> Result<IntakeForm, String> {
  let conn = open_conn(&state.db_path)?;
  let client_id: String = conn
    .query_row(
      "SELECT client_id FROM intake_forms WHERE id = ?1",
      params![intake_id],
      |row| row.get(0),
    )
    .map_err(|_| "intake not found".to_owned())?;
  let other_active: Option<String> = conn
    .query_row(
      "SELECT id FROM intake_forms WHERE client_id = ?1 AND deleted_at IS NULL AND id != ?2 LIMIT 1",
      params![client_id, intake_id],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("check active intake: {e}"))?;
  if other_active.is_some() {
    return Err(
      "Cannot restore: this client already has an active intake. Archive the current one first."
        .to_owned(),
    );
  }
  let now = now_unix();
  let n = conn
    .execute(
      "UPDATE intake_forms SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NOT NULL",
      params![now, intake_id],
    )
    .map_err(|e| format!("restore intake: {e}"))?;
  if n == 0 {
    return Err("intake not found or not deleted".to_owned());
  }
  append_audit_log(
    &conn,
    "intake_form",
    "restored",
    &intake_id,
    "Restored intake form",
  )?;
  conn
    .query_row(
      &format!("{INTAKE_SELECT} WHERE id = ?1"),
      params![intake_id],
      map_intake_row,
    )
    .map_err(|e| format!("read intake after restore: {e}"))
}
