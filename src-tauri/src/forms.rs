//! Local-only form templates and per-client form instances (SQLite).

use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;
use uuid::Uuid;

use crate::db::{append_audit_log, now_unix, open_conn, DbState};

const DRAFT_DISCLAIMER: &str = "Draft template — review and customize before clinical/legal use. Forms should be reviewed and customized by the practice before use. This app does not provide legal compliance or jurisdiction-specific language.";

pub(crate) fn migrate_forms_v18(conn: &rusqlite::Connection) -> Result<(), String> {
  conn
    .execute_batch(
      "
      CREATE TABLE IF NOT EXISTS form_templates (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        content_json TEXT NOT NULL DEFAULT '{}',
        version INTEGER NOT NULL DEFAULT 1,
        is_required INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_form_templates_cat ON form_templates(category, is_archived, updated_at DESC);

      CREATE TABLE IF NOT EXISTS client_forms (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        form_template_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'assigned',
        assigned_at INTEGER,
        completed_at INTEGER,
        reviewed_at INTEGER,
        signed_at INTEGER,
        response_json TEXT NOT NULL DEFAULT '{}',
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        archived_at INTEGER,
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
        FOREIGN KEY (form_template_id) REFERENCES form_templates(id)
      );
      CREATE INDEX IF NOT EXISTS idx_client_forms_client ON client_forms(client_id, archived_at, updated_at DESC);
    ",
    )
    .map_err(|e| format!("migrate_forms_v18: {e}"))?;
  seed_starter_templates_if_empty(conn)?;
  Ok(())
}

/// Version-locked snapshots on `client_forms` (template edits must not alter assigned forms).
pub(crate) fn migrate_forms_v19(conn: &rusqlite::Connection) -> Result<(), String> {
  let col_count: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM pragma_table_info('client_forms') WHERE name = 'template_version'",
      [],
      |r| r.get(0),
    )
    .unwrap_or(0);
  if col_count == 0 {
    conn
      .execute(
        "ALTER TABLE client_forms ADD COLUMN template_version INTEGER NOT NULL DEFAULT 1",
        [],
      )
      .map_err(|e| format!("migrate_forms_v19 add template_version: {e}"))?;
    conn
      .execute(
        "ALTER TABLE client_forms ADD COLUMN content_snapshot_json TEXT NOT NULL DEFAULT '{}'",
        [],
      )
      .map_err(|e| format!("migrate_forms_v19 add content_snapshot_json: {e}"))?;
    conn
      .execute(
        "ALTER TABLE client_forms ADD COLUMN snapshot_title TEXT NOT NULL DEFAULT ''",
        [],
      )
      .map_err(|e| format!("migrate_forms_v19 add snapshot_title: {e}"))?;
    conn
      .execute(
        "ALTER TABLE client_forms ADD COLUMN snapshot_category TEXT NOT NULL DEFAULT ''",
        [],
      )
      .map_err(|e| format!("migrate_forms_v19 add snapshot_category: {e}"))?;
  }
  conn
    .execute(
      "UPDATE client_forms AS cf
       SET template_version = COALESCE((SELECT ft.version FROM form_templates ft WHERE ft.id = cf.form_template_id), 1),
           content_snapshot_json = COALESCE((SELECT ft.content_json FROM form_templates ft WHERE ft.id = cf.form_template_id), '{}'),
           snapshot_title = COALESCE((SELECT ft.title FROM form_templates ft WHERE ft.id = cf.form_template_id), ''),
           snapshot_category = COALESCE((SELECT ft.category FROM form_templates ft WHERE ft.id = cf.form_template_id), '')
       WHERE cf.content_snapshot_json = '{}'",
      [],
    )
    .map_err(|e| format!("migrate_forms_v19 backfill snapshots: {e}"))?;
  Ok(())
}

/// Catalog templates (slugged), onboarding packets, and optional `slug` column on `form_templates`.
pub(crate) fn migrate_forms_v20(conn: &rusqlite::Connection) -> Result<(), String> {
  let slug_cols: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM pragma_table_info('form_templates') WHERE name = 'slug'",
      [],
      |r| r.get(0),
    )
    .unwrap_or(0);
  if slug_cols == 0 {
    conn
      .execute("ALTER TABLE form_templates ADD COLUMN slug TEXT", [])
      .map_err(|e| format!("migrate_forms_v20 add slug: {e}"))?;
  }
  conn
    .execute_batch(
      "
      CREATE UNIQUE INDEX IF NOT EXISTS idx_form_templates_slug
        ON form_templates(slug) WHERE slug IS NOT NULL AND length(trim(slug)) > 0;

      CREATE TABLE IF NOT EXISTS form_packets (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS form_packet_items (
        id TEXT PRIMARY KEY,
        packet_id TEXT NOT NULL,
        form_template_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        FOREIGN KEY (packet_id) REFERENCES form_packets(id) ON DELETE CASCADE,
        FOREIGN KEY (form_template_id) REFERENCES form_templates(id)
      );
      CREATE INDEX IF NOT EXISTS idx_form_packet_items_packet ON form_packet_items(packet_id, sort_order);
    ",
    )
    .map_err(|e| format!("migrate_forms_v20 ddl: {e}"))?;

  seed_form_catalog_from_json(conn)?;
  Ok(())
}

/// Inserts any new catalog templates and appends **Clinical intake** to the seeded Adult Intake Packet when missing.
pub(crate) fn migrate_forms_v21(conn: &rusqlite::Connection) -> Result<(), String> {
  let catalog = parse_form_catalog()?;
  insert_catalog_templates(conn, &catalog)?;
  append_template_to_packet_if_missing(
    conn,
    "00000002-0000-4000-8000-000000000001",
    "clinical_intake",
  )?;
  let _ = append_audit_log(
    conn,
    "form_template",
    "form_template_created",
    "catalog",
    "Catalog refresh: clinical intake template (v21)",
  );
  Ok(())
}

#[derive(Debug, Deserialize)]
struct CatalogFile {
  templates: Vec<CatalogTemplateSeed>,
  packets: Vec<CatalogPacketSeed>,
}

#[derive(Debug, Deserialize)]
struct CatalogTemplateSeed {
  id: String,
  slug: String,
  title: String,
  category: String,
  description: String,
  #[serde(default)]
  is_required: bool,
  content: Value,
}

#[derive(Debug, Deserialize)]
struct CatalogPacketSeed {
  id: String,
  title: String,
  description: String,
  template_slugs: Vec<String>,
}

fn parse_form_catalog() -> Result<CatalogFile, String> {
  let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/catalog/form_catalog.json"));
  serde_json::from_str(raw).map_err(|e| format!("parse form_catalog.json: {e}"))
}

fn insert_catalog_templates(conn: &rusqlite::Connection, catalog: &CatalogFile) -> Result<(), String> {
  let now = now_unix();
  for t in &catalog.templates {
    let content_json =
      serde_json::to_string(&t.content).map_err(|e| format!("serialize catalog template {}: {e}", t.slug))?;
    conn
      .execute(
        "INSERT OR IGNORE INTO form_templates (id, title, category, description, content_json, version, is_required, is_active, is_archived, created_at, updated_at, slug)
         VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, 1, 0, ?7, ?7, ?8)",
        params![
          t.id.trim(),
          t.title.trim(),
          t.category.trim(),
          t.description.trim(),
          content_json,
          if t.is_required { 1 } else { 0 },
          now,
          t.slug.trim(),
        ],
      )
      .map_err(|e| format!("seed template {}: {e}", t.slug))?;
  }
  Ok(())
}

fn insert_catalog_packets(conn: &rusqlite::Connection, catalog: &CatalogFile) -> Result<(), String> {
  let now = now_unix();
  for p in &catalog.packets {
    conn
      .execute(
        "INSERT OR IGNORE INTO form_packets (id, title, description, is_archived, created_at, updated_at)
         VALUES (?1, ?2, ?3, 0, ?4, ?4)",
        params![p.id.trim(), p.title.trim(), p.description.trim(), now],
      )
      .map_err(|e| format!("seed packet {}: {e}", p.id))?;

    let item_count: i64 = conn
      .query_row(
        "SELECT COUNT(*) FROM form_packet_items WHERE packet_id = ?1",
        params![p.id.trim()],
        |r| r.get(0),
      )
      .unwrap_or(0);
    if item_count > 0 {
      continue;
    }
    for (i, slug) in p.template_slugs.iter().enumerate() {
      let tid: String = conn
        .query_row(
          "SELECT id FROM form_templates WHERE slug = ?1",
          params![slug.trim()],
          |r| r.get(0),
        )
        .map_err(|_| {
          format!(
            "packet {}: template slug `{}` missing after catalog seed",
            p.title, slug
          )
        })?;
      let item_id = Uuid::new_v4().to_string();
      conn
        .execute(
          "INSERT INTO form_packet_items (id, packet_id, form_template_id, sort_order) VALUES (?1, ?2, ?3, ?4)",
          params![item_id, p.id.trim(), tid, i as i64],
        )
        .map_err(|e| format!("seed packet item {}: {e}", slug))?;
    }
  }
  Ok(())
}

fn append_template_to_packet_if_missing(
  conn: &rusqlite::Connection,
  packet_id: &str,
  template_slug: &str,
) -> Result<(), String> {
  let template_id: String = match conn.query_row(
    "SELECT id FROM form_templates WHERE TRIM(slug) = TRIM(?1)",
    params![template_slug.trim()],
    |r| r.get(0),
  ) {
    Ok(id) => id,
    Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(()),
    Err(e) => return Err(format!("append_template_to_packet: lookup {template_slug}: {e}")),
  };

  let existing: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM form_packet_items WHERE packet_id = ?1 AND form_template_id = ?2",
      params![packet_id.trim(), template_id.trim()],
      |r| r.get(0),
    )
    .unwrap_or(0);
  if existing > 0 {
    return Ok(());
  }

  let max_order: i64 = conn
    .query_row(
      "SELECT COALESCE(MAX(sort_order), -1) FROM form_packet_items WHERE packet_id = ?1",
      params![packet_id.trim()],
      |r| r.get(0),
    )
    .unwrap_or(-1);

  let item_id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO form_packet_items (id, packet_id, form_template_id, sort_order) VALUES (?1, ?2, ?3, ?4)",
      params![item_id, packet_id.trim(), template_id.trim(), max_order + 1],
    )
    .map_err(|e| format!("append_template_to_packet: insert {template_slug}: {e}"))?;
  Ok(())
}

fn seed_form_catalog_from_json(conn: &rusqlite::Connection) -> Result<(), String> {
  let catalog = parse_form_catalog()?;
  insert_catalog_templates(conn, &catalog)?;
  insert_catalog_packets(conn, &catalog)?;
  let _ = append_audit_log(
    conn,
    "form_template",
    "form_template_created",
    "catalog",
    "Seeded form catalog and packets (v20)",
  );
  Ok(())
}

fn parse_catalog_v22_bootstrap() -> Result<CatalogFile, String> {
  let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/catalog/catalog_v22_bootstrap.json"));
  serde_json::from_str(raw).map_err(|e| format!("parse catalog_v22_bootstrap: {e}"))
}

/// ND-affirming intake template, practice policies acknowledgement, and curated intake packet.
pub(crate) fn migrate_forms_v22(conn: &rusqlite::Connection) -> Result<(), String> {
  let catalog = parse_catalog_v22_bootstrap()?;
  insert_catalog_templates(conn, &catalog)?;
  insert_catalog_packets(conn, &catalog)?;
  let _ = append_audit_log(
    conn,
    "form_template",
    "form_template_created",
    "catalog",
    "Catalog refresh (v22): ND affirming intake packet",
  );
  Ok(())
}

#[derive(Debug, Serialize)]
pub struct FormTemplate {
  pub id: String,
  pub title: String,
  pub category: String,
  pub description: String,
  pub content_json: String,
  pub version: i64,
  pub is_required: bool,
  pub is_active: bool,
  pub is_archived: bool,
  pub created_at: i64,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
pub struct ClientFormRow {
  pub id: String,
  pub client_id: String,
  pub form_template_id: String,
  pub template_title: String,
  pub template_category: String,
  pub template_version: i64,
  pub content_snapshot_json: String,
  pub status: String,
  pub assigned_at: Option<i64>,
  pub completed_at: Option<i64>,
  pub reviewed_at: Option<i64>,
  pub signed_at: Option<i64>,
  pub response_json: String,
  pub notes: String,
  pub created_at: i64,
  pub updated_at: i64,
  pub archived_at: Option<i64>,
}

fn map_template(row: &rusqlite::Row) -> rusqlite::Result<FormTemplate> {
  Ok(FormTemplate {
    id: row.get(0)?,
    title: row.get(1)?,
    category: row.get(2)?,
    description: row.get(3)?,
    content_json: row.get(4)?,
    version: row.get(5)?,
    is_required: row.get::<_, i64>(6)? != 0,
    is_active: row.get::<_, i64>(7)? != 0,
    is_archived: row.get::<_, i64>(8)? != 0,
    created_at: row.get(9)?,
    updated_at: row.get(10)?,
  })
}

fn starter_content(title: &str, category: &str) -> String {
  json!({
    "disclaimer": DRAFT_DISCLAIMER,
    "title": title,
    "category": category,
    "placeholders": {
      "practice_logo": true,
      "therapist_info": true,
      "signature_area": true,
      "footer_disclaimer": true,
      "contact_details": true
    },
    "sections": [
      {
        "id": "sec_main",
        "title": "Form",
        "description": "",
        "fields": [
          {"id": "ack", "type": "signature_ack", "label": "I have read and understand this form.", "required": true},
          {"id": "notes", "type": "long_text", "label": "Additional notes (optional)", "required": false}
        ]
      }
    ]
  })
  .to_string()
}

pub(crate) fn seed_starter_templates_if_empty(conn: &rusqlite::Connection) -> Result<(), String> {
  let count: i64 = conn
    .query_row("SELECT COUNT(*) FROM form_templates", [], |r| r.get(0))
    .map_err(|e| format!("count form_templates: {e}"))?;
  if count > 0 {
    return Ok(());
  }
  // v18 historically seeded placeholder rows; polished catalog templates are inserted by migrate_forms_v20.
  Ok(())
}

fn fetch_template(conn: &rusqlite::Connection, id: &str) -> Result<FormTemplate, String> {
  conn
    .query_row(
      "SELECT id, title, category, description, content_json, version, is_required, is_active, is_archived, created_at, updated_at
       FROM form_templates WHERE id = ?1",
      params![id],
      |row| map_template(row),
    )
    .map_err(|e| format!("fetch template: {e}"))
}

#[derive(Debug, Deserialize)]
pub struct ListFormTemplatesArgs {
  #[serde(default)]
  pub include_archived: bool,
}

#[derive(Debug, Deserialize)]
pub struct IdPayload {
  pub id: String,
}

#[derive(Debug, Deserialize)]
pub struct DuplicatePayload {
  pub source_id: String,
}

#[derive(Debug, Deserialize)]
pub struct ClientIdPayload {
  pub client_id: String,
}

#[tauri::command]
pub fn list_form_templates(
  payload: ListFormTemplatesArgs,
  state: State<'_, DbState>,
) -> Result<Vec<FormTemplate>, String> {
  let include_archived = payload.include_archived;
  let conn = open_conn(&state.db_path)?;
  let sql = if include_archived {
    "SELECT id, title, category, description, content_json, version, is_required, is_active, is_archived, created_at, updated_at
     FROM form_templates
     ORDER BY is_archived ASC, category ASC, title ASC"
  } else {
    "SELECT id, title, category, description, content_json, version, is_required, is_active, is_archived, created_at, updated_at
     FROM form_templates
     WHERE is_archived = 0
     ORDER BY category ASC, title ASC"
  };
  let mut stmt = conn
    .prepare(sql)
    .map_err(|e| format!("prepare list_form_templates: {e}"))?;
  let rows = stmt
    .query_map([], |row| map_template(row))
    .map_err(|e| format!("query list_form_templates: {e}"))?;
  let mut out = Vec::new();
  for r in rows {
    out.push(r.map_err(|e| format!("row: {e}"))?);
  }
  Ok(out)
}

#[tauri::command]
pub fn get_form_template(payload: IdPayload, state: State<'_, DbState>) -> Result<FormTemplate, String> {
  let conn = open_conn(&state.db_path)?;
  fetch_template(&conn, &payload.id)
}

#[derive(Debug, Deserialize)]
pub struct CreateFormTemplatePayload {
  pub title: String,
  pub category: String,
  #[serde(default)]
  pub description: String,
  #[serde(default)]
  pub content_json: String,
  #[serde(default)]
  pub is_required: bool,
}

#[tauri::command]
pub fn create_form_template(
  payload: CreateFormTemplatePayload,
  state: State<'_, DbState>,
) -> Result<FormTemplate, String> {
  let conn = open_conn(&state.db_path)?;
  let id = Uuid::new_v4().to_string();
  let now = now_unix();
  let content = if payload.content_json.trim().is_empty() {
    starter_content(&payload.title, &payload.category)
  } else {
    payload.content_json
  };
  conn
    .execute(
      "INSERT INTO form_templates (id, title, category, description, content_json, version, is_required, is_active, is_archived, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, 1, 0, ?7, ?7)",
      params![
        id,
        payload.title.trim(),
        payload.category.trim(),
        payload.description.trim(),
        content,
        if payload.is_required { 1 } else { 0 },
        now
      ],
    )
    .map_err(|e| format!("create_form_template: {e}"))?;
  append_audit_log(
    &conn,
    "form_template",
    "form_template_created",
    &id,
    "Created form template",
  )?;
  fetch_template(&conn, &id)
}

#[derive(Debug, Deserialize)]
pub struct UpdateFormTemplatePayload {
  pub id: String,
  pub title: String,
  pub category: String,
  #[serde(default)]
  pub description: String,
  pub content_json: String,
  #[serde(default)]
  pub is_required: bool,
  #[serde(default)]
  pub is_active: bool,
  #[serde(default)]
  pub bump_version: bool,
}

#[tauri::command]
pub fn update_form_template(
  payload: UpdateFormTemplatePayload,
  state: State<'_, DbState>,
) -> Result<FormTemplate, String> {
  let conn = open_conn(&state.db_path)?;
  let cur_v: i64 = conn
    .query_row(
      "SELECT version FROM form_templates WHERE id = ?1",
      params![payload.id],
      |r| r.get(0),
    )
    .map_err(|e| format!("read version: {e}"))?;
  let next_v = if payload.bump_version {
    cur_v + 1
  } else {
    cur_v
  };
  conn
    .execute(
      "UPDATE form_templates SET title = ?2, category = ?3, description = ?4, content_json = ?5,
       is_required = ?6, is_active = ?7, version = ?8, updated_at = ?9
       WHERE id = ?1",
      params![
        payload.id,
        payload.title.trim(),
        payload.category.trim(),
        payload.description.trim(),
        payload.content_json,
        if payload.is_required { 1 } else { 0 },
        if payload.is_active { 1 } else { 0 },
        next_v,
        now_unix()
      ],
    )
    .map_err(|e| format!("update_form_template: {e}"))?;
  append_audit_log(
    &conn,
    "form_template",
    "form_template_updated",
    &payload.id,
    "Updated form template",
  )?;
  fetch_template(&conn, &payload.id)
}

#[tauri::command]
pub fn archive_form_template(payload: IdPayload, state: State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  conn
    .execute(
      "UPDATE form_templates SET is_archived = 1, is_active = 0, updated_at = ?2 WHERE id = ?1",
      params![payload.id, now_unix()],
    )
    .map_err(|e| format!("archive_form_template: {e}"))?;
  append_audit_log(
    &conn,
    "form_template",
    "form_template_archived",
    &payload.id,
    "Archived form template",
  )?;
  Ok(())
}

#[tauri::command]
pub fn duplicate_form_template(payload: DuplicatePayload, state: State<'_, DbState>) -> Result<FormTemplate, String> {
  let conn = open_conn(&state.db_path)?;
  let src: FormTemplate = conn
    .query_row(
      "SELECT id, title, category, description, content_json, version, is_required, is_active, is_archived, created_at, updated_at
       FROM form_templates WHERE id = ?1",
      params![payload.source_id],
      |row| map_template(row),
    )
    .map_err(|e| format!("duplicate source: {e}"))?;
  let new_id = Uuid::new_v4().to_string();
  let now = now_unix();
  let title = format!("{} (copy)", src.title);
  conn
    .execute(
      "INSERT INTO form_templates (id, title, category, description, content_json, version, is_required, is_active, is_archived, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, 1, 0, ?7, ?7)",
      params![
        new_id,
        title,
        src.category,
        src.description,
        src.content_json,
        if src.is_required { 1 } else { 0 },
        now
      ],
    )
    .map_err(|e| format!("duplicate_form_template: {e}"))?;
  append_audit_log(
    &conn,
    "form_template",
    "form_template_created",
    &new_id,
    &format!("Duplicated from {}", payload.source_id),
  )?;
  fetch_template(&conn, &new_id)
}

#[tauri::command]
pub fn list_client_forms(payload: ClientIdPayload, state: State<'_, DbState>) -> Result<Vec<ClientFormRow>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT cf.id, cf.client_id, cf.form_template_id,
              COALESCE(NULLIF(TRIM(cf.snapshot_title), ''), ft.title),
              COALESCE(NULLIF(TRIM(cf.snapshot_category), ''), ft.category),
              cf.template_version,
              cf.content_snapshot_json,
              cf.status,
              cf.assigned_at, cf.completed_at, cf.reviewed_at, cf.signed_at, cf.response_json, cf.notes,
              cf.created_at, cf.updated_at, cf.archived_at
       FROM client_forms cf
       JOIN form_templates ft ON ft.id = cf.form_template_id
       WHERE cf.client_id = ?1
       ORDER BY cf.archived_at IS NULL DESC, cf.updated_at DESC",
    )
    .map_err(|e| format!("prepare list_client_forms: {e}"))?;
  let rows = stmt
    .query_map(params![payload.client_id], |row| {
      Ok(ClientFormRow {
        id: row.get(0)?,
        client_id: row.get(1)?,
        form_template_id: row.get(2)?,
        template_title: row.get(3)?,
        template_category: row.get(4)?,
        template_version: row.get(5)?,
        content_snapshot_json: row.get(6)?,
        status: row.get(7)?,
        assigned_at: row.get(8)?,
        completed_at: row.get(9)?,
        reviewed_at: row.get(10)?,
        signed_at: row.get(11)?,
        response_json: row.get(12)?,
        notes: row.get(13)?,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
        archived_at: row.get(16)?,
      })
    })
    .map_err(|e| format!("query list_client_forms: {e}"))?;
  let mut out = Vec::new();
  for r in rows {
    out.push(r.map_err(|e| format!("row: {e}"))?);
  }
  Ok(out)
}

#[derive(Debug, Deserialize)]
pub struct AssignClientFormPayload {
  pub client_id: String,
  pub form_template_id: String,
}

fn insert_assigned_client_form(conn: &rusqlite::Connection, client_id: &str, tpl: &FormTemplate) -> Result<ClientFormRow, String> {
  let id = Uuid::new_v4().to_string();
  let now = now_unix();
  conn
    .execute(
      "INSERT INTO client_forms (id, client_id, form_template_id, status, assigned_at, completed_at, reviewed_at, signed_at, response_json, notes, created_at, updated_at, archived_at, template_version, content_snapshot_json, snapshot_title, snapshot_category)
       VALUES (?1, ?2, ?3, 'assigned', ?4, NULL, NULL, NULL, '{}', '', ?4, ?4, NULL, ?5, ?6, ?7, ?8)",
      params![
        id,
        client_id,
        tpl.id,
        now,
        tpl.version,
        tpl.content_json.clone(),
        tpl.title,
        tpl.category
      ],
    )
    .map_err(|e| format!("assign_client_form insert: {e}"))?;
  append_audit_log(
    conn,
    "client_form",
    "client_form_assigned",
    &id,
    &format!("client {} template {} v{}", client_id, tpl.id, tpl.version),
  )?;
  conn
    .query_row(
      "SELECT cf.id, cf.client_id, cf.form_template_id,
              COALESCE(NULLIF(TRIM(cf.snapshot_title), ''), ft.title),
              COALESCE(NULLIF(TRIM(cf.snapshot_category), ''), ft.category),
              cf.template_version,
              cf.content_snapshot_json,
              cf.status,
              cf.assigned_at, cf.completed_at, cf.reviewed_at, cf.signed_at, cf.response_json, cf.notes,
              cf.created_at, cf.updated_at, cf.archived_at
       FROM client_forms cf
       JOIN form_templates ft ON ft.id = cf.form_template_id
       WHERE cf.id = ?1",
      params![id],
      |row| {
        Ok(ClientFormRow {
          id: row.get(0)?,
          client_id: row.get(1)?,
          form_template_id: row.get(2)?,
          template_title: row.get(3)?,
          template_category: row.get(4)?,
          template_version: row.get(5)?,
          content_snapshot_json: row.get(6)?,
          status: row.get(7)?,
          assigned_at: row.get(8)?,
          completed_at: row.get(9)?,
          reviewed_at: row.get(10)?,
          signed_at: row.get(11)?,
          response_json: row.get(12)?,
          notes: row.get(13)?,
          created_at: row.get(14)?,
          updated_at: row.get(15)?,
          archived_at: row.get(16)?,
        })
      },
    )
    .map_err(|e| format!("read assigned client_form: {e}"))
}

#[tauri::command]
pub fn assign_client_form(payload: AssignClientFormPayload, state: State<'_, DbState>) -> Result<ClientFormRow, String> {
  let conn = open_conn(&state.db_path)?;
  let tpl = fetch_template(&conn, &payload.form_template_id)?;
  insert_assigned_client_form(&conn, &payload.client_id, &tpl)
}

#[derive(Debug, Deserialize)]
pub struct UpdateClientFormPayload {
  pub id: String,
  pub status: String,
  #[serde(default)]
  pub response_json: Option<String>,
  #[serde(default)]
  pub notes: Option<String>,
  pub completed_at: Option<i64>,
  pub reviewed_at: Option<i64>,
  pub signed_at: Option<i64>,
  #[serde(default)]
  pub archive: bool,
}

#[tauri::command]
pub fn update_client_form(payload: UpdateClientFormPayload, state: State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let (cur_status, cur_response, cur_notes): (String, String, String) = conn
    .query_row(
      "SELECT status, response_json, notes FROM client_forms WHERE id = ?1",
      params![payload.id],
      |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .map_err(|e| format!("load client_form for update: {e}"))?;

  if cur_status == "archived" {
    return Err("This form is archived and cannot be changed.".to_string());
  }

  let proposed_response = payload
    .response_json
    .clone()
    .unwrap_or_else(|| cur_response.clone());
  let proposed_notes = payload.notes.clone().unwrap_or_else(|| cur_notes.clone());

  if !payload.archive {
    if cur_status == "reviewed" {
      return Err("This form has been reviewed and cannot be edited.".to_string());
    }
    if cur_status == "completed" {
      if payload.status == "reviewed" {
        if proposed_response != cur_response || proposed_notes != cur_notes {
          return Err("Completed forms cannot be edited when marking reviewed.".to_string());
        }
      } else if payload.status != "completed" {
        return Err("Invalid update to a completed form.".to_string());
      } else if proposed_response != cur_response || proposed_notes != cur_notes {
        return Err("This form is completed; answers are locked. Mark reviewed from the list if needed.".to_string());
      }
    }
  }

  let response = proposed_response;
  let notes = proposed_notes;
  if payload.archive {
    conn
      .execute(
        "UPDATE client_forms SET status = 'archived', response_json = ?2, notes = ?3,
         completed_at = COALESCE(?4, completed_at), reviewed_at = COALESCE(?5, reviewed_at), signed_at = COALESCE(?6, signed_at),
         archived_at = ?7, updated_at = ?8
         WHERE id = ?1",
        params![
          payload.id,
          response,
          notes,
          payload.completed_at,
          payload.reviewed_at,
          payload.signed_at,
          now,
          now
        ],
      )
      .map_err(|e| format!("update_client_form archive: {e}"))?;
    append_audit_log(
      &conn,
      "client_form",
      "client_form_archived",
      &payload.id,
      "Archived client form",
    )?;
    return Ok(());
  }
  conn
    .execute(
      "UPDATE client_forms SET status = ?2, response_json = ?3, notes = ?4,
       completed_at = COALESCE(?5, completed_at), reviewed_at = COALESCE(?6, reviewed_at), signed_at = COALESCE(?7, signed_at),
       updated_at = ?8
       WHERE id = ?1",
      params![
        payload.id,
        payload.status,
        response,
        notes,
        payload.completed_at,
        payload.reviewed_at,
        payload.signed_at,
        now
      ],
    )
    .map_err(|e| format!("update_client_form: {e}"))?;
  match payload.status.as_str() {
    "completed" => {
      append_audit_log(
        &conn,
        "client_form",
        "client_form_completed",
        &payload.id,
        "Marked client form completed",
      )?;
    }
    "reviewed" => {
      append_audit_log(
        &conn,
        "client_form",
        "client_form_reviewed",
        &payload.id,
        "Marked client form reviewed",
      )?;
    }
    _ => {}
  }
  Ok(())
}

fn strip_response_meta_keys(raw: &str) -> Result<String, String> {
  let mut v: Value = serde_json::from_str(raw).map_err(|e| format!("response json: {e}"))?;
  if let Value::Object(ref mut m) = v {
    m.remove("__guided_step");
    m.remove("__guided_saved_at");
  }
  serde_json::to_string(&v).map_err(|e| format!("encode stripped: {e}"))
}

fn labeled_answers_for_prompt(content_json: &str, response_json_stripped: &str) -> String {
  let content: Value = serde_json::from_str(content_json).unwrap_or_else(|_| json!({}));
  let responses: Value = serde_json::from_str(response_json_stripped).unwrap_or_else(|_| json!({}));
  let mut lines: Vec<String> = Vec::new();
  if let Some(sections) = content.get("sections").and_then(|s| s.as_array()) {
    for sec in sections {
      let title = sec.get("title").and_then(|t| t.as_str()).unwrap_or("Section");
      lines.push(format!("### {title}"));
      if let Some(fields) = sec.get("fields").and_then(|f| f.as_array()) {
        for field in fields {
          let id = field.get("id").and_then(|x| x.as_str()).unwrap_or("");
          let label = field.get("label").and_then(|x| x.as_str()).unwrap_or(id);
          let ans = responses.get(id).unwrap_or(&Value::Null);
          let rendered = match ans {
            Value::String(s) => s.clone(),
            Value::Bool(b) => b.to_string(),
            Value::Number(n) => n.to_string(),
            Value::Array(a) => serde_json::to_string(a).unwrap_or_else(|_| "[]".into()),
            Value::Object(o) => serde_json::to_string(o).unwrap_or_else(|_| "{}".into()),
            Value::Null => "".into(),
          };
          lines.push(format!("- {label} [{id}]: {rendered}"));
        }
      }
      lines.push(String::new());
    }
  }
  lines.join("\n")
}

fn build_intake_summary_prompt(content_json: &str, response_stripped: &str) -> Result<String, String> {
  let labeled = labeled_answers_for_prompt(content_json, response_stripped);
  Ok(format!(
    "You summarize behavioral health intake answers for a licensed clinician.\n\n\
Rules:\n\
- Use ONLY the labeled answers below. Do not invent symptoms, history, trauma, or diagnoses.\n\
- If a topic has no substantive information, write exactly: Insufficient information.\n\
- Output markdown with these headings in order (use markdown ## headings):\n\
## Presenting concerns\n## Neurodivergent considerations\n## Accessibility/accommodation needs\n\
## Trauma/safety considerations\n## Strengths/interests\n## Therapy preferences\n## Initial goals\n\
## Follow-up questions for first session\n\n\
LABELED ANSWERS:\n{labeled}"
  ))
}

fn stub_intake_summary(response_stripped: &str) -> String {
  let v: Value = serde_json::from_str(response_stripped).unwrap_or_else(|_| json!({}));
  let obj = v.as_object().cloned().unwrap_or_default();
  let mut lines: Vec<String> = vec![
    "## Presenting concerns".into(),
    "Insufficient information.".into(),
    "## Neurodivergent considerations".into(),
    "Insufficient information.".into(),
    "## Accessibility/accommodation needs".into(),
    "Insufficient information.".into(),
    "## Trauma/safety considerations".into(),
    "Insufficient information.".into(),
    "## Strengths/interests".into(),
    "Insufficient information.".into(),
    "## Therapy preferences".into(),
    "Insufficient information.".into(),
    "## Initial goals".into(),
    "Insufficient information.".into(),
    "## Follow-up questions for first session".into(),
    "- Local AI engine unavailable or request failed — run Ollama (Smart Notes setup) and retry, or paste raw answers below into a note.".into(),
    "".into(),
    "### Raw answers (field id → value)".into(),
  ];
  for (k, val) in obj.iter().take(48) {
    lines.push(format!(
      "- {}: {}",
      k,
      serde_json::to_string(val).unwrap_or_else(|_| "\"\"".into())
    ));
  }
  lines.join("\n")
}

#[derive(Debug, Deserialize)]
pub struct SummarizeIntakeFormPayload {
  pub content_snapshot_json: String,
  pub response_json: String,
}

#[derive(Debug, Serialize)]
pub struct SummarizeIntakeResult {
  pub summary: String,
  pub source: String,
}

#[tauri::command]
pub async fn summarize_intake_form_responses(
  payload: SummarizeIntakeFormPayload,
  state: State<'_, DbState>,
) -> Result<SummarizeIntakeResult, String> {
  let stripped = strip_response_meta_keys(&payload.response_json)?;
  let prompt = build_intake_summary_prompt(&payload.content_snapshot_json, &stripped)?;
  match crate::local_ai::ollama_generate(&state.db_path, prompt, 150).await {
    Ok(text) => Ok(SummarizeIntakeResult {
      summary: text,
      source: "ollama".into(),
    }),
    Err(_) => Ok(SummarizeIntakeResult {
      summary: stub_intake_summary(&stripped),
      source: "stub".into(),
    }),
  }
}

// ——— Onboarding packets (ordered template groups) ———

#[derive(Debug, Deserialize)]
pub struct ListFormPacketsArgs {
  #[serde(default)]
  pub include_archived: bool,
}

#[derive(Debug, Serialize)]
pub struct FormPacketSummary {
  pub id: String,
  pub title: String,
  pub description: String,
  pub is_archived: bool,
  pub template_count: i64,
  pub created_at: i64,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
pub struct FormPacketItemRow {
  pub sort_order: i64,
  pub template: FormTemplate,
}

#[derive(Debug, Serialize)]
pub struct FormPacketDetail {
  pub id: String,
  pub title: String,
  pub description: String,
  pub is_archived: bool,
  pub created_at: i64,
  pub updated_at: i64,
  pub items: Vec<FormPacketItemRow>,
}

#[derive(Debug, Deserialize)]
pub struct CreateFormPacketPayload {
  pub title: String,
  #[serde(default)]
  pub description: String,
  pub template_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateFormPacketPayload {
  pub id: String,
  pub title: String,
  #[serde(default)]
  pub description: String,
  pub template_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct AssignFormPacketPayload {
  pub packet_id: String,
  pub client_id: String,
}

#[tauri::command]
pub fn list_form_packets(
  payload: ListFormPacketsArgs,
  state: State<'_, DbState>,
) -> Result<Vec<FormPacketSummary>, String> {
  let conn = open_conn(&state.db_path)?;
  let sql = if payload.include_archived {
    "SELECT p.id, p.title, p.description, p.is_archived, p.created_at, p.updated_at,
            (SELECT COUNT(*) FROM form_packet_items i WHERE i.packet_id = p.id) AS tc
     FROM form_packets p
     ORDER BY p.is_archived ASC, p.updated_at DESC"
  } else {
    "SELECT p.id, p.title, p.description, p.is_archived, p.created_at, p.updated_at,
            (SELECT COUNT(*) FROM form_packet_items i WHERE i.packet_id = p.id) AS tc
     FROM form_packets p
     WHERE p.is_archived = 0
     ORDER BY p.updated_at DESC"
  };
  let mut stmt = conn.prepare(sql).map_err(|e| format!("prepare list_form_packets: {e}"))?;
  let rows = stmt
    .query_map([], |row| {
      Ok(FormPacketSummary {
        id: row.get(0)?,
        title: row.get(1)?,
        description: row.get(2)?,
        is_archived: row.get::<_, i64>(3)? != 0,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        template_count: row.get(6)?,
      })
    })
    .map_err(|e| format!("query list_form_packets: {e}"))?;
  let mut out = Vec::new();
  for r in rows {
    out.push(r.map_err(|e| format!("row: {e}"))?);
  }
  Ok(out)
}

fn fetch_form_packet_detail(conn: &rusqlite::Connection, packet_id: &str) -> Result<FormPacketDetail, String> {
  let (title, description, is_archived, created_at, updated_at): (String, String, i64, i64, i64) = conn
    .query_row(
      "SELECT title, description, is_archived, created_at, updated_at FROM form_packets WHERE id = ?1",
      params![packet_id],
      |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    )
    .map_err(|e| format!("fetch packet: {e}"))?;
  let mut stmt = conn
    .prepare(
      "SELECT i.sort_order, ft.id, ft.title, ft.category, ft.description, ft.content_json, ft.version,
              ft.is_required, ft.is_active, ft.is_archived, ft.created_at, ft.updated_at
       FROM form_packet_items i
       JOIN form_templates ft ON ft.id = i.form_template_id
       WHERE i.packet_id = ?1
       ORDER BY i.sort_order ASC",
    )
    .map_err(|e| format!("prepare packet items: {e}"))?;
  let rows = stmt
    .query_map(params![packet_id], |row| {
      Ok(FormPacketItemRow {
        sort_order: row.get(0)?,
        template: FormTemplate {
          id: row.get(1)?,
          title: row.get(2)?,
          category: row.get(3)?,
          description: row.get(4)?,
          content_json: row.get(5)?,
          version: row.get(6)?,
          is_required: row.get::<_, i64>(7)? != 0,
          is_active: row.get::<_, i64>(8)? != 0,
          is_archived: row.get::<_, i64>(9)? != 0,
          created_at: row.get(10)?,
          updated_at: row.get(11)?,
        },
      })
    })
    .map_err(|e| format!("query packet items: {e}"))?;
  let mut items = Vec::new();
  for r in rows {
    items.push(r.map_err(|e| format!("row: {e}"))?);
  }
  Ok(FormPacketDetail {
    id: packet_id.to_string(),
    title,
    description,
    is_archived: is_archived != 0,
    created_at,
    updated_at,
    items,
  })
}

#[tauri::command]
pub fn get_form_packet(payload: IdPayload, state: State<'_, DbState>) -> Result<FormPacketDetail, String> {
  let conn = open_conn(&state.db_path)?;
  fetch_form_packet_detail(&conn, &payload.id)
}

#[tauri::command]
pub fn create_form_packet(payload: CreateFormPacketPayload, _state: State<'_, DbState>) -> Result<FormPacketDetail, String> {
  let conn = open_conn(&_state.db_path)?;
  let id = Uuid::new_v4().to_string();
  let now = now_unix();
  if payload.template_ids.is_empty() {
    return Err("Packet must include at least one form.".to_string());
  }
  conn
    .execute(
      "INSERT INTO form_packets (id, title, description, is_archived, created_at, updated_at)
       VALUES (?1, ?2, ?3, 0, ?4, ?4)",
      params![id, payload.title.trim(), payload.description.trim(), now],
    )
    .map_err(|e| format!("create_form_packet: {e}"))?;
  for (i, tid) in payload.template_ids.iter().enumerate() {
    let _ = fetch_template(&conn, tid)?;
    let item_id = Uuid::new_v4().to_string();
    conn
      .execute(
        "INSERT INTO form_packet_items (id, packet_id, form_template_id, sort_order) VALUES (?1, ?2, ?3, ?4)",
        params![item_id, id, tid.trim(), i as i64],
      )
      .map_err(|e| format!("create_form_packet item: {e}"))?;
  }
  append_audit_log(
    &conn,
    "form_packet",
    "form_packet_created",
    &id,
    "Created onboarding packet",
  )?;
  fetch_form_packet_detail(&conn, &id)
}

#[tauri::command]
pub fn duplicate_form_packet(payload: DuplicatePayload, _state: State<'_, DbState>) -> Result<FormPacketDetail, String> {
  let conn = open_conn(&_state.db_path)?;
  let src = fetch_form_packet_detail(&conn, &payload.source_id)?;
  let new_id = Uuid::new_v4().to_string();
  let now = now_unix();
  let title = format!("{} (copy)", src.title);
  conn
    .execute(
      "INSERT INTO form_packets (id, title, description, is_archived, created_at, updated_at)
       VALUES (?1, ?2, ?3, 0, ?4, ?4)",
      params![new_id, title, src.description, now],
    )
    .map_err(|e| format!("duplicate_form_packet: {e}"))?;
  for it in &src.items {
    let item_id = Uuid::new_v4().to_string();
    conn
      .execute(
        "INSERT INTO form_packet_items (id, packet_id, form_template_id, sort_order) VALUES (?1, ?2, ?3, ?4)",
        params![item_id, new_id, it.template.id, it.sort_order],
      )
      .map_err(|e| format!("duplicate_form_packet item: {e}"))?;
  }
  append_audit_log(
    &conn,
    "form_packet",
    "form_packet_created",
    &new_id,
    &format!("Duplicated packet from {}", payload.source_id),
  )?;
  fetch_form_packet_detail(&conn, &new_id)
}

#[tauri::command]
pub fn update_form_packet(payload: UpdateFormPacketPayload, state: State<'_, DbState>) -> Result<FormPacketDetail, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  if payload.template_ids.is_empty() {
    return Err("Packet must include at least one form.".to_string());
  }
  let _ = fetch_form_packet_detail(&conn, &payload.id)?;
  conn
    .execute(
      "UPDATE form_packets SET title = ?2, description = ?3, updated_at = ?4 WHERE id = ?1",
      params![payload.id, payload.title.trim(), payload.description.trim(), now],
    )
    .map_err(|e| format!("update_form_packet: {e}"))?;
  conn
    .execute("DELETE FROM form_packet_items WHERE packet_id = ?1", params![payload.id])
    .map_err(|e| format!("update_form_packet clear items: {e}"))?;
  for (i, tid) in payload.template_ids.iter().enumerate() {
    let _ = fetch_template(&conn, tid)?;
    let item_id = Uuid::new_v4().to_string();
    conn
      .execute(
        "INSERT INTO form_packet_items (id, packet_id, form_template_id, sort_order) VALUES (?1, ?2, ?3, ?4)",
        params![item_id, payload.id, tid.trim(), i as i64],
      )
      .map_err(|e| format!("update_form_packet item: {e}"))?;
  }
  append_audit_log(
    &conn,
    "form_packet",
    "form_packet_updated",
    &payload.id,
    "Updated onboarding packet",
  )?;
  fetch_form_packet_detail(&conn, &payload.id)
}

#[tauri::command]
pub fn assign_form_packet_to_client(
  payload: AssignFormPacketPayload,
  state: State<'_, DbState>,
) -> Result<Vec<ClientFormRow>, String> {
  let conn = open_conn(&state.db_path)?;
  let detail = fetch_form_packet_detail(&conn, &payload.packet_id)?;
  if detail.items.is_empty() {
    return Err("This packet has no forms to assign.".to_string());
  }
  let mut out = Vec::new();
  for it in &detail.items {
    let row = insert_assigned_client_form(&conn, &payload.client_id, &it.template)?;
    out.push(row);
  }
  append_audit_log(
    &conn,
    "client_form",
    "form_packet_assigned",
    &payload.packet_id,
    &format!(
      "Assigned packet {} to client {} ({} forms)",
      detail.title,
      payload.client_id,
      out.len()
    ),
  )?;
  Ok(out)
}
