//! Treatment plan CRUD, nesting, reorder, export, and audit (local SQLite only).

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::{append_audit_log, now_unix, open_conn, DbState};

fn norm_entity_status(s: &str) -> String {
  match s.trim().to_lowercase().as_str() {
    "completed" => "completed".to_string(),
    "discontinued" => "discontinued".to_string(),
    _ => "active".to_string(),
  }
}

fn norm_plan_status(s: &str) -> String {
  match s.trim().to_lowercase().as_str() {
    "completed" => "completed".to_string(),
    "discontinued" => "discontinued".to_string(),
    "draft" => "draft".to_string(),
    _ => "active".to_string(),
  }
}

fn norm_progress_status(s: &str) -> String {
  match s.trim() {
    "not_started" => "not_started".to_string(),
    "in_progress" => "in_progress".to_string(),
    "improving" => "improving".to_string(),
    "maintained" => "maintained".to_string(),
    "completed" => "completed".to_string(),
    "discontinued" => "discontinued".to_string(),
    _ => "not_started".to_string(),
  }
}

#[derive(Debug, Serialize)]
pub struct TreatmentPlanSummary {
  pub id: String,
  pub client_id: String,
  pub title: String,
  pub description: String,
  pub status: String,
  pub target_date: Option<i64>,
  pub next_review_date: Option<i64>,
  pub last_reviewed_at: Option<i64>,
  pub created_at: i64,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
pub struct TreatmentPlanInterventionDto {
  pub id: String,
  pub goal_id: String,
  pub objective_id: Option<String>,
  pub title: String,
  pub status: String,
  pub target_date: Option<i64>,
  pub sort_order: i64,
}

#[derive(Debug, Serialize)]
pub struct TreatmentPlanObjectiveDto {
  pub id: String,
  pub goal_id: String,
  pub title: String,
  pub status: String,
  pub target_date: Option<i64>,
  pub sort_order: i64,
  pub progress_status: String,
  pub progress_notes: String,
  pub last_reviewed_at: Option<i64>,
  pub interventions: Vec<TreatmentPlanInterventionDto>,
}

#[derive(Debug, Serialize)]
pub struct TreatmentPlanGoalDto {
  pub id: String,
  pub treatment_plan_id: String,
  pub title: String,
  pub status: String,
  pub target_date: Option<i64>,
  pub sort_order: i64,
  pub progress_status: String,
  pub progress_notes: String,
  pub last_reviewed_at: Option<i64>,
  pub objectives: Vec<TreatmentPlanObjectiveDto>,
  pub interventions: Vec<TreatmentPlanInterventionDto>,
}

#[derive(Debug, Serialize)]
pub struct TreatmentPlanFull {
  pub plan: TreatmentPlanSummary,
  pub goals: Vec<TreatmentPlanGoalDto>,
}

#[derive(Debug, Serialize)]
pub struct ActivePlanLinkGoal {
  pub id: String,
  pub plan_id: String,
  pub plan_title: String,
  pub title: String,
}

#[derive(Debug, Serialize)]
pub struct ActivePlanLinkObjective {
  pub id: String,
  pub goal_id: String,
  pub plan_id: String,
  pub plan_title: String,
  pub goal_title: String,
  pub title: String,
}

#[derive(Debug, Serialize)]
pub struct ActivePlanLinkTargets {
  pub goals: Vec<ActivePlanLinkGoal>,
  pub objectives: Vec<ActivePlanLinkObjective>,
}

#[derive(Debug, Deserialize)]
pub struct CreateTreatmentPlanPayload {
  pub client_id: String,
  pub title: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateTreatmentPlanPayload {
  pub id: String,
  pub title: String,
  pub description: String,
  pub status: String,
  pub target_date: Option<i64>,
  #[serde(default)]
  pub next_review_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateGoalPayload {
  pub treatment_plan_id: String,
  pub title: String,
  #[serde(default)]
  pub from_starter_bank: bool,
  #[serde(default)]
  pub starter_bank_detail: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateGoalPayload {
  pub id: String,
  pub title: String,
  pub status: String,
  pub target_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateObjectivePayload {
  pub goal_id: String,
  pub title: String,
  #[serde(default)]
  pub from_starter_bank: bool,
  #[serde(default)]
  pub starter_bank_detail: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateObjectivePayload {
  pub id: String,
  pub title: String,
  pub status: String,
  pub target_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateInterventionPayload {
  pub goal_id: String,
  pub objective_id: Option<String>,
  pub title: String,
  #[serde(default)]
  pub from_starter_bank: bool,
  #[serde(default)]
  pub starter_bank_detail: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateInterventionPayload {
  pub id: String,
  pub title: String,
  pub status: String,
  pub target_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateGoalProgressPayload {
  pub id: String,
  pub progress_status: String,
  pub progress_notes: String,
  #[serde(default)]
  pub mark_reviewed_today: bool,
  #[serde(default)]
  pub last_reviewed_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateObjectiveProgressPayload {
  pub id: String,
  pub progress_status: String,
  pub progress_notes: String,
  #[serde(default)]
  pub mark_reviewed_today: bool,
  #[serde(default)]
  pub last_reviewed_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct RecordTreatmentPlanReviewPayload {
  pub plan_id: String,
  #[serde(default)]
  pub next_review_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateLinkedProgressItem {
  pub id: String,
  pub progress_status: String,
  pub progress_notes: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProgressFromNotePayload {
  pub note_id: String,
  #[serde(default)]
  pub goals: Vec<UpdateLinkedProgressItem>,
  #[serde(default)]
  pub objectives: Vec<UpdateLinkedProgressItem>,
}

fn next_sort_order_goal(conn: &Connection, plan_id: &str) -> Result<i64, String> {
  let v: Option<i64> = conn
    .query_row(
      "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM treatment_plan_goals WHERE treatment_plan_id = ?1 AND deleted_at IS NULL",
      params![plan_id],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read goal sort: {e}"))?;
  Ok(v.unwrap_or(0))
}

fn next_sort_order_objective(conn: &Connection, goal_id: &str) -> Result<i64, String> {
  let v: Option<i64> = conn
    .query_row(
      "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM treatment_plan_objectives WHERE goal_id = ?1 AND deleted_at IS NULL",
      params![goal_id],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read objective sort: {e}"))?;
  Ok(v.unwrap_or(0))
}

fn next_sort_order_intervention(
  conn: &Connection,
  goal_id: &str,
  objective_id: Option<&str>,
) -> Result<i64, String> {
  let v: Option<i64> = match objective_id {
    Some(oid) => conn
      .query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM treatment_plan_interventions WHERE goal_id = ?1 AND objective_id = ?2 AND deleted_at IS NULL",
        params![goal_id, oid],
        |row| row.get(0),
      )
      .optional()
      .map_err(|e| format!("failed to read intervention sort: {e}"))?,
    None => conn
      .query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM treatment_plan_interventions WHERE goal_id = ?1 AND objective_id IS NULL AND deleted_at IS NULL",
        params![goal_id],
        |row| row.get(0),
      )
      .optional()
      .map_err(|e| format!("failed to read intervention sort: {e}"))?,
  };
  Ok(v.unwrap_or(0))
}

fn load_interventions_for(
  conn: &Connection,
  goal_id: &str,
  objective_id: Option<&str>,
) -> Result<Vec<TreatmentPlanInterventionDto>, String> {
  let map_row = |row: &rusqlite::Row| {
    Ok(TreatmentPlanInterventionDto {
      id: row.get(0)?,
      goal_id: row.get(1)?,
      objective_id: row.get(2)?,
      title: row.get(3)?,
      status: row.get(4)?,
      target_date: row.get(5)?,
      sort_order: row.get(6)?,
    })
  };
  if let Some(oid) = objective_id {
    let mut stmt = conn
      .prepare(
        "SELECT id, goal_id, objective_id, title, status, target_date, sort_order
         FROM treatment_plan_interventions
         WHERE goal_id = ?1 AND objective_id = ?2 AND deleted_at IS NULL
         ORDER BY sort_order ASC, created_at ASC",
      )
      .map_err(|e| format!("prep interventions: {e}"))?;
    let rows = stmt
      .query_map(params![goal_id, oid], map_row)
      .map_err(|e| format!("query interventions: {e}"))?;
    rows
      .collect::<Result<Vec<_>, _>>()
      .map_err(|e| format!("read interventions: {e}"))
  } else {
    let mut stmt = conn
      .prepare(
        "SELECT id, goal_id, objective_id, title, status, target_date, sort_order
         FROM treatment_plan_interventions
         WHERE goal_id = ?1 AND objective_id IS NULL AND deleted_at IS NULL
         ORDER BY sort_order ASC, created_at ASC",
      )
      .map_err(|e| format!("prep interventions: {e}"))?;
    let rows = stmt
      .query_map(params![goal_id], map_row)
      .map_err(|e| format!("query interventions: {e}"))?;
    rows
      .collect::<Result<Vec<_>, _>>()
      .map_err(|e| format!("read interventions: {e}"))
  }
}

fn load_objectives(conn: &Connection, goal_id: &str) -> Result<Vec<TreatmentPlanObjectiveDto>, String> {
  let mut stmt = conn
    .prepare(
      "SELECT id, goal_id, title, status, target_date, sort_order, progress_status, progress_notes, last_reviewed_at
       FROM treatment_plan_objectives
       WHERE goal_id = ?1 AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC",
    )
    .map_err(|e| format!("prep objectives: {e}"))?;
  let mapped = stmt
    .query_map(params![goal_id], |row| {
      let id: String = row.get(0)?;
      let gid: String = row.get(1)?;
      let title: String = row.get(2)?;
      let status: String = row.get(3)?;
      let target_date: Option<i64> = row.get(4)?;
      let sort_order: i64 = row.get(5)?;
      let progress_status: String = row.get(6)?;
      let progress_notes: String = row.get(7)?;
      let last_reviewed_at: Option<i64> = row.get(8)?;
      Ok((
        id,
        gid,
        title,
        status,
        target_date,
        sort_order,
        progress_status,
        progress_notes,
        last_reviewed_at,
      ))
    })
    .map_err(|e| format!("query objectives: {e}"))?;

  let mut out = Vec::new();
  for row in mapped {
    let (
      id,
      gid,
      title,
      status,
      target_date,
      sort_order,
      progress_status,
      progress_notes,
      last_reviewed_at,
    ) = row.map_err(|e| format!("read objective row: {e}"))?;
    let interventions = load_interventions_for(conn, &gid, Some(&id))?;
    out.push(TreatmentPlanObjectiveDto {
      id,
      goal_id: gid,
      title,
      status,
      target_date,
      sort_order,
      progress_status,
      progress_notes,
      last_reviewed_at,
      interventions,
    });
  }
  Ok(out)
}

fn build_plan_full(conn: &Connection, plan_id: &str) -> Result<TreatmentPlanFull, String> {
  let plan = conn
    .query_row(
      "SELECT id, client_id, title, description, status, target_date, next_review_date, last_reviewed_at, created_at, updated_at
       FROM treatment_plans WHERE id = ?1 AND deleted_at IS NULL",
      params![plan_id],
      |row| {
        Ok(TreatmentPlanSummary {
          id: row.get(0)?,
          client_id: row.get(1)?,
          title: row.get(2)?,
          description: row.get(3)?,
          status: row.get(4)?,
          target_date: row.get(5)?,
          next_review_date: row.get(6)?,
          last_reviewed_at: row.get(7)?,
          created_at: row.get(8)?,
          updated_at: row.get(9)?,
        })
      },
    )
    .map_err(|_| "treatment plan not found or deleted".to_string())?;

  let mut gstmt = conn
    .prepare(
      "SELECT id, treatment_plan_id, title, status, target_date, sort_order, progress_status, progress_notes, last_reviewed_at
       FROM treatment_plan_goals
       WHERE treatment_plan_id = ?1 AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC",
    )
    .map_err(|e| format!("prep goals: {e}"))?;
  let goal_rows = gstmt
    .query_map(params![plan_id], |row| {
      Ok((
        row.get::<_, String>(0)?,
        row.get::<_, String>(1)?,
        row.get::<_, String>(2)?,
        row.get::<_, String>(3)?,
        row.get::<_, Option<i64>>(4)?,
        row.get::<_, i64>(5)?,
        row.get::<_, String>(6)?,
        row.get::<_, String>(7)?,
        row.get::<_, Option<i64>>(8)?,
      ))
    })
    .map_err(|e| format!("query goals: {e}"))?;

  let mut goals = Vec::new();
  for gr in goal_rows {
    let (
      gid,
      tpid,
      title,
      status,
      target_date,
      sort_order,
      progress_status,
      progress_notes,
      last_reviewed_at,
    ) = gr.map_err(|e| format!("goal row: {e}"))?;
    let objectives = load_objectives(conn, &gid)?;
    let interventions = load_interventions_for(conn, &gid, None)?;
    goals.push(TreatmentPlanGoalDto {
      id: gid,
      treatment_plan_id: tpid,
      title,
      status,
      target_date,
      sort_order,
      progress_status,
      progress_notes,
      last_reviewed_at,
      objectives,
      interventions,
    });
  }

  Ok(TreatmentPlanFull { plan, goals })
}

#[tauri::command]
pub fn list_treatment_plans(
  client_id: String,
  state: State<'_, DbState>,
) -> Result<Vec<TreatmentPlanSummary>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, client_id, title, description, status, target_date, next_review_date, last_reviewed_at, created_at, updated_at
       FROM treatment_plans
       WHERE client_id = ?1 AND deleted_at IS NULL
       ORDER BY updated_at DESC",
    )
    .map_err(|e| format!("prep list plans: {e}"))?;
  let rows = stmt
    .query_map(params![client_id], |row| {
      Ok(TreatmentPlanSummary {
        id: row.get(0)?,
        client_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        status: row.get(4)?,
        target_date: row.get(5)?,
        next_review_date: row.get(6)?,
        last_reviewed_at: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
      })
    })
    .map_err(|e| format!("query plans: {e}"))?;
  rows
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect plans: {e}"))
}

#[tauri::command]
pub fn list_deleted_treatment_plans(
  client_id: String,
  state: State<'_, DbState>,
) -> Result<Vec<TreatmentPlanSummary>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, client_id, title, description, status, target_date, next_review_date, last_reviewed_at, created_at, updated_at
       FROM treatment_plans
       WHERE client_id = ?1 AND deleted_at IS NOT NULL
       ORDER BY updated_at DESC",
    )
    .map_err(|e| format!("prep list deleted plans: {e}"))?;
  let rows = stmt
    .query_map(params![client_id], |row| {
      Ok(TreatmentPlanSummary {
        id: row.get(0)?,
        client_id: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        status: row.get(4)?,
        target_date: row.get(5)?,
        next_review_date: row.get(6)?,
        last_reviewed_at: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
      })
    })
    .map_err(|e| format!("query deleted plans: {e}"))?;
  rows
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect deleted plans: {e}"))
}

#[tauri::command]
pub fn get_treatment_plan_full(
  plan_id: String,
  state: State<'_, DbState>,
) -> Result<TreatmentPlanFull, String> {
  let conn = open_conn(&state.db_path)?;
  build_plan_full(&conn, &plan_id)
}

#[tauri::command]
pub fn create_treatment_plan(
  payload: CreateTreatmentPlanPayload,
  state: State<'_, DbState>,
) -> Result<TreatmentPlanSummary, String> {
  let conn = open_conn(&state.db_path)?;
  let id = Uuid::new_v4().to_string();
  let now = now_unix();
  let title = payload
    .title
    .as_ref()
    .map(|s| s.trim())
    .filter(|s| !s.is_empty())
    .unwrap_or("Treatment plan")
    .to_string();
  conn
    .execute(
      "INSERT INTO treatment_plans (id, client_id, title, goals_json, status, description, target_date, next_review_date, last_reviewed_at, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, '[]', 'active', '', NULL, NULL, NULL, ?4, ?5, NULL)",
      params![id, payload.client_id, title, now, now],
    )
    .map_err(|e| format!("insert plan: {e}"))?;
  append_audit_log(
    &conn,
    "treatment_plan",
    "created",
    &id,
    "Created treatment plan",
  )?;
  Ok(TreatmentPlanSummary {
    id,
    client_id: payload.client_id,
    title,
    description: String::new(),
    status: "active".to_string(),
    target_date: None,
    next_review_date: None,
    last_reviewed_at: None,
    created_at: now,
    updated_at: now,
  })
}

#[tauri::command]
pub fn update_treatment_plan(
  payload: UpdateTreatmentPlanPayload,
  state: State<'_, DbState>,
) -> Result<TreatmentPlanSummary, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let status = norm_plan_status(&payload.status);
  conn
    .execute(
      "UPDATE treatment_plans SET title = ?1, description = ?2, status = ?3, target_date = ?4, next_review_date = ?5, updated_at = ?6
       WHERE id = ?7 AND deleted_at IS NULL",
      params![
        payload.title,
        payload.description,
        status,
        payload.target_date,
        payload.next_review_date,
        now,
        payload.id
      ],
    )
    .map_err(|e| format!("update plan: {e}"))?;
  append_audit_log(
    &conn,
    "treatment_plan",
    "updated",
    &payload.id,
    "Updated treatment plan header",
  )?;
  conn
    .query_row(
      "SELECT id, client_id, title, description, status, target_date, next_review_date, last_reviewed_at, created_at, updated_at
       FROM treatment_plans WHERE id = ?1",
      params![payload.id],
      |row| {
        Ok(TreatmentPlanSummary {
          id: row.get(0)?,
          client_id: row.get(1)?,
          title: row.get(2)?,
          description: row.get(3)?,
          status: row.get(4)?,
          target_date: row.get(5)?,
          next_review_date: row.get(6)?,
          last_reviewed_at: row.get(7)?,
          created_at: row.get(8)?,
          updated_at: row.get(9)?,
        })
      },
    )
    .map_err(|e| format!("read plan: {e}"))
}

fn soft_delete_plan_tree(conn: &Connection, plan_id: &str, now: i64) -> Result<(), String> {
  conn
    .execute(
      "UPDATE treatment_plans SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
      params![now, plan_id],
    )
    .map_err(|e| format!("soft delete plan: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plan_goals SET deleted_at = ?1, updated_at = ?1
       WHERE treatment_plan_id = ?2 AND deleted_at IS NULL",
      params![now, plan_id],
    )
    .map_err(|e| format!("soft delete goals: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plan_objectives SET deleted_at = ?1, updated_at = ?1
       WHERE goal_id IN (SELECT id FROM treatment_plan_goals WHERE treatment_plan_id = ?2) AND deleted_at IS NULL",
      params![now, plan_id],
    )
    .map_err(|e| format!("soft delete objectives: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plan_interventions SET deleted_at = ?1, updated_at = ?1
       WHERE goal_id IN (SELECT id FROM treatment_plan_goals WHERE treatment_plan_id = ?2) AND deleted_at IS NULL",
      params![now, plan_id],
    )
    .map_err(|e| format!("soft delete interventions: {e}"))?;
  Ok(())
}

#[tauri::command]
pub fn soft_delete_treatment_plan(plan_id: String, state: State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  soft_delete_plan_tree(&conn, &plan_id, now)?;
  append_audit_log(
    &conn,
    "treatment_plan",
    "deleted",
    &plan_id,
    "Soft-deleted treatment plan and nested items",
  )?;
  Ok(())
}

#[tauri::command]
pub fn restore_treatment_plan(plan_id: String, state: State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  conn
    .execute(
      "UPDATE treatment_plans SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2",
      params![now, plan_id],
    )
    .map_err(|e| format!("restore plan: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plan_goals SET deleted_at = NULL, updated_at = ?1 WHERE treatment_plan_id = ?2",
      params![now, plan_id],
    )
    .ok();
  conn
    .execute(
      "UPDATE treatment_plan_objectives SET deleted_at = NULL, updated_at = ?1
       WHERE goal_id IN (SELECT id FROM treatment_plan_goals WHERE treatment_plan_id = ?2)",
      params![now, plan_id],
    )
    .ok();
  conn
    .execute(
      "UPDATE treatment_plan_interventions SET deleted_at = NULL, updated_at = ?1
       WHERE goal_id IN (SELECT id FROM treatment_plan_goals WHERE treatment_plan_id = ?2)",
      params![now, plan_id],
    )
    .ok();
  append_audit_log(
    &conn,
    "treatment_plan",
    "restored",
    &plan_id,
    "Restored treatment plan and nested items",
  )?;
  Ok(())
}

#[tauri::command]
pub fn create_treatment_plan_goal(
  payload: CreateGoalPayload,
  state: State<'_, DbState>,
) -> Result<TreatmentPlanGoalDto, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let sort_order = next_sort_order_goal(&conn, &payload.treatment_plan_id)?;
  conn
    .execute(
      "INSERT INTO treatment_plan_goals (id, treatment_plan_id, title, status, target_date, sort_order, progress_status, progress_notes, last_reviewed_at, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, 'active', NULL, ?4, 'not_started', '', NULL, ?5, ?6, NULL)",
      params![
        id,
        payload.treatment_plan_id,
        payload.title,
        sort_order,
        now,
        now
      ],
    )
    .map_err(|e| format!("insert goal: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plans SET updated_at = ?1 WHERE id = ?2",
      params![now, payload.treatment_plan_id],
    )
    .ok();
  let (action, details): (&str, String) = if payload.from_starter_bank {
    (
      "created_from_bank",
      payload
        .starter_bank_detail
        .clone()
        .unwrap_or_else(|| "Inserted goal from local starter bank".to_string()),
    )
  } else {
    ("created", "Created goal".to_string())
  };
  append_audit_log(&conn, "treatment_plan_goal", action, &id, &details)?;
  Ok(TreatmentPlanGoalDto {
    id,
    treatment_plan_id: payload.treatment_plan_id,
    title: payload.title,
    status: "active".to_string(),
    target_date: None,
    sort_order,
    progress_status: "not_started".to_string(),
    progress_notes: String::new(),
    last_reviewed_at: None,
    objectives: vec![],
    interventions: vec![],
  })
}

#[tauri::command]
pub fn update_treatment_plan_goal(
  payload: UpdateGoalPayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let status = norm_entity_status(&payload.status);
  conn
    .execute(
      "UPDATE treatment_plan_goals SET title = ?1, status = ?2, target_date = ?3, updated_at = ?4
       WHERE id = ?5 AND deleted_at IS NULL",
      params![
        payload.title,
        status,
        payload.target_date,
        now,
        payload.id
      ],
    )
    .map_err(|e| format!("update goal: {e}"))?;
  append_audit_log(
    &conn,
    "treatment_plan_goal",
    "updated",
    &payload.id,
    "Updated goal",
  )?;
  Ok(())
}

fn soft_delete_goal_cascade(conn: &Connection, goal_id: &str, now: i64) -> Result<(), String> {
  conn
    .execute(
      "UPDATE treatment_plan_goals SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
      params![now, goal_id],
    )
    .map_err(|e| format!("soft delete goal: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plan_objectives SET deleted_at = ?1, updated_at = ?1 WHERE goal_id = ?2 AND deleted_at IS NULL",
      params![now, goal_id],
    )
    .ok();
  conn
    .execute(
      "UPDATE treatment_plan_interventions SET deleted_at = ?1, updated_at = ?1 WHERE goal_id = ?2 AND deleted_at IS NULL",
      params![now, goal_id],
    )
    .ok();
  Ok(())
}

#[tauri::command]
pub fn soft_delete_treatment_plan_goal(goal_id: String, state: State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  soft_delete_goal_cascade(&conn, &goal_id, now)?;
  append_audit_log(
    &conn,
    "treatment_plan_goal",
    "deleted",
    &goal_id,
    "Soft-deleted goal and nested items",
  )?;
  Ok(())
}

#[tauri::command]
pub fn create_treatment_plan_objective(
  payload: CreateObjectivePayload,
  state: State<'_, DbState>,
) -> Result<TreatmentPlanObjectiveDto, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let sort_order = next_sort_order_objective(&conn, &payload.goal_id)?;
  conn
    .execute(
      "INSERT INTO treatment_plan_objectives (id, goal_id, title, status, target_date, sort_order, progress_status, progress_notes, last_reviewed_at, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, 'active', NULL, ?4, 'not_started', '', NULL, ?5, ?6, NULL)",
      params![id, payload.goal_id, payload.title, sort_order, now, now],
    )
    .map_err(|e| format!("insert objective: {e}"))?;
  let plan_id: String = conn
    .query_row(
      "SELECT treatment_plan_id FROM treatment_plan_goals WHERE id = ?1",
      params![payload.goal_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("resolve plan: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plans SET updated_at = ?1 WHERE id = ?2",
      params![now, plan_id],
    )
    .ok();
  let (obj_action, obj_details): (&str, String) = if payload.from_starter_bank {
    (
      "created_from_bank",
      payload
        .starter_bank_detail
        .clone()
        .unwrap_or_else(|| "Inserted objective from local starter bank".to_string()),
    )
  } else {
    ("created", "Created objective".to_string())
  };
  append_audit_log(
    &conn,
    "treatment_plan_objective",
    obj_action,
    &id,
    &obj_details,
  )?;
  Ok(TreatmentPlanObjectiveDto {
    id,
    goal_id: payload.goal_id,
    title: payload.title,
    status: "active".to_string(),
    target_date: None,
    sort_order,
    progress_status: "not_started".to_string(),
    progress_notes: String::new(),
    last_reviewed_at: None,
    interventions: vec![],
  })
}

#[tauri::command]
pub fn update_treatment_plan_objective(
  payload: UpdateObjectivePayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let status = norm_entity_status(&payload.status);
  conn
    .execute(
      "UPDATE treatment_plan_objectives SET title = ?1, status = ?2, target_date = ?3, updated_at = ?4
       WHERE id = ?5 AND deleted_at IS NULL",
      params![
        payload.title,
        status,
        payload.target_date,
        now,
        payload.id
      ],
    )
    .map_err(|e| format!("update objective: {e}"))?;
  append_audit_log(
    &conn,
    "treatment_plan_objective",
    "updated",
    &payload.id,
    "Updated objective",
  )?;
  Ok(())
}

fn soft_delete_objective_cascade(conn: &Connection, objective_id: &str, now: i64) -> Result<(), String> {
  conn
    .execute(
      "UPDATE treatment_plan_objectives SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
      params![now, objective_id],
    )
    .map_err(|e| format!("soft delete objective: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plan_interventions SET deleted_at = ?1, updated_at = ?1 WHERE objective_id = ?2 AND deleted_at IS NULL",
      params![now, objective_id],
    )
    .ok();
  Ok(())
}

#[tauri::command]
pub fn soft_delete_treatment_plan_objective(
  objective_id: String,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  soft_delete_objective_cascade(&conn, &objective_id, now)?;
  append_audit_log(
    &conn,
    "treatment_plan_objective",
    "deleted",
    &objective_id,
    "Soft-deleted objective and its interventions",
  )?;
  Ok(())
}

#[tauri::command]
pub fn create_treatment_plan_intervention(
  payload: CreateInterventionPayload,
  state: State<'_, DbState>,
) -> Result<TreatmentPlanInterventionDto, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let sort_order = next_sort_order_intervention(
    &conn,
    &payload.goal_id,
    payload.objective_id.as_deref(),
  )?;
  conn
    .execute(
      "INSERT INTO treatment_plan_interventions (id, goal_id, objective_id, title, status, target_date, sort_order, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, ?4, 'active', NULL, ?5, ?6, ?7, NULL)",
      params![
        id,
        payload.goal_id,
        payload.objective_id,
        payload.title,
        sort_order,
        now,
        now
      ],
    )
    .map_err(|e| format!("insert intervention: {e}"))?;
  let plan_id: String = conn
    .query_row(
      "SELECT treatment_plan_id FROM treatment_plan_goals WHERE id = ?1",
      params![payload.goal_id],
      |r| r.get(0),
    )
    .map_err(|e| format!("resolve plan: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plans SET updated_at = ?1 WHERE id = ?2",
      params![now, plan_id],
    )
    .ok();
  let (int_action, int_details): (&str, String) = if payload.from_starter_bank {
    (
      "created_from_bank",
      payload
        .starter_bank_detail
        .clone()
        .unwrap_or_else(|| "Inserted intervention from local starter bank".to_string()),
    )
  } else {
    ("created", "Created intervention".to_string())
  };
  append_audit_log(
    &conn,
    "treatment_plan_intervention",
    int_action,
    &id,
    &int_details,
  )?;
  Ok(TreatmentPlanInterventionDto {
    id,
    goal_id: payload.goal_id,
    objective_id: payload.objective_id,
    title: payload.title,
    status: "active".to_string(),
    target_date: None,
    sort_order,
  })
}

#[tauri::command]
pub fn update_treatment_plan_intervention(
  payload: UpdateInterventionPayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let status = norm_entity_status(&payload.status);
  conn
    .execute(
      "UPDATE treatment_plan_interventions SET title = ?1, status = ?2, target_date = ?3, updated_at = ?4
       WHERE id = ?5 AND deleted_at IS NULL",
      params![
        payload.title,
        status,
        payload.target_date,
        now,
        payload.id
      ],
    )
    .map_err(|e| format!("update intervention: {e}"))?;
  append_audit_log(
    &conn,
    "treatment_plan_intervention",
    "updated",
    &payload.id,
    "Updated intervention",
  )?;
  Ok(())
}

#[tauri::command]
pub fn soft_delete_treatment_plan_intervention(
  intervention_id: String,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  conn
    .execute(
      "UPDATE treatment_plan_interventions SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
      params![now, intervention_id],
    )
    .map_err(|e| format!("soft delete intervention: {e}"))?;
  append_audit_log(
    &conn,
    "treatment_plan_intervention",
    "deleted",
    &intervention_id,
    "Soft-deleted intervention",
  )?;
  Ok(())
}

fn swap_adjacent_sort(
  conn: &Connection,
  table: &str,
  parent_col: &str,
  parent_id: &str,
  row_id: &str,
  direction: &str,
  now: i64,
) -> Result<(), String> {
  let mut stmt = conn
    .prepare(&format!(
      "SELECT id, sort_order FROM {table} WHERE {parent_col} = ?1 AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC"
    ))
    .map_err(|e| format!("prep reorder: {e}"))?;
  let ids: Vec<(String, i64)> = stmt
    .query_map(params![parent_id], |row| Ok((row.get(0)?, row.get(1)?)))
    .map_err(|e| format!("query reorder: {e}"))?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect reorder: {e}"))?;
  let pos = ids
    .iter()
    .position(|(id, _)| id == row_id)
    .ok_or_else(|| "row not found for reorder".to_string())?;
  let other = if direction == "up" {
    if pos == 0 {
      return Ok(());
    }
    pos - 1
  } else if direction == "down" {
    if pos + 1 >= ids.len() {
      return Ok(());
    }
    pos + 1
  } else {
    return Err("direction must be up or down".to_owned());
  };
  let (id_a, o_a) = ids[pos].clone();
  let (id_b, o_b) = ids[other].clone();
  conn
    .execute(
      &format!("UPDATE {table} SET sort_order = ?1, updated_at = ?2 WHERE id = ?3"),
      params![o_b, now, id_a],
    )
    .map_err(|e| format!("swap a: {e}"))?;
  conn
    .execute(
      &format!("UPDATE {table} SET sort_order = ?1, updated_at = ?2 WHERE id = ?3"),
      params![o_a, now, id_b],
    )
    .map_err(|e| format!("swap b: {e}"))?;
  Ok(())
}

#[tauri::command]
pub fn reorder_treatment_plan_goal(
  goal_id: String,
  direction: String,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let plan_id: String = conn
    .query_row(
      "SELECT treatment_plan_id FROM treatment_plan_goals WHERE id = ?1 AND deleted_at IS NULL",
      params![goal_id.clone()],
      |r| r.get(0),
    )
    .map_err(|_| "goal not found".to_string())?;
  let dir = direction.to_lowercase();
  swap_adjacent_sort(
    &conn,
    "treatment_plan_goals",
    "treatment_plan_id",
    &plan_id,
    &goal_id,
    &dir,
    now_unix(),
  )?;
  append_audit_log(
    &conn,
    "treatment_plan_goal",
    "reordered",
    &goal_id,
    "Reordered goal",
  )?;
  Ok(())
}

#[tauri::command]
pub fn reorder_treatment_plan_objective(
  objective_id: String,
  direction: String,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let goal_id: String = conn
    .query_row(
      "SELECT goal_id FROM treatment_plan_objectives WHERE id = ?1 AND deleted_at IS NULL",
      params![objective_id.clone()],
      |r| r.get(0),
    )
    .map_err(|_| "objective not found".to_string())?;
  let dir = direction.to_lowercase();
  swap_adjacent_sort(
    &conn,
    "treatment_plan_objectives",
    "goal_id",
    &goal_id,
    &objective_id,
    &dir,
    now_unix(),
  )?;
  append_audit_log(
    &conn,
    "treatment_plan_objective",
    "reordered",
    &objective_id,
    "Reordered objective",
  )?;
  Ok(())
}

#[tauri::command]
pub fn reorder_treatment_plan_intervention(
  intervention_id: String,
  direction: String,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let (goal_id, objective_id): (String, Option<String>) = conn
    .query_row(
      "SELECT goal_id, objective_id FROM treatment_plan_interventions WHERE id = ?1 AND deleted_at IS NULL",
      params![intervention_id.clone()],
      |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .map_err(|_| "intervention not found".to_string())?;
  let dir = direction.to_lowercase();
  let now = now_unix();
  match &objective_id {
    Some(oid) => {
      let mut stmt = conn
        .prepare(
          "SELECT id, sort_order FROM treatment_plan_interventions
           WHERE goal_id = ?1 AND objective_id = ?2 AND deleted_at IS NULL
           ORDER BY sort_order ASC, created_at ASC",
        )
        .map_err(|e| format!("prep: {e}"))?;
      let ids: Vec<(String, i64)> = stmt
        .query_map(params![goal_id, oid], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|e| format!("q: {e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("c: {e}"))?;
      let pos = ids
        .iter()
        .position(|(id, _)| id == &intervention_id)
        .ok_or_else(|| "not in list".to_string())?;
      let other = if dir == "up" {
        if pos == 0 {
          return Ok(());
        }
        pos - 1
      } else if dir == "down" {
        if pos + 1 >= ids.len() {
          return Ok(());
        }
        pos + 1
      } else {
        return Err("direction must be up or down".to_owned());
      };
      let (id_a, o_a) = ids[pos].clone();
      let (id_b, o_b) = ids[other].clone();
      conn
        .execute(
          "UPDATE treatment_plan_interventions SET sort_order = ?1, updated_at = ?2 WHERE id = ?3",
          params![o_b, now, id_a],
        )
        .map_err(|e| format!("s: {e}"))?;
      conn
        .execute(
          "UPDATE treatment_plan_interventions SET sort_order = ?1, updated_at = ?2 WHERE id = ?3",
          params![o_a, now, id_b],
        )
        .map_err(|e| format!("s: {e}"))?;
    }
    None => {
      let mut stmt = conn
        .prepare(
          "SELECT id, sort_order FROM treatment_plan_interventions
           WHERE goal_id = ?1 AND objective_id IS NULL AND deleted_at IS NULL
           ORDER BY sort_order ASC, created_at ASC",
        )
        .map_err(|e| format!("prep: {e}"))?;
      let ids: Vec<(String, i64)> = stmt
        .query_map(params![goal_id], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|e| format!("q: {e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("c: {e}"))?;
      let pos = ids
        .iter()
        .position(|(id, _)| id == &intervention_id)
        .ok_or_else(|| "not in list".to_string())?;
      let other = if dir == "up" {
        if pos == 0 {
          return Ok(());
        }
        pos - 1
      } else if dir == "down" {
        if pos + 1 >= ids.len() {
          return Ok(());
        }
        pos + 1
      } else {
        return Err("direction must be up or down".to_owned());
      };
      let (id_a, o_a) = ids[pos].clone();
      let (id_b, o_b) = ids[other].clone();
      conn
        .execute(
          "UPDATE treatment_plan_interventions SET sort_order = ?1, updated_at = ?2 WHERE id = ?3",
          params![o_b, now, id_a],
        )
        .map_err(|e| format!("s: {e}"))?;
      conn
        .execute(
          "UPDATE treatment_plan_interventions SET sort_order = ?1, updated_at = ?2 WHERE id = ?3",
          params![o_a, now, id_b],
        )
        .map_err(|e| format!("s: {e}"))?;
    }
  }
  append_audit_log(
    &conn,
    "treatment_plan_intervention",
    "reordered",
    &intervention_id,
    "Reordered intervention",
  )?;
  Ok(())
}

#[tauri::command]
pub fn record_treatment_plan_review(
  payload: RecordTreatmentPlanReviewPayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  conn
    .execute(
      "UPDATE treatment_plans SET last_reviewed_at = ?1, next_review_date = ?2, updated_at = ?1
       WHERE id = ?3 AND deleted_at IS NULL",
      params![now, payload.next_review_date, payload.plan_id],
    )
    .map_err(|e| format!("record plan review: {e}"))?;
  append_audit_log(
    &conn,
    "treatment_plan",
    "plan_reviewed",
    &payload.plan_id,
    "Recorded treatment plan review session",
  )?;
  Ok(())
}

#[tauri::command]
pub fn update_treatment_plan_goal_progress(
  payload: UpdateGoalProgressPayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let ps = norm_progress_status(&payload.progress_status);
  let reviewed_at = if payload.mark_reviewed_today {
    Some(now)
  } else {
    payload.last_reviewed_at
  };
  let n = conn
    .execute(
      "UPDATE treatment_plan_goals SET progress_status = ?1, progress_notes = ?2, last_reviewed_at = ?3, updated_at = ?4
       WHERE id = ?5 AND deleted_at IS NULL",
      params![ps, payload.progress_notes, reviewed_at, now, payload.id],
    )
    .map_err(|e| format!("update goal progress: {e}"))?;
  if n == 0 {
    return Err("goal not found".to_owned());
  }
  let plan_id: String = conn
    .query_row(
      "SELECT treatment_plan_id FROM treatment_plan_goals WHERE id = ?1",
      params![payload.id],
      |r| r.get(0),
    )
    .map_err(|e| format!("resolve plan: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plans SET updated_at = ?1 WHERE id = ?2",
      params![now, plan_id],
    )
    .ok();
  append_audit_log(
    &conn,
    "treatment_plan_goal",
    "goal_progress_updated",
    &payload.id,
    "Updated goal progress tracking",
  )?;
  Ok(())
}

#[tauri::command]
pub fn update_treatment_plan_objective_progress(
  payload: UpdateObjectiveProgressPayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let ps = norm_progress_status(&payload.progress_status);
  let reviewed_at = if payload.mark_reviewed_today {
    Some(now)
  } else {
    payload.last_reviewed_at
  };
  let n = conn
    .execute(
      "UPDATE treatment_plan_objectives SET progress_status = ?1, progress_notes = ?2, last_reviewed_at = ?3, updated_at = ?4
       WHERE id = ?5 AND deleted_at IS NULL",
      params![ps, payload.progress_notes, reviewed_at, now, payload.id],
    )
    .map_err(|e| format!("update objective progress: {e}"))?;
  if n == 0 {
    return Err("objective not found".to_owned());
  }
  let plan_id: String = conn
    .query_row(
      "SELECT g.treatment_plan_id FROM treatment_plan_objectives o
       JOIN treatment_plan_goals g ON g.id = o.goal_id WHERE o.id = ?1",
      params![payload.id],
      |r| r.get(0),
    )
    .map_err(|e| format!("resolve plan: {e}"))?;
  conn
    .execute(
      "UPDATE treatment_plans SET updated_at = ?1 WHERE id = ?2",
      params![now, plan_id],
    )
    .ok();
  append_audit_log(
    &conn,
    "treatment_plan_objective",
    "objective_progress_updated",
    &payload.id,
    "Updated objective progress tracking",
  )?;
  Ok(())
}

#[tauri::command]
pub fn list_active_plan_link_targets(
  client_id: String,
  state: State<'_, DbState>,
) -> Result<ActivePlanLinkTargets, String> {
  let conn = open_conn(&state.db_path)?;
  let mut gstmt = conn
    .prepare(
      "SELECT g.id, p.id, p.title, g.title
       FROM treatment_plan_goals g
       JOIN treatment_plans p ON p.id = g.treatment_plan_id
       WHERE p.client_id = ?1 AND p.deleted_at IS NULL AND g.deleted_at IS NULL
       ORDER BY p.updated_at DESC, g.sort_order ASC, g.created_at ASC",
    )
    .map_err(|e| format!("prep linkable goals: {e}"))?;
  let goals = gstmt
    .query_map(params![client_id.clone()], |row| {
      Ok(ActivePlanLinkGoal {
        id: row.get(0)?,
        plan_id: row.get(1)?,
        plan_title: row.get(2)?,
        title: row.get(3)?,
      })
    })
    .map_err(|e| format!("query linkable goals: {e}"))?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect linkable goals: {e}"))?;

  let mut ostmt = conn
    .prepare(
      "SELECT o.id, g.id, p.id, p.title, g.title, o.title
       FROM treatment_plan_objectives o
       JOIN treatment_plan_goals g ON g.id = o.goal_id
       JOIN treatment_plans p ON p.id = g.treatment_plan_id
       WHERE p.client_id = ?1 AND p.deleted_at IS NULL AND g.deleted_at IS NULL AND o.deleted_at IS NULL
       ORDER BY p.updated_at DESC, g.sort_order ASC, o.sort_order ASC, o.created_at ASC",
    )
    .map_err(|e| format!("prep linkable objectives: {e}"))?;
  let objectives = ostmt
    .query_map(params![client_id], |row| {
      Ok(ActivePlanLinkObjective {
        id: row.get(0)?,
        goal_id: row.get(1)?,
        plan_id: row.get(2)?,
        plan_title: row.get(3)?,
        goal_title: row.get(4)?,
        title: row.get(5)?,
      })
    })
    .map_err(|e| format!("query linkable objectives: {e}"))?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("collect linkable objectives: {e}"))?;

  Ok(ActivePlanLinkTargets { goals, objectives })
}

#[tauri::command]
pub fn update_progress_from_note(
  payload: UpdateProgressFromNotePayload,
  state: State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  for g in payload.goals {
    conn
      .execute(
        "UPDATE treatment_plan_goals
         SET progress_status = ?1, progress_notes = ?2, last_reviewed_at = ?3, updated_at = ?3
         WHERE id = ?4 AND deleted_at IS NULL",
        params![
          norm_progress_status(&g.progress_status),
          g.progress_notes,
          now,
          g.id
        ],
      )
      .map_err(|e| format!("update note-linked goal progress: {e}"))?;
    append_audit_log(
      &conn,
      "treatment_plan_goal",
      "progress_updated_from_note",
      &g.id,
      &format!("Progress updated from note {}", payload.note_id),
    )?;
  }
  for o in payload.objectives {
    conn
      .execute(
        "UPDATE treatment_plan_objectives
         SET progress_status = ?1, progress_notes = ?2, last_reviewed_at = ?3, updated_at = ?3
         WHERE id = ?4 AND deleted_at IS NULL",
        params![
          norm_progress_status(&o.progress_status),
          o.progress_notes,
          now,
          o.id
        ],
      )
      .map_err(|e| format!("update note-linked objective progress: {e}"))?;
    append_audit_log(
      &conn,
      "treatment_plan_objective",
      "progress_updated_from_note",
      &o.id,
      &format!("Progress updated from note {}", payload.note_id),
    )?;
  }
  Ok(())
}

#[tauri::command]
pub fn export_treatment_plan_text(plan_id: String, state: State<'_, DbState>) -> Result<String, String> {
  let conn = open_conn(&state.db_path)?;
  let full = build_plan_full(&conn, &plan_id)?;
  append_audit_log(
    &conn,
    "treatment_plan",
    "exported",
    &plan_id,
    "Exported treatment plan as plain text",
  )?;
  let mut lines: Vec<String> = Vec::new();
  lines.push(format!("Treatment Plan: {}", full.plan.title));
  if !full.plan.description.trim().is_empty() {
    lines.push(String::new());
    lines.push(full.plan.description.clone());
  }
  lines.push(format!(
    "\nStatus: {}  |  Last updated (unix): {}",
    full.plan.status, full.plan.updated_at
  ));
  if let Some(td) = full.plan.target_date {
    lines.push(format!("Plan target date (unix): {}", td));
  }
  if let Some(nr) = full.plan.next_review_date {
    lines.push(format!("Next review date (unix): {}", nr));
  }
  if let Some(lr) = full.plan.last_reviewed_at {
    lines.push(format!("Last plan review (unix): {}", lr));
  }
  lines.push("\n---\n".to_string());
  for (gi, g) in full.goals.iter().enumerate() {
    lines.push(format!(
      "\nGoal {} — {}\nStatus: {}  |  Progress: {}",
      gi + 1,
      g.title,
      g.status,
      g.progress_status
    ));
    if !g.progress_notes.trim().is_empty() {
      lines.push(format!("Progress notes: {}", g.progress_notes.trim()));
    }
    if let Some(lr) = g.last_reviewed_at {
      lines.push(format!("Last reviewed (unix): {}", lr));
    }
    if let Some(td) = g.target_date {
      lines.push(format!("Target date (unix): {}", td));
    }
    for inv in &g.interventions {
      lines.push(format!("  • [Under goal] {}", inv.title));
    }
    for (oi, o) in g.objectives.iter().enumerate() {
      lines.push(format!(
        "\n  Objective {} — {}\n  Status: {}  |  Progress: {}",
        oi + 1,
        o.title,
        o.status,
        o.progress_status
      ));
      if !o.progress_notes.trim().is_empty() {
        lines.push(format!("  Progress notes: {}", o.progress_notes.trim()));
      }
      if let Some(lr) = o.last_reviewed_at {
        lines.push(format!("  Last reviewed (unix): {}", lr));
      }
      if let Some(td) = o.target_date {
        lines.push(format!("  Target date (unix): {}", td));
      }
      for inv in &o.interventions {
        lines.push(format!("    – {}", inv.title));
      }
    }
  }
  Ok(lines.join("\n"))
}
