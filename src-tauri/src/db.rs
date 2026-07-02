use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;
use uuid::Uuid;
use base64::Engine;

pub struct DbState {
  pub db_path: PathBuf,
  pub backup_dir: PathBuf,
}

#[derive(Debug, Serialize)]
pub struct Client {
  pub id: String,
  pub name: String,
  pub full_name: String,
  pub preferred_name: Option<String>,
  pub pronouns: Option<String>,
  pub date_of_birth: Option<String>,
  pub contact_info: Option<String>,
  pub notes: Option<String>,
  pub created_at: i64,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
pub struct SessionNote {
  pub id: String,
  pub client_id: String,
  pub brain_dump: String,
  pub generated_soap_text: String,
  pub note_format: String,
  pub extracted_data_json: String,
  pub note_style: String,
  pub custom_style_instructions: String,
  pub progress_summary: String,
  pub next_session_focus: String,
  pub subjective: String,
  pub objective: String,
  pub assessment: String,
  pub plan: String,
  pub linked_goal_ids_json: String,
  pub linked_objective_ids_json: String,
  pub treatment_plan_addressed: String,
  pub signed_at: Option<i64>,
  pub created_at: i64,
  pub updated_at: i64,
  pub appointment_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RecentSessionNoteSummary {
  pub id: String,
  pub client_id: String,
  pub note_format: String,
  pub extracted_data_json: String,
  pub progress_summary: String,
  pub next_session_focus: String,
  pub linked_goal_ids_json: String,
  pub linked_objective_ids_json: String,
  pub treatment_plan_addressed: String,
  pub signed_at: Option<i64>,
  pub updated_at: i64,
}

#[derive(Debug, Serialize)]
pub struct ClientTimelineEvent {
  pub occurred_at: i64,
  pub category: String,
  pub event_type: String,
  pub description: String,
  pub entity_type: String,
  pub entity_id: String,
  pub related_entity: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AuditLog {
  pub id: String,
  pub entity_type: String,
  pub action: String,
  pub entity_id: String,
  pub details: String,
  pub created_at: i64,
}

#[derive(Debug, Serialize)]
pub struct GlobalSearchHit {
  pub kind: String,
  pub id: String,
  pub client_id: String,
  pub title: String,
  pub snippet: String,
  pub source_type: String,
  pub updated_at: Option<i64>,
  pub plan_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateClientPayload {
  pub name: String,
  #[serde(default)]
  pub preferred_name: Option<String>,
  #[serde(default)]
  pub pronouns: Option<String>,
  #[serde(default)]
  pub date_of_birth: Option<String>,
  #[serde(default)]
  pub contact_info: Option<String>,
  #[serde(default)]
  pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateClientPayload {
  pub id: String,
  pub name: String,
  #[serde(default)]
  pub preferred_name: Option<String>,
  #[serde(default)]
  pub pronouns: Option<String>,
  #[serde(default)]
  pub date_of_birth: Option<String>,
  #[serde(default)]
  pub contact_info: Option<String>,
  #[serde(default)]
  pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SaveSessionNotePayload {
  pub client_id: String,
  pub brain_dump: String,
  pub generated_soap_text: String,
  pub note_format: String,
  pub extracted_data_json: String,
  pub note_style: String,
  pub custom_style_instructions: String,
  pub progress_summary: String,
  pub next_session_focus: String,
  pub subjective: String,
  pub objective: String,
  pub assessment: String,
  pub plan: String,
  #[serde(default)]
  pub linked_goal_ids_json: String,
  #[serde(default)]
  pub linked_objective_ids_json: String,
  #[serde(default)]
  pub treatment_plan_addressed: String,
  #[serde(default)]
  pub appointment_id: Option<String>,
}

const SESSION_NOTE_SELECT: &str = "SELECT id, client_id, brain_dump, generated_soap_text, note_format, extracted_data_json, note_style, custom_style_instructions, progress_summary, next_session_focus, subjective, objective, assessment, plan, linked_goal_ids_json, linked_objective_ids_json, treatment_plan_addressed, signed_at, created_at, updated_at, appointment_id FROM session_notes";

fn session_note_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SessionNote> {
  Ok(SessionNote {
    id: row.get(0)?,
    client_id: row.get(1)?,
    brain_dump: row.get(2)?,
    generated_soap_text: row.get(3)?,
    note_format: row.get(4)?,
    extracted_data_json: row.get(5)?,
    note_style: row.get(6)?,
    custom_style_instructions: row.get(7)?,
    progress_summary: row.get(8)?,
    next_session_focus: row.get(9)?,
    subjective: row.get(10)?,
    objective: row.get(11)?,
    assessment: row.get(12)?,
    plan: row.get(13)?,
    linked_goal_ids_json: row.get(14)?,
    linked_objective_ids_json: row.get(15)?,
    treatment_plan_addressed: row.get(16)?,
    signed_at: row.get(17)?,
    created_at: row.get(18)?,
    updated_at: row.get(19)?,
    appointment_id: row.get::<_, Option<String>>(20)?,
  })
}

#[derive(Debug, Deserialize)]
pub struct GenerateSoapPayload {
  pub brain_dump: String,
  pub note_format: Option<String>,
  pub note_id: Option<String>,
  pub note_style: Option<String>,
  pub custom_style_instructions: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RefineSoapPayload {
  pub current_soap_text: String,
  pub mode: String,
  pub note_format: Option<String>,
  pub note_id: Option<String>,
  pub note_style: Option<String>,
  pub custom_style_instructions: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct NextSessionFocusPayload {
  pub plan: String,
  pub extracted_data_json: String,
  pub progress_summary: String,
  pub note_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct TranscribeAudioPayload {
  pub audio_base64: String,
  pub mime_type: Option<String>,
  pub file_name: Option<String>,
  pub note_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct LocalTranscription {
  pub transcript_text: String,
  pub engine: String,
  pub source: String,
}

#[derive(Debug, Serialize)]
pub struct GeneratedSoap {
  pub system_prompt: String,
  pub generation_source: String,
  pub note_format: String,
  pub extracted_data_json: String,
  pub subjective: String,
  pub objective: String,
  pub assessment: String,
  pub plan: String,
  pub full_text: String,
  pub progress_summary: String,
  pub next_session_focus: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ExtractedClinicalData {
  pub symptoms: Vec<String>,
  pub stressors: Vec<String>,
  pub interventions_used: Vec<String>,
  pub functional_impact: Vec<String>,
  pub progress_indicators: Vec<String>,
  /// Relational / interpersonal patterns (e.g. communication, intimacy, feeling misunderstood).
  #[serde(default)]
  pub relational_patterns: Vec<String>,
  /// Cognitive patterns (e.g. negative self-talk, self-blame, core beliefs).
  #[serde(default)]
  pub cognitive_patterns: Vec<String>,
  /// Developmental / family-of-origin themes when grounded in the dump.
  #[serde(default)]
  pub developmental_origins: Vec<String>,
  /// Clinical concepts referenced (e.g. attachment, regulation, trauma responses).
  #[serde(default)]
  pub clinical_concepts_discussed: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct SoapVersion {
  pub id: String,
  pub note_id: String,
  pub generated_soap_text: String,
  pub subjective: String,
  pub objective: String,
  pub assessment: String,
  pub plan: String,
  pub source_action: String,
  pub is_current: bool,
  pub created_at: i64,
  pub note_format: Option<String>,
  pub extracted_data_json: Option<String>,
  pub next_session_focus: Option<String>,
}

/// Ollama `/api/generate` JSON. On failure the API may return 200 with `error` set.
const SOAP_SYSTEM_PROMPT: &str = r#"GOAL:
Generate concise, realistic, clinician-quality documentation from a therapist brain dump.

CORE PRINCIPLES:
- Use the brain dump as the source of truth.
- Do not hallucinate.
- Do not contradict the brain dump.
- Do not over-explain.
- Do not sound academic.
- Do not insert “[unclear]” unless the section has no usable information at all.
- If information is partial, write it generally instead of marking it unclear.

LENGTH:
- Each SOAP section should be 1–3 sentences maximum.
- Prefer concise, signable documentation over long explanations.

SOAP RULES:

Subjective:
- Include client-reported symptoms, stressors, emotional experience, and client perspective.
- Do not include therapist interventions here.

Objective:
- Include what occurred in session:
  psychoeducation, skills practiced, topics discussed, client engagement, insight, responsiveness.
- Use simple verbs:
  “Provided,” “Discussed,” “Practiced,” “Explored,” “Reviewed.”

Assessment:
- Briefly connect symptoms, stressors, functional impact, cognitive patterns, relational patterns, trauma themes, or regulation difficulties when present.
- Never say something was absent if it appears in the brain dump.
- Avoid generic textbook phrasing.

Plan:
- Include specific next steps based only on the note:
  continue, reinforce, practice, monitor, explore, review.
- Keep practical and brief.

STYLE:
- Use natural therapist documentation language.
- Avoid phrases like:
  “developmental trajectory”
  “meaning-making”
  “tailoring interventions”
  “quality bar”
  “when clinically indicated”
- Avoid repeated sentence starters.
- Avoid bullet points unless the selected format specifically needs them.

QUALITY CHECK BEFORE RETURNING:
- Remove duplicate words or broken words.
- Remove “[unclear]” unless absolutely necessary.
- Make sure each section directly reflects the brain dump.
- Make sure the note could reasonably be signed after quick review.

EXAMPLE INPUT:
expressed increased anxiety
racing thoughts and negative self talk
work has been overwhelming
feeling burnt out
financial stressors
started working on a budget plan
trying self-care but not enough time
discussed nervous system response to anxiety
educated about vagus nerve exercises
worked on habit stacking and task breakdown
discussed small 5 min self-care practices

EXAMPLE OUTPUT:

Subjective:
Client reported increased anxiety, racing thoughts, and negative self-talk. They described feeling overwhelmed and burnt out due to work demands and financial stressors. Client shared they have started working on a budget and are attempting to incorporate self-care, though time remains a barrier.

Objective:
Provided psychoeducation on the nervous system response to anxiety and introduced vagus nerve regulation strategies. Practiced habit stacking and task breakdown to support work-related organization and brief self-care.

Assessment:
Anxiety symptoms appear related to current work and financial stressors, with negative self-talk contributing to burnout. Client is beginning to engage in coping strategies but continues to struggle with consistency due to time constraints.

Plan:
Continue reinforcing nervous system regulation, habit stacking, and task breakdown strategies. Encourage brief, realistic self-care practices and monitor anxiety symptoms, burnout, and financial stressors next session."#;

/// Step 1: model returns only JSON matching this shape (snake_case keys).
const THEME_EXTRACTION_PROMPT: &str = r#"You are a senior licensed mental health clinician. Read the therapist brain dump and extract thematic structure for downstream charting.

Output ONLY a single JSON object (no markdown fences, no commentary) with exactly these keys and string array values:
{
  "symptoms": [],
  "stressors": [],
  "relational_patterns": [],
  "cognitive_patterns": [],
  "developmental_origins": [],
  "clinical_concepts_discussed": [],
  "interventions_used": []
}

Definitions:
- symptoms: reported symptoms, mood states, somatic experiences, functional complaints.
- stressors: external pressures, situational demands, life events, environmental triggers.
- relational_patterns: interpersonal dynamics, communication, intimacy, conflict, feeling misunderstood.
- cognitive_patterns: self-talk, beliefs, rumination, cognitive distortions, how the client frames experience.
- developmental_origins: childhood, family-of-origin, early learning—only if clearly implied in the dump.
- clinical_concepts_discussed: frameworks or concepts named or clearly used (attachment, nervous system, trauma response, etc.).
- interventions_used: what the therapist did (psychoeducation, skills, exercises, processing, etc.).

Rules:
- Short distilled phrases (about 2–10 words each), not full sentences.
- Ground every item in the brain dump; use empty arrays when unsupported.
- Deduplicate; do not invent diagnoses, trauma, medications, or session events.
- If unsure, omit rather than guess."#;

/// Appended to the generation prompt after themes + brain dump (Step 2).
const SOAP_SYNTHESIS_FROM_THEMES: &str = r#"## Draft from themes + brain dump

Inputs: (1) JSON themes, (2) heuristic markers, (3) original brain dump. Facts come only from the brain dump; themes reduce omissions—never invent detail.

Write the full note in a fast, signable therapist voice per the system prompt.

Subjective: 1–3 short sentences; client report only.

Objective: 1–3 short sentences; only what was done or introduced; prefer “Provided psychoeducation on…”, “Introduced…”, “Practiced…” when accurate.

Assessment: 1–2 sentences max; direct symptoms → stressors link when supported; no abstract interpretation.

Plan: 1–3 short sentences; continue / reinforce / monitor in plain language; no conceptual filler.

Before you output: fix typos, duplicate words, and broken fragments.

Output only the note: plain headings (each on its own line ending with a colon, e.g. Subjective:), then the body. No markdown headers, no commentary about the note."#;

#[derive(Debug, Deserialize, Default)]
struct AiClinicalThemes {
  #[serde(default)]
  symptoms: Vec<String>,
  #[serde(default)]
  stressors: Vec<String>,
  #[serde(default)]
  relational_patterns: Vec<String>,
  #[serde(default)]
  cognitive_patterns: Vec<String>,
  #[serde(default)]
  developmental_origins: Vec<String>,
  #[serde(default)]
  clinical_concepts_discussed: Vec<String>,
  #[serde(default)]
  interventions_used: Vec<String>,
}

fn strip_json_code_fence(raw: &str) -> String {
  let s = raw.trim();
  if let Some(rest) = s.strip_prefix("```") {
    let mut t = rest
      .trim_start_matches("json")
      .trim_start_matches("JSON")
      .trim();
    if let Some(idx) = t.rfind("```") {
      t = t[..idx].trim();
    }
    return t.to_string();
  }
  s.to_string()
}

fn trim_nonempty_strings(items: Vec<String>) -> Vec<String> {
  items
    .into_iter()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
    .take(16)
    .collect()
}

/// Merges model theme JSON into `base` when parse succeeds. Per-field: replace with AI list only if non-empty after trim.
fn merge_ai_themes_json(raw: &str, base: &mut ExtractedClinicalData) -> bool {
  let cleaned = strip_json_code_fence(raw);
  let Ok(t) = serde_json::from_str::<AiClinicalThemes>(&cleaned) else {
    return false;
  };
  let ts = trim_nonempty_strings(t.symptoms);
  if !ts.is_empty() {
    base.symptoms = ts;
  }
  let ts = trim_nonempty_strings(t.stressors);
  if !ts.is_empty() {
    base.stressors = ts;
  }
  let ts = trim_nonempty_strings(t.relational_patterns);
  if !ts.is_empty() {
    base.relational_patterns = ts;
  }
  let ts = trim_nonempty_strings(t.cognitive_patterns);
  if !ts.is_empty() {
    base.cognitive_patterns = ts;
  }
  let ts = trim_nonempty_strings(t.developmental_origins);
  if !ts.is_empty() {
    base.developmental_origins = ts;
  }
  let ts = trim_nonempty_strings(t.clinical_concepts_discussed);
  if !ts.is_empty() {
    base.clinical_concepts_discussed = ts;
  }
  let ts = trim_nonempty_strings(t.interventions_used);
  if !ts.is_empty() {
    base.interventions_used = ts;
  }
  true
}

fn capitalize_sentence_fragment(s: &str) -> String {
  let t = s.trim();
  if t.is_empty() {
    return String::new();
  }
  let mut it = t.chars();
  let Some(first) = it.next() else {
    return String::new();
  };
  format!("{}{}", first.to_uppercase().collect::<String>(), it.as_str())
}

fn fallback_generate_soap(system_prompt: String, brain_dump: &str) -> GeneratedSoap {
  let extracted = extract_structured_clinical_data(brain_dump);
  let note_format = "SOAP".to_string();
  let clauses: Vec<&str> = brain_dump
    .split([',', '.', ';', '!', '?'])
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .collect();

  let subjective_parts: Vec<String> = clauses
    .iter()
    .filter(|c| {
      let t = c.to_lowercase();
      t.contains("anx") || t.contains("panic") || t.contains("stress") || t.contains("overwhelm")
    })
    .map(|c| (*c).to_string())
    .collect();
  let objective_parts: Vec<String> = clauses
    .iter()
    .filter(|c| {
      let t = c.to_lowercase();
      t.contains("discuss") || t.contains("worked on") || t.contains("practice") || t.contains("exercise")
    })
    .map(|c| (*c).to_string())
    .collect();

  let subjective = if subjective_parts.is_empty() {
    String::new()
  } else {
    let first = capitalize_sentence_fragment(subjective_parts.first().map(String::as_str).unwrap_or(""));
    let more: Vec<String> = subjective_parts
      .iter()
      .skip(1)
      .map(|s| capitalize_sentence_fragment(s))
      .filter(|s| !s.is_empty())
      .take(2)
      .collect();
    if more.is_empty() {
      format!("They described {}.", first)
    } else {
      format!(
        "They described {}, with related concerns around {}.",
        first,
        more.join(" and ")
      )
    }
  };
  let objective = if objective_parts.is_empty() {
    String::new()
  } else {
    let merged = objective_parts
      .iter()
      .take(3)
      .map(|s| capitalize_sentence_fragment(s))
      .filter(|s| !s.is_empty())
      .collect::<Vec<_>>()
      .join(" and ");
    format!("The session addressed {}.", merged)
  };
  let assessment = if subjective_parts.is_empty() && objective_parts.is_empty() {
    String::new()
  } else {
    "Symptom and stressor content described above appears intertwined with day-to-day strain; session engagement supports continued structured skill practice when clinically indicated.".to_string()
  };
  let plan = if objective_parts.is_empty() {
    String::new()
  } else {
    "Continue today’s practice emphasis; reinforce coping and regulation skills between sessions, and reassess symptom intensity and strategy use next visit.".to_string()
  };

  let full_text = format!(
    "Subjective:\n{}\n\nObjective:\n{}\n\nAssessment:\n{}\n\nPlan:\n{}",
    subjective, objective, assessment, plan
  );

  GeneratedSoap {
    system_prompt,
    generation_source: "fallback-local-heuristic".to_string(),
    note_format,
    extracted_data_json: serde_json::to_string(&extracted).unwrap_or_else(|_| "{}".to_string()),
    subjective,
    objective,
    assessment,
    plan,
    full_text,
    progress_summary: String::new(),
    next_session_focus: String::new(),
  }
}

fn parse_soap_sections(system_prompt: String, raw_text: &str, note_format: &str) -> GeneratedSoap {
  let extracted = extract_structured_clinical_data(raw_text);
  let mut subjective = String::new();
  let mut objective = String::new();
  let mut assessment = String::new();
  let mut plan = String::new();
  let mut current = "";

  for line in raw_text.lines() {
    let trimmed = line.trim();
    if trimmed.is_empty() {
      continue;
    }
    let normalized = strip_markdown_heading_noise(trimmed);
    if normalized.is_empty() {
      continue;
    }
    let lower = normalized.to_lowercase();
    let mut matched_section: Option<&str> = None;
    let mut inline_rest: &str = "";
    for (pat, key) in [
      ("subjective:", "subjective"),
      ("objective:", "objective"),
      ("assessment:", "assessment"),
      ("plan:", "plan"),
    ] {
      if lower.starts_with(pat) {
        matched_section = Some(key);
        inline_rest = normalized[pat.len()..].trim();
        break;
      }
    }
    if matched_section.is_none() {
      for (word, key) in [
        ("subjective", "subjective"),
        ("objective", "objective"),
        ("assessment", "assessment"),
        ("plan", "plan"),
      ] {
        if lower == word {
          matched_section = Some(key);
          inline_rest = "";
          break;
        }
      }
    }
    if let Some(key) = matched_section {
      current = key;
      let target = match key {
        "subjective" => &mut subjective,
        "objective" => &mut objective,
        "assessment" => &mut assessment,
        "plan" => &mut plan,
        _ => continue,
      };
      if !inline_rest.is_empty() {
        if !target.is_empty() {
          target.push(' ');
        }
        target.push_str(inline_rest);
      }
      continue;
    }

    match current {
      "subjective" => {
        if !subjective.is_empty() {
          subjective.push(' ');
        }
        subjective.push_str(trimmed);
      }
      "objective" => {
        if !objective.is_empty() {
          objective.push(' ');
        }
        objective.push_str(trimmed);
      }
      "assessment" => {
        if !assessment.is_empty() {
          assessment.push(' ');
        }
        assessment.push_str(trimmed);
      }
      "plan" => {
        if !plan.is_empty() {
          plan.push(' ');
        }
        plan.push_str(trimmed);
      }
      _ => {}
    }
  }

  let safe = |value: String, default_text: &str| {
    if value.trim().is_empty() {
      default_text.to_string()
    } else {
      value.trim().to_string()
    }
  };

  let mut subjective = safe(subjective, "");
  let mut objective = safe(objective, "");
  let mut assessment = safe(assessment, "");
  let mut plan = safe(plan, "");

  if subjective.is_empty()
    && objective.is_empty()
    && assessment.is_empty()
    && plan.is_empty()
  {
    let blob = raw_text.trim();
    if blob.len() > 40 {
      subjective = blob.chars().take(12_000).collect::<String>();
      objective =
        "The model returned text without recognizable SOAP section headings. Edit this draft or regenerate."
          .to_string();
      assessment = String::new();
      plan = String::new();
    }
  }

  let full_text = format!(
    "Subjective:\n{}\n\nObjective:\n{}\n\nAssessment:\n{}\n\nPlan:\n{}",
    subjective, objective, assessment, plan
  );

  GeneratedSoap {
    system_prompt,
    generation_source: "local-ollama".to_string(),
    note_format: note_format.to_string(),
    extracted_data_json: serde_json::to_string(&extracted).unwrap_or_else(|_| "{}".to_string()),
    subjective,
    objective,
    assessment,
    plan,
    full_text,
    progress_summary: String::new(),
    next_session_focus: String::new(),
  }
}

fn extract_structured_clinical_data(brain_dump: &str) -> ExtractedClinicalData {
  let chunks: Vec<String> = brain_dump
    .split([',', '.', ';', '\n'])
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .map(ToOwned::to_owned)
    .collect();

  let mut symptoms = Vec::new();
  let mut stressors = Vec::new();
  let mut interventions_used = Vec::new();
  let mut functional_impact = Vec::new();
  let mut progress_indicators = Vec::new();

  for item in chunks {
    let lower = item.to_lowercase();
    if lower.contains("anx")
      || lower.contains("panic")
      || lower.contains("depress")
      || lower.contains("sleep")
      || lower.contains("overwhelm")
      || lower.contains("stress")
    {
      symptoms.push(item.clone());
    }
    if lower.contains("work")
      || lower.contains("family")
      || lower.contains("relationship")
      || lower.contains("school")
      || lower.contains("financ")
      || lower.contains("workload")
    {
      stressors.push(item.clone());
    }
    if lower.contains("discuss")
      || lower.contains("practice")
      || lower.contains("worked on")
      || lower.contains("psychoeducation")
      || lower.contains("grounding")
      || lower.contains("exercise")
      || lower.contains("regulation")
      || lower.contains("tracking")
    {
      interventions_used.push(item.clone());
    }
    if lower.contains("impact")
      || lower.contains("function")
      || lower.contains("work")
      || lower.contains("daily")
      || lower.contains("struggl")
    {
      functional_impact.push(item.clone());
    }
    if lower.contains("insight")
      || lower.contains("improv")
      || lower.contains("progress")
      || lower.contains("engag")
      || lower.contains("consistent")
      || lower.contains("building")
    {
      progress_indicators.push(item);
    }
  }

  ExtractedClinicalData {
    symptoms,
    stressors,
    interventions_used,
    functional_impact,
    progress_indicators,
    relational_patterns: vec![],
    cognitive_patterns: vec![],
    developmental_origins: vec![],
    clinical_concepts_discussed: vec![],
  }
}

fn concise_or_unclear(values: &[String]) -> String {
  if values.is_empty() {
    String::new()
  } else {
    values
      .iter()
      .take(3)
      .map(|v| v.trim())
      .filter(|v| !v.is_empty())
      .collect::<Vec<_>>()
      .join(". ")
      + "."
  }
}

fn build_format_note_text(note_format: &str, data: &ExtractedClinicalData) -> String {
  let symptoms = concise_or_unclear(&data.symptoms);
  let stressors = concise_or_unclear(&data.stressors);
  let interventions = concise_or_unclear(&data.interventions_used);
  let impact = concise_or_unclear(&data.functional_impact);
  let progress = concise_or_unclear(&data.progress_indicators);

  match note_format {
    "DAP" => format!(
      "Data:\n{}\n{}\n{}\n\nAssessment:\n{}\n{}\n\nPlan:\n{} {}",
      symptoms, stressors, interventions, impact, progress, interventions, "Continue clinically indicated follow-up."
    ),
    "BIRP" => format!(
      "Behavior:\n{}\n{}\n\nIntervention:\n{}\n\nResponse:\n{}\n\nPlan:\n{}",
      symptoms, stressors, interventions, progress, "Continue interventions and monitor symptom impact."
    ),
    "GIRP" => format!(
      "Goal:\n{}\n\nIntervention:\n{}\n\nResponse:\n{}\n\nPlan:\n{}",
      if stressors.trim().is_empty() { symptoms.clone() } else { stressors.clone() },
      interventions,
      progress,
      "Continue current treatment focus and reinforce coping implementation."
    ),
    "SIRP" => format!(
      "Situation:\n{}\n{}\n\nIntervention:\n{}\n\nResponse:\n{}\n\nPlan:\n{}",
      symptoms, stressors, interventions, progress, "Continue session-supported interventions and monitor functioning."
    ),
    "Freeform Clinical Note" => format!(
      "Presenting concerns included {} Contextual stressors centered on {}. Session interventions emphasized {}. Functional impact was noted around {}. Engagement and change indicators included {}.",
      symptoms, stressors, interventions, impact, progress
    ),
    _ => format!(
      "Subjective:\n{}\n{}\n\nObjective:\n{}\n\nAssessment:\n{}\n{}\n\nPlan:\n{} {}",
      symptoms, stressors, interventions, impact, progress, interventions, "Continue next-session follow-up."
    ),
  }
}

fn headings_list(note_format: &str) -> Vec<&'static str> {
  match note_format {
    "Freeform Clinical Note" => vec![],
    "DAP" => vec!["Data", "Assessment", "Plan"],
    "BIRP" => vec!["Behavior", "Intervention", "Response", "Plan"],
    "GIRP" => vec!["Goal", "Intervention", "Response", "Plan"],
    "SIRP" => vec!["Situation", "Intervention", "Response", "Plan"],
    _ => vec!["Subjective", "Objective", "Assessment", "Plan"],
  }
}

/// Strip markdown noise so lines like `### **Data:**` match `data:` parsing.
fn strip_markdown_heading_noise(line: &str) -> &str {
  let mut s = line.trim();
  loop {
    let before = s;
    s = s.trim_start_matches('#').trim_start();
    s = s
      .trim_start_matches(|c: char| c == '*' || c == '_')
      .trim_start();
    s = s
      .trim_end_matches(|c: char| c == '*' || c == '_')
      .trim_end();
    if s == before {
      break;
    }
  }
  s.trim()
}

fn parse_heading_sections(raw_text: &str, headings: &[&str]) -> Vec<String> {
  let mut out: Vec<String> = headings.iter().map(|_| String::new()).collect();
  let mut current: Option<usize> = None;
  for line in raw_text.lines() {
    let trimmed = line.trim();
    if trimmed.is_empty() {
      continue;
    }
    let normalized = strip_markdown_heading_noise(trimmed);
    if normalized.is_empty() {
      continue;
    }
    let lower = normalized.to_lowercase();
    let mut matched: Option<usize> = None;
    for (i, h) in headings.iter().enumerate() {
      let prefix = format!("{}:", h.to_lowercase());
      if lower.starts_with(&prefix) {
        matched = Some(i);
        let rest = normalized[prefix.len()..].trim();
        if !rest.is_empty() {
          if !out[i].is_empty() {
            out[i].push(' ');
          }
          out[i].push_str(rest);
        }
        break;
      }
    }
    if let Some(i) = matched {
      current = Some(i);
      continue;
    }
    if let Some(i) = current {
      if !out[i].is_empty() {
        out[i].push(' ');
      }
      out[i].push_str(trimmed);
    }
  }
  out
}

fn parsed_sections_complete(values: &[String], headings: &[&str]) -> bool {
  !headings.is_empty()
    && headings.len() == values.len()
    && values.iter().all(|s| !s.trim().is_empty())
}

fn rebuild_formatted_note(headings: &[&str], values: &[String]) -> String {
  headings
    .iter()
    .enumerate()
    .map(|(i, h)| {
      let body = values.get(i).map(|s| s.trim()).unwrap_or("");
      format!("{h}:\n{body}")
    })
    .collect::<Vec<_>>()
    .join("\n\n")
}

fn map_format_sections_to_soap(note_format: &str, v: &[String]) -> (String, String, String, String) {
  let g = |i: usize| -> String {
    v.get(i)
      .map(|s| s.trim().to_string())
      .unwrap_or_default()
  };
  match note_format {
    "DAP" => (g(0), String::new(), g(1), g(2)),
    "BIRP" | "GIRP" | "SIRP" => (g(0), g(1), g(2), g(3)),
    _ => (g(0), g(1), g(2), g(3)),
  }
}

fn compose_style_extension(style: Option<&str>, custom: Option<&str>) -> String {
  let style_key = style
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .unwrap_or("Balanced");
  let block = match style_key {
    "Concise" => "Writing style: CONCISE — Prefer 1–2 sentences per section; shortest plain sentences; strip filler. Facts unchanged.",
    "Detailed" => "Writing style: DETAILED — Still cap at 3 sentences per section (Assessment 2); add only a few concrete phrases the dump clearly supports. Never invent detail.",
    _ => "Writing style: BALANCED — Natural therapist charting; 1–3 sentences per section (Assessment 2); short sentences; signable tone.",
  };
  let mut out = block.to_string();
  if let Some(c) = custom {
    let t = c.trim();
    if !t.is_empty() {
      out.push_str("\n\nAdditional clinician style instructions:\n");
      out.push_str(t);
    }
  }
  out
}

fn refinement_mode_instruction(mode: &str) -> &'static str {
  match mode {
    "regenerate" => "Rewrite with the same headings: keep every fact; add nothing new. Enforce 1–3 sentences per section (Assessment 1–2), short natural sentences, plain clinical voice, no jargon filler, no meta text. Merge overlap; fix typos and duplicate words.",
    "concise" => "Shorten aggressively: same facts and headings; aim for 1–2 sentences per section; remove filler, academic phrasing, and boilerplate; fix typos and broken fragments; no new content.",
    "clinical" => "Tighten to polished but still brief chart diction; facts identical; 1–3 sentences per section (Assessment 2); remove academic tone, jargon, and meta commentary; clean grammar.",
    _ => "Improve clarity and brevity; preserve all facts; 1–3 sentences per section (Assessment 2); fix typos and duplicates; no meta commentary.",
  }
}

fn parse_non_soap_generated(
  system_prompt: String,
  raw_text: &str,
  note_format: &str,
  generation_source: &str,
) -> GeneratedSoap {
  let headings = headings_list(note_format);
  let parsed = parse_heading_sections(raw_text, &headings);
  let complete = parsed_sections_complete(&parsed, &headings);
  let (subjective, objective, assessment, plan) = map_format_sections_to_soap(note_format, &parsed);
  let full_text = if complete {
    rebuild_formatted_note(&headings, &parsed)
  } else {
    raw_text.trim().to_string()
  };
  let extracted_data_json =
    serde_json::to_string(&extract_structured_clinical_data(raw_text)).unwrap_or_else(|_| "{}".to_string());
  GeneratedSoap {
    system_prompt,
    generation_source: generation_source.to_string(),
    note_format: note_format.to_string(),
    extracted_data_json,
    subjective,
    objective,
    assessment,
    plan,
    full_text,
    progress_summary: String::new(),
    next_session_focus: String::new(),
  }
}

fn parse_freeform_generated(
  system_prompt: String,
  raw_text: &str,
  generation_source: &str,
) -> GeneratedSoap {
  let extracted_data_json =
    serde_json::to_string(&extract_structured_clinical_data(raw_text)).unwrap_or_else(|_| "{}".to_string());
  GeneratedSoap {
    system_prompt,
    generation_source: generation_source.to_string(),
    note_format: "Freeform Clinical Note".to_string(),
    extracted_data_json,
    subjective: String::new(),
    objective: String::new(),
    assessment: String::new(),
    plan: String::new(),
    full_text: raw_text.trim().to_string(),
    progress_summary: String::new(),
    next_session_focus: String::new(),
  }
}

fn fallback_generate_clinical(
  system_prompt: String,
  brain_dump: &str,
  note_format: &str,
) -> GeneratedSoap {
  if note_format == "SOAP" {
    return fallback_generate_soap(system_prompt, brain_dump);
  }
  if note_format == "Freeform Clinical Note" {
    let extracted = extract_structured_clinical_data(brain_dump);
    let extracted_json =
      serde_json::to_string(&extracted).unwrap_or_else(|_| "{}".to_string());
    let full_text = build_format_note_text(note_format, &extracted);
    return GeneratedSoap {
      system_prompt,
      generation_source: "fallback-local-heuristic".to_string(),
      note_format: note_format.to_string(),
      extracted_data_json: extracted_json,
      subjective: String::new(),
      objective: String::new(),
      assessment: String::new(),
      plan: String::new(),
      full_text,
      progress_summary: String::new(),
      next_session_focus: String::new(),
    };
  }
  let extracted = extract_structured_clinical_data(brain_dump);
  let extracted_json =
    serde_json::to_string(&extracted).unwrap_or_else(|_| "{}".to_string());
  let full_text = build_format_note_text(note_format, &extracted);
  let headings = headings_list(note_format);
  let parsed = parse_heading_sections(&full_text, &headings);
  let (subjective, objective, assessment, plan) = map_format_sections_to_soap(note_format, &parsed);
  GeneratedSoap {
    system_prompt,
    generation_source: "fallback-local-heuristic".to_string(),
    note_format: note_format.to_string(),
    extracted_data_json: extracted_json,
    subjective,
    objective,
    assessment,
    plan,
    full_text,
    progress_summary: String::new(),
    next_session_focus: String::new(),
  }
}

fn normalized_phrases(items: &[String]) -> HashSet<String> {
  items
    .iter()
    .map(|s| s.trim().to_lowercase())
    .filter(|s| !s.is_empty())
    .collect()
}

fn summarize_vec_delta(label: &str, prev: &[String], curr: &[String]) -> Option<String> {
  let p = normalized_phrases(prev);
  let c = normalized_phrases(curr);
  let added: Vec<String> = c.difference(&p).cloned().collect();
  let removed: Vec<String> = p.difference(&c).cloned().collect();
  if added.is_empty() && removed.is_empty() {
    return None;
  }
  let mut parts: Vec<String> = vec![];
  if !added.is_empty() {
    parts.push(format!("new or expanded markers: {}", added.join("; ")));
  }
  if !removed.is_empty() {
    parts.push(format!("markers no longer present: {}", removed.join("; ")));
  }
  Some(format!("{label}: {}", parts.join(" ")))
}

fn build_progress_summary_text(prev: &ExtractedClinicalData, curr: &ExtractedClinicalData) -> String {
  let mut lines: Vec<String> = vec![];
  if let Some(s) = summarize_vec_delta("Symptoms", &prev.symptoms, &curr.symptoms) {
    lines.push(s);
  }
  if let Some(s) = summarize_vec_delta(
    "Functional impact",
    &prev.functional_impact,
    &curr.functional_impact,
  ) {
    lines.push(s);
  }
  if let Some(s) = summarize_vec_delta(
    "Progress / engagement",
    &prev.progress_indicators,
    &curr.progress_indicators,
  ) {
    lines.push(s);
  }
  if lines.len() < 4 {
    if let Some(s) = summarize_vec_delta("Stressors", &prev.stressors, &curr.stressors) {
      lines.push(s);
    }
  }
  lines.truncate(4);
  if lines.is_empty() {
    "No material shifts in extracted symptom, function, or progress markers compared with the prior snapshot."
      .to_string()
  } else {
    lines
      .into_iter()
      .map(|l| format!("• {l}"))
      .collect::<Vec<_>>()
      .join("\n")
  }
}

fn get_prior_extracted_json(conn: &Connection, note_id: &str) -> Option<String> {
  let from_version: Option<String> = conn
    .query_row(
      "SELECT extracted_data_json FROM soap_note_versions
       WHERE note_id = ?1
         AND extracted_data_json IS NOT NULL
         AND length(trim(extracted_data_json)) > 2
         AND trim(extracted_data_json) != '{}'
       ORDER BY created_at DESC
       LIMIT 1",
      params![note_id],
      |row| row.get(0),
    )
    .optional()
    .ok()
    .flatten();

  if let Some(s) = from_version {
    return Some(s);
  }

  conn
    .query_row(
      "SELECT extracted_data_json FROM session_notes WHERE id = ?1",
      params![note_id],
      |row| row.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
    .filter(|s| {
      let t = s.trim();
      t.len() > 2 && t != "{}"
    })
}

fn compute_progress_summary_for_generate(
  conn: &Connection,
  note_id: Option<&String>,
  current_extracted_json: &str,
) -> String {
  let Some(nid) = note_id else {
    return String::new();
  };
  let Some(prior_raw) = get_prior_extracted_json(conn, nid.as_str()) else {
    return String::new();
  };
  if prior_raw.trim() == current_extracted_json.trim() {
    return String::new();
  }
  let Ok(prev) = serde_json::from_str::<ExtractedClinicalData>(&prior_raw) else {
    return String::new();
  };
  let Ok(curr) = serde_json::from_str::<ExtractedClinicalData>(current_extracted_json) else {
    return String::new();
  };
  build_progress_summary_text(&prev, &curr)
}

const NO_NEXT_SESSION_FOCUS_FALLBACK: &str =
  "No clear next-session focus identified from current note.";

fn is_unclear_marker(s: &str) -> bool {
  let t = s.trim();
  t.is_empty() || t.eq_ignore_ascii_case("[unclear]")
}

fn truncate_words(s: &str, max_words: usize) -> String {
  s.split_whitespace()
    .take(max_words)
    .collect::<Vec<_>>()
    .join(" ")
}

fn plan_focus_clauses(plan: &str) -> Vec<String> {
  if is_unclear_marker(plan) {
    return vec![];
  }
  plan
    .split('.')
    .map(str::trim)
    .filter(|s| s.len() > 14 && s.len() < 240)
    .map(|s| s.to_string())
    .take(2)
    .collect()
}

fn progress_summary_focus_lines(progress_summary: &str) -> Vec<String> {
  let mut out = Vec::new();
  for line in progress_summary.lines() {
    let s = line.trim().trim_start_matches('•').trim();
    if s.len() < 14 || s.len() > 240 {
      continue;
    }
    let sl = s.to_lowercase();
    if sl.contains("new or expanded markers") || sl.contains("markers no longer present") {
      continue;
    }
    if sl.contains("no material shifts in extracted") {
      continue;
    }
    out.push(s.to_string());
    if out.len() >= 2 {
      break;
    }
  }
  out
}

fn push_focus_item(items: &mut Vec<String>, seen: &mut HashSet<String>, raw: String) {
  let t = raw.trim().trim_end_matches('.').trim().to_string();
  if t.len() < 10 {
    return;
  }
  let key = t.to_lowercase();
  if seen.contains(&key) {
    return;
  }
  seen.insert(key);
  items.push(format!("{t}."));
}

fn build_next_session_focus(
  extracted: &ExtractedClinicalData,
  progress_summary: &str,
  plan_plain: &str,
) -> String {
  let mut items: Vec<String> = Vec::new();
  let mut seen: HashSet<String> = HashSet::new();

  for c in plan_focus_clauses(plan_plain) {
    if items.len() >= 2 {
      break;
    }
    let lower = c.to_lowercase();
    let line = if lower.starts_with("continue")
      || lower.starts_with("review")
      || lower.starts_with("monitor")
      || lower.starts_with("reinforce")
      || lower.starts_with("follow")
    {
      c
    } else {
      format!(
        "Continue work aligned with the plan direction: {}",
        truncate_words(&c, 20)
      )
    };
    push_focus_item(&mut items, &mut seen, line);
  }

  for p in progress_summary_focus_lines(progress_summary) {
    if items.len() >= 4 {
      break;
    }
    push_focus_item(&mut items, &mut seen, p);
  }

  for x in extracted.interventions_used.iter() {
    if items.len() >= 4 {
      break;
    }
    if is_unclear_marker(x) {
      continue;
    }
    let t = truncate_words(x.trim(), 14);
    if t.len() > 4 {
      push_focus_item(
        &mut items,
        &mut seen,
        format!("Continue practice related to {}", t),
      );
    }
  }

  for x in extracted.progress_indicators.iter() {
    if items.len() >= 4 {
      break;
    }
    if is_unclear_marker(x) {
      continue;
    }
    let t = truncate_words(x.trim(), 12);
    if t.len() > 4 {
      push_focus_item(
        &mut items,
        &mut seen,
        format!("Support ongoing work related to {}", t),
      );
    }
  }

  for x in extracted.symptoms.iter().take(1) {
    if items.len() >= 4 {
      break;
    }
    if is_unclear_marker(x) {
      continue;
    }
    let t = truncate_words(x.trim(), 10);
    if t.len() > 4 {
      push_focus_item(
        &mut items,
        &mut seen,
        format!("Explore client-reported experience related to {}", t),
      );
    }
  }

  for x in extracted.stressors.iter().take(1) {
    if items.len() >= 4 {
      break;
    }
    if is_unclear_marker(x) {
      continue;
    }
    let t = truncate_words(x.trim(), 10);
    if t.len() > 4 {
      push_focus_item(
        &mut items,
        &mut seen,
        format!(
          "Continue exploring contextual factors the client linked to {}",
          t
        ),
      );
    }
  }

  for x in extracted.functional_impact.iter().take(1) {
    if items.len() >= 4 {
      break;
    }
    if is_unclear_marker(x) {
      continue;
    }
    let t = truncate_words(x.trim(), 12);
    if t.len() > 4 {
      push_focus_item(
        &mut items,
        &mut seen,
        format!(
          "Review day-to-day functioning themes the client described around {}",
          t
        ),
      );
    }
  }

  items.truncate(4);

  if items.is_empty() {
    return NO_NEXT_SESSION_FOCUS_FALLBACK.to_string();
  }

  items
    .into_iter()
    .map(|s| {
      let line = s.trim_end_matches('.').trim().to_string();
      format!("- {line}.")
    })
    .collect::<Vec<_>>()
    .join("\n")
}

#[tauri::command]
pub fn extract_clinical_data(brain_dump: String) -> Result<ExtractedClinicalData, String> {
  let trimmed = brain_dump.trim();
  if trimmed.is_empty() {
    return Err("brain dump is empty".to_owned());
  }
  Ok(extract_structured_clinical_data(trimmed))
}

#[derive(Debug, Serialize)]
pub struct DbInfo {
  pub db_path: String,
  pub db_exists: bool,
  pub db_size_bytes: u64,
  pub backup_dir: String,
}

#[derive(Debug, Serialize)]
pub struct BackupFileInfo {
  pub file_name: String,
  pub file_path: String,
  pub size_bytes: u64,
  pub modified_at_unix: i64,
}

#[derive(Debug, Deserialize)]
pub struct RestoreBackupPayload {
  pub backup_path: String,
}

pub(crate) fn now_unix() -> i64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_secs() as i64)
    .unwrap_or(0)
}

pub(crate) fn open_conn(db_path: &Path) -> Result<Connection, String> {
  let conn = Connection::open(db_path).map_err(|e| format!("failed to open db: {e}"))?;
  conn
    .execute("PRAGMA foreign_keys = ON", [])
    .map_err(|e| format!("failed to enforce foreign keys: {e}"))?;
  Ok(conn)
}

fn table_has_column(conn: &Connection, table: &str, column: &str) -> Result<bool, String> {
  let pragma = format!("PRAGMA table_info({table})");
  let mut stmt = conn
    .prepare(&pragma)
    .map_err(|e| format!("failed to inspect table {table}: {e}"))?;
  let rows = stmt
    .query_map([], |row| row.get::<_, String>(1))
    .map_err(|e| format!("failed to read table info for {table}: {e}"))?;
  let mut found = false;
  for col in rows {
    let col_name = col.map_err(|e| format!("failed to parse table info for {table}: {e}"))?;
    if col_name == column {
      found = true;
      break;
    }
  }
  Ok(found)
}

pub(crate) fn append_audit_log(
  conn: &Connection,
  entity_type: &str,
  action: &str,
  entity_id: &str,
  details: &str,
) -> Result<(), String> {
  let id = Uuid::new_v4().to_string();
  conn
    .execute(
      "INSERT INTO audit_logs (id, entity_type, action, entity_id, details, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
      params![id, entity_type, action, entity_id, details, now_unix()],
    )
    .map_err(|e| format!("failed to write audit log: {e}"))?;
  Ok(())
}

pub(crate) fn apply_migrations(conn: &Connection) -> Result<(), String> {
  conn
    .execute(
      "CREATE TABLE IF NOT EXISTS schema_migrations (
         version INTEGER PRIMARY KEY,
         applied_at INTEGER NOT NULL
       )",
      [],
    )
    .map_err(|e| format!("failed to create schema_migrations: {e}"))?;

  let v1_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 1",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v1 status: {e}"))?;

  if v1_applied.is_none() {
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS clients (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          pronouns TEXT,
          contact_info TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS session_notes (
          id TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          brain_dump TEXT NOT NULL DEFAULT '',
          generated_soap_text TEXT NOT NULL DEFAULT '',
          note_format TEXT NOT NULL DEFAULT 'SOAP',
          extracted_data_json TEXT NOT NULL DEFAULT '{}',
          subjective TEXT NOT NULL DEFAULT '',
          objective TEXT NOT NULL DEFAULT '',
          assessment TEXT NOT NULL DEFAULT '',
          plan TEXT NOT NULL DEFAULT '',
          signed_at INTEGER,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );

        CREATE TABLE IF NOT EXISTS treatment_plans (
          id TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          goals_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'draft',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          entity_type TEXT NOT NULL,
          action TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS soap_note_versions (
          id TEXT PRIMARY KEY,
          note_id TEXT NOT NULL,
          generated_soap_text TEXT NOT NULL DEFAULT '',
          subjective TEXT NOT NULL DEFAULT '',
          objective TEXT NOT NULL DEFAULT '',
          assessment TEXT NOT NULL DEFAULT '',
          plan TEXT NOT NULL DEFAULT '',
          source_action TEXT NOT NULL DEFAULT 'snapshot',
          is_current INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (note_id) REFERENCES session_notes(id)
        );

        CREATE INDEX IF NOT EXISTS idx_client_active ON clients(updated_at DESC, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_session_notes_client ON session_notes(client_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_soap_versions_note ON soap_note_versions(note_id, created_at DESC);
      ",
      )
      .map_err(|e| format!("failed to apply migration v1 schema: {e}"))?;

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v1: {e}"))?;
  }

  let v2_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 2",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v2 status: {e}"))?;

  if v2_applied.is_none() {
    if !table_has_column(conn, "clients", "deleted_at")? {
      conn
        .execute("ALTER TABLE clients ADD COLUMN deleted_at INTEGER", [])
        .map_err(|e| format!("failed to add clients.deleted_at: {e}"))?;
    }

    if !table_has_column(conn, "session_notes", "deleted_at")? {
      conn
        .execute("ALTER TABLE session_notes ADD COLUMN deleted_at INTEGER", [])
        .map_err(|e| format!("failed to add session_notes.deleted_at: {e}"))?;
    }

    if !table_has_column(conn, "treatment_plans", "deleted_at")? {
      conn
        .execute("ALTER TABLE treatment_plans ADD COLUMN deleted_at INTEGER", [])
        .map_err(|e| format!("failed to add treatment_plans.deleted_at: {e}"))?;
    }

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (2, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v2: {e}"))?;
  }

  let v3_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 3",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v3 status: {e}"))?;

  if v3_applied.is_none() {
    if !table_has_column(conn, "session_notes", "generated_soap_text")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN generated_soap_text TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.generated_soap_text: {e}"))?;
    }

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (3, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v3: {e}"))?;
  }

  let v4_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 4",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v4 status: {e}"))?;

  if v4_applied.is_none() {
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS soap_note_versions (
          id TEXT PRIMARY KEY,
          note_id TEXT NOT NULL,
          generated_soap_text TEXT NOT NULL DEFAULT '',
          subjective TEXT NOT NULL DEFAULT '',
          objective TEXT NOT NULL DEFAULT '',
          assessment TEXT NOT NULL DEFAULT '',
          plan TEXT NOT NULL DEFAULT '',
          source_action TEXT NOT NULL DEFAULT 'snapshot',
          is_current INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (note_id) REFERENCES session_notes(id)
        );
        CREATE INDEX IF NOT EXISTS idx_soap_versions_note ON soap_note_versions(note_id, created_at DESC);
      ",
      )
      .map_err(|e| format!("failed to apply migration v4 schema: {e}"))?;

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (4, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v4: {e}"))?;
  }

  let v5_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 5",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v5 status: {e}"))?;

  if v5_applied.is_none() {
    if !table_has_column(conn, "session_notes", "signed_at")? {
      conn
        .execute("ALTER TABLE session_notes ADD COLUMN signed_at INTEGER", [])
        .map_err(|e| format!("failed to add session_notes.signed_at: {e}"))?;
    }

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (5, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v5: {e}"))?;
  }

  let v6_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 6",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v6 status: {e}"))?;

  if v6_applied.is_none() {
    if !table_has_column(conn, "session_notes", "note_format")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN note_format TEXT NOT NULL DEFAULT 'SOAP'",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.note_format: {e}"))?;
    }
    if !table_has_column(conn, "session_notes", "extracted_data_json")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN extracted_data_json TEXT NOT NULL DEFAULT '{}'",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.extracted_data_json: {e}"))?;
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (6, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v6: {e}"))?;
  }

  let v7_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 7",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v7 status: {e}"))?;

  if v7_applied.is_none() {
    if !table_has_column(conn, "session_notes", "note_style")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN note_style TEXT NOT NULL DEFAULT 'Balanced'",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.note_style: {e}"))?;
    }
    if !table_has_column(conn, "session_notes", "custom_style_instructions")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN custom_style_instructions TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.custom_style_instructions: {e}"))?;
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (7, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v7: {e}"))?;
  }

  let v8_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 8",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v8 status: {e}"))?;

  if v8_applied.is_none() {
    if !table_has_column(conn, "soap_note_versions", "note_format")? {
      conn
        .execute(
          "ALTER TABLE soap_note_versions ADD COLUMN note_format TEXT",
          [],
        )
        .map_err(|e| format!("failed to add soap_note_versions.note_format: {e}"))?;
    }
    if !table_has_column(conn, "soap_note_versions", "extracted_data_json")? {
      conn
        .execute(
          "ALTER TABLE soap_note_versions ADD COLUMN extracted_data_json TEXT",
          [],
        )
        .map_err(|e| format!("failed to add soap_note_versions.extracted_data_json: {e}"))?;
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (8, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v8: {e}"))?;
  }

  let v9_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 9",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v9 status: {e}"))?;

  if v9_applied.is_none() {
    if !table_has_column(conn, "session_notes", "progress_summary")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN progress_summary TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.progress_summary: {e}"))?;
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (9, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v9: {e}"))?;
  }

  let v10_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 10",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v10 status: {e}"))?;

  if v10_applied.is_none() {
    if !table_has_column(conn, "session_notes", "next_session_focus")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN next_session_focus TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.next_session_focus: {e}"))?;
    }
    if !table_has_column(conn, "soap_note_versions", "next_session_focus")? {
      conn
        .execute(
          "ALTER TABLE soap_note_versions ADD COLUMN next_session_focus TEXT",
          [],
        )
        .map_err(|e| format!("failed to add soap_note_versions.next_session_focus: {e}"))?;
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (10, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v10: {e}"))?;
  }

  let v11_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 11",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v11 status: {e}"))?;

  if v11_applied.is_none() {
    if !table_has_column(conn, "treatment_plans", "target_date")? {
      conn
        .execute(
          "ALTER TABLE treatment_plans ADD COLUMN target_date INTEGER",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plans.target_date: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plans", "description")? {
      conn
        .execute(
          "ALTER TABLE treatment_plans ADD COLUMN description TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plans.description: {e}"))?;
    }
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS treatment_plan_goals (
          id TEXT PRIMARY KEY,
          treatment_plan_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active',
          target_date INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (treatment_plan_id) REFERENCES treatment_plans(id)
        );
        CREATE INDEX IF NOT EXISTS idx_tp_goals_plan ON treatment_plan_goals(treatment_plan_id, sort_order, deleted_at);

        CREATE TABLE IF NOT EXISTS treatment_plan_objectives (
          id TEXT PRIMARY KEY,
          goal_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active',
          target_date INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (goal_id) REFERENCES treatment_plan_goals(id)
        );
        CREATE INDEX IF NOT EXISTS idx_tp_objectives_goal ON treatment_plan_objectives(goal_id, sort_order, deleted_at);

        CREATE TABLE IF NOT EXISTS treatment_plan_interventions (
          id TEXT PRIMARY KEY,
          goal_id TEXT NOT NULL,
          objective_id TEXT,
          title TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active',
          target_date INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (goal_id) REFERENCES treatment_plan_goals(id),
          FOREIGN KEY (objective_id) REFERENCES treatment_plan_objectives(id)
        );
        CREATE INDEX IF NOT EXISTS idx_tp_interventions_goal ON treatment_plan_interventions(goal_id, objective_id, sort_order, deleted_at);
      ",
      )
      .map_err(|e| format!("failed to apply migration v11 tables: {e}"))?;
    conn
      .execute(
        "UPDATE treatment_plans SET status = 'active' WHERE status = 'draft'",
        [],
      )
      .ok();
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (11, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v11: {e}"))?;
  }

  let v12_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 12",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v12 status: {e}"))?;

  if v12_applied.is_none() {
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS intake_forms (
          id TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          presenting_concerns TEXT NOT NULL DEFAULT '',
          client_stated_goals TEXT NOT NULL DEFAULT '',
          reason_for_seeking_services TEXT NOT NULL DEFAULT '',
          symptoms_checked_json TEXT NOT NULL DEFAULT '{}',
          symptom_notes TEXT NOT NULL DEFAULT '',
          onset_duration TEXT NOT NULL DEFAULT '',
          frequency_intensity TEXT NOT NULL DEFAULT '',
          functional_impact TEXT NOT NULL DEFAULT '',
          work_school_impact TEXT NOT NULL DEFAULT '',
          relationship_impact TEXT NOT NULL DEFAULT '',
          daily_living_impact TEXT NOT NULL DEFAULT '',
          strengths_protective_factors TEXT NOT NULL DEFAULT '',
          coping_skills TEXT NOT NULL DEFAULT '',
          barriers TEXT NOT NULL DEFAULT '',
          trauma_history_summary TEXT NOT NULL DEFAULT '',
          risk_concerns TEXT NOT NULL DEFAULT '',
          current_medications TEXT NOT NULL DEFAULT '',
          prior_treatment TEXT NOT NULL DEFAULT '',
          diagnosis_or_clinical_focus TEXT NOT NULL DEFAULT '',
          cultural_identity_considerations TEXT NOT NULL DEFAULT '',
          sleep TEXT NOT NULL DEFAULT '',
          appetite TEXT NOT NULL DEFAULT '',
          substance_use TEXT NOT NULL DEFAULT '',
          medical_concerns TEXT NOT NULL DEFAULT '',
          clinician_summary TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_intake_forms_client ON intake_forms(client_id, updated_at DESC, deleted_at);
      ",
      )
      .map_err(|e| format!("failed to apply migration v12 intake_forms: {e}"))?;
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (12, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v12: {e}"))?;
  }

  let v13_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 13",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v13 status: {e}"))?;

  if v13_applied.is_none() {
    if !table_has_column(conn, "treatment_plans", "next_review_date")? {
      conn
        .execute(
          "ALTER TABLE treatment_plans ADD COLUMN next_review_date INTEGER",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plans.next_review_date: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plans", "last_reviewed_at")? {
      conn
        .execute(
          "ALTER TABLE treatment_plans ADD COLUMN last_reviewed_at INTEGER",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plans.last_reviewed_at: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plan_goals", "progress_status")? {
      conn
        .execute(
          "ALTER TABLE treatment_plan_goals ADD COLUMN progress_status TEXT NOT NULL DEFAULT 'not_started'",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plan_goals.progress_status: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plan_goals", "progress_notes")? {
      conn
        .execute(
          "ALTER TABLE treatment_plan_goals ADD COLUMN progress_notes TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plan_goals.progress_notes: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plan_goals", "last_reviewed_at")? {
      conn
        .execute(
          "ALTER TABLE treatment_plan_goals ADD COLUMN last_reviewed_at INTEGER",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plan_goals.last_reviewed_at: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plan_objectives", "progress_status")? {
      conn
        .execute(
          "ALTER TABLE treatment_plan_objectives ADD COLUMN progress_status TEXT NOT NULL DEFAULT 'not_started'",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plan_objectives.progress_status: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plan_objectives", "progress_notes")? {
      conn
        .execute(
          "ALTER TABLE treatment_plan_objectives ADD COLUMN progress_notes TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plan_objectives.progress_notes: {e}"))?;
    }
    if !table_has_column(conn, "treatment_plan_objectives", "last_reviewed_at")? {
      conn
        .execute(
          "ALTER TABLE treatment_plan_objectives ADD COLUMN last_reviewed_at INTEGER",
          [],
        )
        .map_err(|e| format!("failed to add treatment_plan_objectives.last_reviewed_at: {e}"))?;
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (13, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v13: {e}"))?;
  }

  let v14_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 14",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v14 status: {e}"))?;

  if v14_applied.is_none() {
    if !table_has_column(conn, "session_notes", "linked_goal_ids_json")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN linked_goal_ids_json TEXT NOT NULL DEFAULT '[]'",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.linked_goal_ids_json: {e}"))?;
    }
    if !table_has_column(conn, "session_notes", "linked_objective_ids_json")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN linked_objective_ids_json TEXT NOT NULL DEFAULT '[]'",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.linked_objective_ids_json: {e}"))?;
    }
    if !table_has_column(conn, "session_notes", "treatment_plan_addressed")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN treatment_plan_addressed TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.treatment_plan_addressed: {e}"))?;
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (14, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v14: {e}"))?;
  }

  let v15_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 15",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v15 status: {e}"))?;

  if v15_applied.is_none() {
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS appointment_tags (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          color_hex TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS appointments (
          id TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          appointment_type TEXT NOT NULL DEFAULT '',
          start_time INTEGER NOT NULL,
          end_time INTEGER NOT NULL,
          location TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'scheduled',
          color_tag TEXT NOT NULL DEFAULT '',
          memo TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_appointments_range ON appointments(start_time, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_appointments_client ON appointments(client_id, deleted_at);
      ",
      )
      .map_err(|e| format!("failed to apply migration v15 scheduling tables: {e}"))?;
    if !table_has_column(conn, "session_notes", "appointment_id")? {
      conn
        .execute(
          "ALTER TABLE session_notes ADD COLUMN appointment_id TEXT",
          [],
        )
        .map_err(|e| format!("failed to add session_notes.appointment_id: {e}"))?;
    }
    let seed_now = now_unix();
    let tag_count: i64 = conn
      .query_row("SELECT COUNT(*) FROM appointment_tags", [], |r| r.get(0))
      .unwrap_or(0);
    if tag_count == 0 {
      for (tid, name, hex) in [
        ("tag-seed-teal", "Teal", "#5B8FA8"),
        ("tag-seed-sage", "Sage", "#7A9E7E"),
        ("tag-seed-clay", "Clay", "#B08A7A"),
      ] {
        conn
          .execute(
            "INSERT INTO appointment_tags (id, name, color_hex, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![tid, name, hex, seed_now],
          )
          .map_err(|e| format!("seed appointment tags: {e}"))?;
      }
    }
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (15, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v15: {e}"))?;
  }

  let v16_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 16",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v16 status: {e}"))?;

  if v16_applied.is_none() {
    if !table_has_column(conn, "clients", "name")? {
      conn
        .execute(
          "ALTER TABLE clients ADD COLUMN name TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add clients.name: {e}"))?;
    }
    if !table_has_column(conn, "clients", "preferred_name")? {
      conn
        .execute("ALTER TABLE clients ADD COLUMN preferred_name TEXT", [])
        .map_err(|e| format!("failed to add clients.preferred_name: {e}"))?;
    }
    if !table_has_column(conn, "clients", "date_of_birth")? {
      conn
        .execute("ALTER TABLE clients ADD COLUMN date_of_birth TEXT", [])
        .map_err(|e| format!("failed to add clients.date_of_birth: {e}"))?;
    }
    if !table_has_column(conn, "clients", "notes")? {
      conn
        .execute("ALTER TABLE clients ADD COLUMN notes TEXT", [])
        .map_err(|e| format!("failed to add clients.notes: {e}"))?;
    }
    conn
      .execute(
        "UPDATE clients SET name = full_name WHERE TRIM(COALESCE(name, '')) = ''",
        [],
      )
      .map_err(|e| format!("failed to backfill clients.name: {e}"))?;
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (16, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v16: {e}"))?;
  }

  let v17_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 17",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v17 status: {e}"))?;

  if v17_applied.is_none() {
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS clients (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          full_name TEXT NOT NULL DEFAULT '',
          preferred_name TEXT DEFAULT '',
          pronouns TEXT DEFAULT '',
          date_of_birth INTEGER,
          contact_info TEXT DEFAULT '',
          notes TEXT DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_client_active ON clients(updated_at DESC, deleted_at);
      ",
      )
      .map_err(|e| format!("failed to apply migration v17 clients table: {e}"))?;

    if !table_has_column(conn, "clients", "full_name")? {
      conn
        .execute(
          "ALTER TABLE clients ADD COLUMN full_name TEXT NOT NULL DEFAULT ''",
          [],
        )
        .map_err(|e| format!("failed to add clients.full_name: {e}"))?;
    }
    if !table_has_column(conn, "clients", "pronouns")? {
      conn
        .execute("ALTER TABLE clients ADD COLUMN pronouns TEXT DEFAULT ''", [])
        .map_err(|e| format!("failed to add clients.pronouns: {e}"))?;
    }
    if !table_has_column(conn, "clients", "contact_info")? {
      conn
        .execute("ALTER TABLE clients ADD COLUMN contact_info TEXT DEFAULT ''", [])
        .map_err(|e| format!("failed to add clients.contact_info: {e}"))?;
    }
    if !table_has_column(conn, "clients", "deleted_at")? {
      conn
        .execute("ALTER TABLE clients ADD COLUMN deleted_at INTEGER", [])
        .map_err(|e| format!("failed to add clients.deleted_at: {e}"))?;
    }

    conn
      .execute(
        "UPDATE clients
         SET full_name = COALESCE(NULLIF(TRIM(full_name), ''), NULLIF(TRIM(name), ''), '')
         WHERE TRIM(COALESCE(full_name, '')) = ''",
        [],
      )
      .map_err(|e| format!("failed to backfill clients.full_name: {e}"))?;
    conn
      .execute(
        "UPDATE clients
         SET name = COALESCE(NULLIF(TRIM(name), ''), NULLIF(TRIM(full_name), ''), '')
         WHERE TRIM(COALESCE(name, '')) = ''",
        [],
      )
      .map_err(|e| format!("failed to backfill clients.name in v17: {e}"))?;

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (17, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v17: {e}"))?;
  }

  let v18_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 18",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v18 status: {e}"))?;

  if v18_applied.is_none() {
    crate::forms::migrate_forms_v18(conn)?;
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (18, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v18: {e}"))?;
  }

  let v19_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 19",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v19 status: {e}"))?;

  if v19_applied.is_none() {
    crate::forms::migrate_forms_v19(conn)?;
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (19, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v19: {e}"))?;
  }

  let v20_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 20",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v20 status: {e}"))?;

  if v20_applied.is_none() {
    crate::forms::migrate_forms_v20(conn)?;
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (20, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v20: {e}"))?;
  }

  let v21_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 21",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v21 status: {e}"))?;

  if v21_applied.is_none() {
    crate::forms::migrate_forms_v21(conn)?;
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (21, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v21: {e}"))?;
  }

  let v22_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 22",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v22 status: {e}"))?;

  if v22_applied.is_none() {
    crate::forms::migrate_forms_v22(conn)?;
    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (22, ?1)",
        params![now_unix()],
      )
      .map_err(|e| format!("failed to record migration v22: {e}"))?;
  }

  let v23_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 23",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v23 status: {e}"))?;

  if v23_applied.is_none() {
    let now = now_unix();
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS fee_schedule (
          id TEXT PRIMARY KEY NOT NULL,
          service_code TEXT NOT NULL,
          label TEXT NOT NULL,
          duration_minutes INTEGER NOT NULL,
          fee_cents INTEGER NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_fee_schedule_duration ON fee_schedule(duration_minutes, sort_order);
        ",
      )
      .map_err(|e| format!("failed to apply migration v23 fee_schedule: {e}"))?;

    let fee_rows: [( &str, &str, &str, i64, i64, i64); 3] = [
      ("fs-90837-60", "90837", "90837 Psychotherapy, 60 min", 60, 19_500, 1),
      ("fs-90834-45", "90834", "90834 Psychotherapy, 45 min", 45, 15_000, 2),
      ("fs-90832-30", "90832", "90832 Psychotherapy, 30 min", 30, 10_000, 3),
    ];
    for (id, code, label, mins, cents, order) in fee_rows {
      conn.execute(
        "INSERT OR IGNORE INTO fee_schedule (id, service_code, label, duration_minutes, fee_cents, sort_order, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, code, label, mins, cents, order, now],
      )
      .map_err(|e| format!("failed to seed fee_schedule {code}: {e}"))?;
    }

    conn.execute_batch(
      "
      ALTER TABLE appointments ADD COLUMN service_code TEXT NOT NULL DEFAULT '';
      ALTER TABLE appointments ADD COLUMN fee_cents INTEGER;
      ALTER TABLE appointments ADD COLUMN client_owes_cents INTEGER;
      ALTER TABLE appointments ADD COLUMN billing_no_charge INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE appointments ADD COLUMN insurance_label TEXT NOT NULL DEFAULT 'Insurance';
      ",
    )
    .map_err(|e| format!("failed to apply migration v23 appointment billing columns: {e}"))?;

    conn.execute(
      "UPDATE appointments
       SET service_code = CASE WHEN TRIM(service_code) = '' THEN '90837' ELSE service_code END,
           fee_cents = COALESCE(fee_cents, 19500),
           client_owes_cents = COALESCE(client_owes_cents, 0),
           billing_no_charge = CASE WHEN billing_no_charge = 0 AND client_owes_cents IS NULL THEN 1 ELSE billing_no_charge END
       WHERE deleted_at IS NULL",
      [],
    )
    .map_err(|e| format!("failed to backfill appointment billing in v23: {e}"))?;

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (23, ?1)",
        params![now],
      )
      .map_err(|e| format!("failed to record migration v23: {e}"))?;
  }

  let v24_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 24",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v24 status: {e}"))?;

  if v24_applied.is_none() {
    let now = now_unix();
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS client_insurance_policies (
          id TEXT PRIMARY KEY NOT NULL,
          client_id TEXT NOT NULL,
          payer_name TEXT NOT NULL DEFAULT '',
          member_id TEXT NOT NULL DEFAULT '',
          group_number TEXT NOT NULL DEFAULT '',
          plan_type TEXT NOT NULL DEFAULT 'commercial',
          subscriber_name TEXT NOT NULL DEFAULT '',
          subscriber_relationship TEXT NOT NULL DEFAULT 'self',
          effective_date TEXT NOT NULL DEFAULT '',
          termination_date TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active',
          is_primary INTEGER NOT NULL DEFAULT 1,
          copay_cents INTEGER,
          deductible_remaining_cents INTEGER,
          notes TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_client_insurance_client ON client_insurance_policies(client_id, deleted_at);

        CREATE TABLE IF NOT EXISTS insurance_eligibility_checks (
          id TEXT PRIMARY KEY NOT NULL,
          client_id TEXT NOT NULL,
          policy_id TEXT,
          status TEXT NOT NULL DEFAULT 'unknown',
          payer_name TEXT NOT NULL DEFAULT '',
          member_id TEXT NOT NULL DEFAULT '',
          copay_cents INTEGER,
          deductible_remaining_cents INTEGER,
          coverage_summary TEXT NOT NULL DEFAULT '',
          checked_at INTEGER NOT NULL,
          source TEXT NOT NULL DEFAULT 'local',
          created_at INTEGER NOT NULL,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_eligibility_client ON insurance_eligibility_checks(client_id, checked_at DESC);

        CREATE TABLE IF NOT EXISTS billing_invoices (
          id TEXT PRIMARY KEY NOT NULL,
          client_id TEXT NOT NULL,
          appointment_id TEXT,
          policy_id TEXT,
          invoice_number TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          total_cents INTEGER NOT NULL DEFAULT 0,
          amount_paid_cents INTEGER NOT NULL DEFAULT 0,
          client_responsibility_cents INTEGER NOT NULL DEFAULT 0,
          insurance_expected_cents INTEGER NOT NULL DEFAULT 0,
          issued_at INTEGER,
          due_at INTEGER,
          paid_at INTEGER,
          memo TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_invoices_client ON billing_invoices(client_id, deleted_at, status);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_appointment ON billing_invoices(appointment_id) WHERE appointment_id IS NOT NULL AND deleted_at IS NULL;

        CREATE TABLE IF NOT EXISTS insurance_claims (
          id TEXT PRIMARY KEY NOT NULL,
          client_id TEXT NOT NULL,
          appointment_id TEXT,
          invoice_id TEXT,
          policy_id TEXT,
          claim_number TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          service_code TEXT NOT NULL DEFAULT '',
          service_date INTEGER NOT NULL,
          billed_cents INTEGER NOT NULL DEFAULT 0,
          allowed_cents INTEGER,
          paid_cents INTEGER,
          patient_responsibility_cents INTEGER NOT NULL DEFAULT 0,
          payer_name TEXT NOT NULL DEFAULT '',
          member_id TEXT NOT NULL DEFAULT '',
          submitted_at INTEGER,
          adjudicated_at INTEGER,
          denial_reason TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          deleted_at INTEGER,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_claims_client ON insurance_claims(client_id, deleted_at, status);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_appointment ON insurance_claims(appointment_id) WHERE appointment_id IS NOT NULL AND deleted_at IS NULL;

        ALTER TABLE appointments ADD COLUMN primary_policy_id TEXT;
        ",
      )
      .map_err(|e| format!("failed to apply migration v24 insurance billing tables: {e}"))?;

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (24, ?1)",
        params![now],
      )
      .map_err(|e| format!("failed to record migration v24: {e}"))?;
  }

  let v25_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 25",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v25 status: {e}"))?;

  if v25_applied.is_none() {
    let now = now_unix();
    conn
      .execute_batch(
        "
        CREATE TABLE IF NOT EXISTS clearinghouse_config (
          id TEXT PRIMARY KEY NOT NULL DEFAULT 'default',
          vendor_name TEXT NOT NULL DEFAULT 'stub',
          api_base_url TEXT NOT NULL DEFAULT '',
          submitter_id TEXT NOT NULL DEFAULT '',
          enabled INTEGER NOT NULL DEFAULT 0,
          use_stub INTEGER NOT NULL DEFAULT 1,
          last_connection_at INTEGER,
          last_connection_status TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS era_remittances (
          id TEXT PRIMARY KEY NOT NULL,
          payer_name TEXT NOT NULL DEFAULT '',
          trace_number TEXT NOT NULL DEFAULT '',
          check_or_eft_number TEXT NOT NULL DEFAULT '',
          total_paid_cents INTEGER NOT NULL DEFAULT 0,
          remittance_date INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          raw_835_summary TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          posted_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_era_remittances_status ON era_remittances(status, remittance_date DESC);

        CREATE TABLE IF NOT EXISTS era_payment_lines (
          id TEXT PRIMARY KEY NOT NULL,
          remittance_id TEXT NOT NULL,
          claim_id TEXT,
          claim_number TEXT NOT NULL DEFAULT '',
          client_id TEXT,
          paid_cents INTEGER NOT NULL DEFAULT 0,
          allowed_cents INTEGER,
          adjustment_cents INTEGER NOT NULL DEFAULT 0,
          patient_responsibility_cents INTEGER NOT NULL DEFAULT 0,
          remark_codes TEXT NOT NULL DEFAULT '',
          matched INTEGER NOT NULL DEFAULT 0,
          posted INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (remittance_id) REFERENCES era_remittances(id)
        );
        CREATE INDEX IF NOT EXISTS idx_era_lines_remittance ON era_payment_lines(remittance_id);
        ",
      )
      .map_err(|e| format!("failed to apply migration v25: {e}"))?;

    conn
      .execute(
        "INSERT OR IGNORE INTO clearinghouse_config (id, vendor_name, use_stub, enabled, updated_at)
         VALUES ('default', 'stub', 1, 0, ?1)",
        params![now],
      )
      .map_err(|e| format!("failed to seed clearinghouse_config: {e}"))?;

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (25, ?1)",
        params![now],
      )
      .map_err(|e| format!("failed to record migration v25: {e}"))?;
  }

  let v26_applied: Option<i64> = conn
    .query_row(
      "SELECT version FROM schema_migrations WHERE version = 26",
      [],
      |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("failed to read migration v26 status: {e}"))?;

  if v26_applied.is_none() {
    let now = now_unix();
    conn
      .execute_batch(
        "
        ALTER TABLE appointments ADD COLUMN diagnosis_codes_json TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE appointments ADD COLUMN place_of_service TEXT NOT NULL DEFAULT '11';
        ALTER TABLE appointments ADD COLUMN rendering_clinician TEXT NOT NULL DEFAULT '';
        ALTER TABLE appointments ADD COLUMN service_modifiers_json TEXT NOT NULL DEFAULT '[]';

        ALTER TABLE insurance_claims ADD COLUMN readiness_status TEXT NOT NULL DEFAULT 'missing_info';
        ALTER TABLE insurance_claims ADD COLUMN diagnosis_codes_json TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE insurance_claims ADD COLUMN place_of_service TEXT NOT NULL DEFAULT '';
        ALTER TABLE insurance_claims ADD COLUMN rendering_clinician TEXT NOT NULL DEFAULT '';
        ALTER TABLE insurance_claims ADD COLUMN service_modifiers_json TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE insurance_claims ADD COLUMN payer_note TEXT NOT NULL DEFAULT '';
        ALTER TABLE insurance_claims ADD COLUMN denial_next_action TEXT NOT NULL DEFAULT '';
        ALTER TABLE insurance_claims ADD COLUMN test_submission INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE insurance_claims ADD COLUMN submission_reference TEXT NOT NULL DEFAULT '';

        CREATE TABLE IF NOT EXISTS client_balance_ledger (
          id TEXT PRIMARY KEY NOT NULL,
          client_id TEXT NOT NULL,
          entry_type TEXT NOT NULL,
          amount_cents INTEGER NOT NULL DEFAULT 0,
          balance_after_cents INTEGER NOT NULL DEFAULT 0,
          description TEXT NOT NULL DEFAULT '',
          appointment_id TEXT,
          invoice_id TEXT,
          claim_id TEXT,
          payment_id TEXT,
          entry_date INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_ledger_client ON client_balance_ledger(client_id, entry_date DESC);

        CREATE TABLE IF NOT EXISTS client_payments (
          id TEXT PRIMARY KEY NOT NULL,
          client_id TEXT NOT NULL,
          invoice_id TEXT,
          amount_cents INTEGER NOT NULL,
          payment_method TEXT NOT NULL DEFAULT 'cash',
          payment_date INTEGER NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          FOREIGN KEY (client_id) REFERENCES clients(id)
        );
        CREATE INDEX IF NOT EXISTS idx_client_payments_client ON client_payments(client_id, payment_date DESC);
        ",
      )
      .map_err(|e| format!("failed to apply migration v26: {e}"))?;

    conn
      .execute(
        "UPDATE insurance_claims SET readiness_status = 'paid' WHERE status = 'paid'",
        [],
      )
      .map_err(|e| format!("backfill readiness paid: {e}"))?;
    conn
      .execute(
        "UPDATE insurance_claims SET readiness_status = 'denied' WHERE status = 'denied'",
        [],
      )
      .map_err(|e| format!("backfill readiness denied: {e}"))?;
    conn
      .execute(
        "UPDATE insurance_claims SET readiness_status = 'submitted' WHERE status IN ('submitted', 'accepted')",
        [],
      )
      .map_err(|e| format!("backfill readiness submitted: {e}"))?;
    conn
      .execute(
        "UPDATE insurance_claims SET readiness_status = 'needs_review' WHERE status = 'appealed'",
        [],
      )
      .map_err(|e| format!("backfill readiness review: {e}"))?;

    conn
      .execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (26, ?1)",
        params![now],
      )
      .map_err(|e| format!("failed to record migration v26: {e}"))?;
  }

  Ok(())
}

pub fn init_db_state(app: &tauri::App) -> Result<DbState, String> {
  let data_dir = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("failed to resolve app data directory: {e}"))?;
  fs::create_dir_all(&data_dir).map_err(|e| format!("failed to create app data dir: {e}"))?;
  let db_path = data_dir.join("nonlinear_ehr.sqlite3");
  let backup_dir = data_dir.join("backups");
  fs::create_dir_all(&backup_dir).map_err(|e| format!("failed to create backup dir: {e}"))?;

  // Placeholder for future SQLCipher support:
  // when encryption is enabled, apply PRAGMA key before any schema reads/writes.
  let conn = open_conn(&db_path)?;
  apply_migrations(&conn)?;

  Ok(DbState {
    db_path,
    backup_dir,
  })
}

#[tauri::command]
pub fn list_clients(state: tauri::State<'_, DbState>) -> Result<Vec<Client>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS name,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS full_name,
              preferred_name,
              pronouns,
              date_of_birth,
              contact_info,
              notes,
              created_at,
              updated_at
       FROM clients
       WHERE deleted_at IS NULL
       ORDER BY updated_at DESC",
    )
    .map_err(|e| format!("failed to prepare client query: {e}"))?;

  let mapped = stmt
    .query_map([], |row| {
      Ok(Client {
        id: row.get(0)?,
        name: row.get(1)?,
        full_name: row.get(2)?,
        preferred_name: row.get(3)?,
        pronouns: row.get(4)?,
        date_of_birth: row.get(5)?,
        contact_info: row.get(6)?,
        notes: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
      })
    })
    .map_err(|e| format!("failed to query clients: {e}"))?;

  let clients = mapped
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("failed to read clients: {e}"))?;

  append_audit_log(&conn, "client", "viewed", "list", "Listed active clients")?;
  Ok(clients)
}

#[tauri::command]
pub fn list_deleted_clients(state: tauri::State<'_, DbState>) -> Result<Vec<Client>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS name,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS full_name,
              preferred_name,
              pronouns,
              date_of_birth,
              contact_info,
              notes,
              created_at,
              updated_at
       FROM clients
       WHERE deleted_at IS NOT NULL
       ORDER BY updated_at DESC",
    )
    .map_err(|e| format!("failed to prepare deleted client query: {e}"))?;

  let mapped = stmt
    .query_map([], |row| {
      Ok(Client {
        id: row.get(0)?,
        name: row.get(1)?,
        full_name: row.get(2)?,
        preferred_name: row.get(3)?,
        pronouns: row.get(4)?,
        date_of_birth: row.get(5)?,
        contact_info: row.get(6)?,
        notes: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
      })
    })
    .map_err(|e| format!("failed to query deleted clients: {e}"))?;

  mapped
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("failed to read deleted clients: {e}"))
}

#[tauri::command]
pub fn create_client(
  payload: CreateClientPayload,
  state: tauri::State<'_, DbState>,
) -> Result<Client, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let name = payload.name.trim().to_string();
  if name.is_empty() {
    return Err("client name is required".to_string());
  }

  conn
    .execute(
      "INSERT INTO clients
       (id, name, full_name, preferred_name, pronouns, date_of_birth, contact_info, notes, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL)",
      params![
        id,
        name,
        name,
        payload.preferred_name,
        payload.pronouns,
        payload.date_of_birth,
        payload.contact_info,
        payload.notes,
        now,
        now
      ],
    )
    .map_err(|e| format!("failed to create client: {e}"))?;

  append_audit_log(&conn, "client", "created", &id, "Created client")?;

  conn
    .query_row(
      "SELECT id,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS name,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS full_name,
              preferred_name,
              pronouns,
              date_of_birth,
              contact_info,
              notes,
              created_at,
              updated_at
       FROM clients WHERE id = ?1",
      params![id],
      |row| {
        Ok(Client {
          id: row.get(0)?,
          name: row.get(1)?,
          full_name: row.get(2)?,
          preferred_name: row.get(3)?,
          pronouns: row.get(4)?,
          date_of_birth: row.get(5)?,
          contact_info: row.get(6)?,
          notes: row.get(7)?,
          created_at: row.get(8)?,
          updated_at: row.get(9)?,
        })
      },
    )
    .map_err(|e| format!("failed to read created client: {e}"))
}

#[tauri::command]
pub fn update_client(
  payload: UpdateClientPayload,
  state: tauri::State<'_, DbState>,
) -> Result<Client, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let name = payload.name.trim().to_string();
  if name.is_empty() {
    return Err("client name is required".to_string());
  }
  let changes = conn
    .execute(
      "UPDATE clients
       SET name = ?1, full_name = ?2, preferred_name = ?3, pronouns = ?4, date_of_birth = ?5, contact_info = ?6, notes = ?7, updated_at = ?8
       WHERE id = ?9 AND deleted_at IS NULL",
      params![
        name,
        name,
        payload.preferred_name,
        payload.pronouns,
        payload.date_of_birth,
        payload.contact_info,
        payload.notes,
        now,
        payload.id
      ],
    )
    .map_err(|e| format!("failed to update client: {e}"))?;

  if changes == 0 {
    return Err("client not found".to_owned());
  }

  append_audit_log(&conn, "client", "updated", &payload.id, "Updated client")?;

  conn
    .query_row(
      "SELECT id,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS name,
              COALESCE(NULLIF(TRIM(name), ''), full_name) AS full_name,
              preferred_name,
              pronouns,
              date_of_birth,
              contact_info,
              notes,
              created_at,
              updated_at
       FROM clients WHERE id = ?1",
      params![payload.id],
      |row| {
        Ok(Client {
          id: row.get(0)?,
          name: row.get(1)?,
          full_name: row.get(2)?,
          preferred_name: row.get(3)?,
          pronouns: row.get(4)?,
          date_of_birth: row.get(5)?,
          contact_info: row.get(6)?,
          notes: row.get(7)?,
          created_at: row.get(8)?,
          updated_at: row.get(9)?,
        })
      },
    )
    .map_err(|e| format!("failed to read updated client: {e}"))
}

#[tauri::command]
pub fn delete_client(client_id: String, state: tauri::State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE clients SET deleted_at = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
      params![now, now, client_id],
    )
    .map_err(|e| format!("failed to soft-delete client: {e}"))?;

  if changed == 0 {
    return Err("client not found".to_owned());
  }

  append_audit_log(&conn, "client", "deleted", &client_id, "Soft-deleted client")?;
  Ok(())
}

#[tauri::command]
pub fn restore_client(client_id: String, state: tauri::State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE clients SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NOT NULL",
      params![now, client_id],
    )
    .map_err(|e| format!("failed to restore client: {e}"))?;

  if changed == 0 {
    return Err("client not found for restore".to_owned());
  }

  append_audit_log(&conn, "client", "restored", &client_id, "Restored soft-deleted client")?;
  Ok(())
}

fn create_soap_version_snapshot(
  conn: &Connection,
  note_id: &str,
  generated_soap_text: &str,
  subjective: &str,
  objective: &str,
  assessment: &str,
  plan: &str,
  source_action: &str,
  is_current: bool,
  note_format: Option<&str>,
  extracted_data_json: Option<&str>,
  next_session_focus: Option<&str>,
) -> Result<(), String> {
  let version_id = Uuid::new_v4().to_string();
  let current_flag = if is_current { 1 } else { 0 };
  conn
    .execute(
      "INSERT INTO soap_note_versions
       (id, note_id, generated_soap_text, subjective, objective, assessment, plan, source_action, is_current, created_at, note_format, extracted_data_json, next_session_focus)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
      params![
        version_id,
        note_id,
        generated_soap_text,
        subjective,
        objective,
        assessment,
        plan,
        source_action,
        current_flag,
        now_unix(),
        note_format,
        extracted_data_json,
        next_session_focus,
      ],
    )
    .map_err(|e| format!("failed to create soap version snapshot: {e}"))?;
  Ok(())
}

#[tauri::command]
pub fn save_session_note(
  payload: SaveSessionNotePayload,
  state: tauri::State<'_, DbState>,
) -> Result<SessionNote, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let existing: Option<(String, i64)> = conn
    .query_row(
      "SELECT id, created_at
       FROM session_notes
       WHERE client_id = ?1 AND deleted_at IS NULL
       ORDER BY updated_at DESC
       LIMIT 1",
      params![payload.client_id],
      |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()
    .map_err(|e| format!("failed to query existing note: {e}"))?;

  let mut prev_next_session_focus: Option<String> = None;
  let (note_id, _created_at, action) = if let Some((id, created_at)) = existing {
    let is_signed: Option<Option<i64>> = conn
      .query_row(
        "SELECT signed_at FROM session_notes WHERE id = ?1",
        params![id.clone()],
        |row| row.get::<_, Option<i64>>(0),
      )
      .optional()
      .map_err(|e| format!("failed to check signed state: {e}"))?;
    if is_signed.flatten().is_some() {
      return Err("note is signed and locked. Unlock to edit.".to_owned());
    }

    prev_next_session_focus = conn
      .query_row(
        "SELECT next_session_focus FROM session_notes WHERE id = ?1",
        params![id.clone()],
        |row| row.get::<_, String>(0),
      )
      .optional()
      .map_err(|e| format!("failed to read note before save: {e}"))?;

    let existing_snapshot: Option<(
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
    )> = conn
      .query_row(
        "SELECT generated_soap_text, subjective, objective, assessment, plan, note_format, extracted_data_json, next_session_focus
         FROM session_notes WHERE id = ?1",
        params![id.clone()],
        |row| {
          Ok((
            row.get(0)?,
            row.get(1)?,
            row.get(2)?,
            row.get(3)?,
            row.get(4)?,
            row.get(5)?,
            row.get(6)?,
            row.get(7)?,
          ))
        },
      )
      .optional()
      .map_err(|e| format!("failed to read current note snapshot: {e}"))?;

    if let Some((
      prev_generated,
      prev_subjective,
      prev_objective,
      prev_assessment,
      prev_plan,
      prev_note_format,
      prev_extracted,
      prev_next_focus,
    )) = existing_snapshot
    {
      if !prev_generated.trim().is_empty()
        || !prev_subjective.trim().is_empty()
        || !prev_objective.trim().is_empty()
        || !prev_assessment.trim().is_empty()
        || !prev_plan.trim().is_empty()
      {
        create_soap_version_snapshot(
          &conn,
          &id,
          &prev_generated,
          &prev_subjective,
          &prev_objective,
          &prev_assessment,
          &prev_plan,
          "autosave_previous",
          false,
          Some(prev_note_format.as_str()),
          Some(prev_extracted.as_str()),
          Some(prev_next_focus.as_str()),
        )?;
      }
    }

    let existing_appt: Option<String> = conn
      .query_row(
        "SELECT appointment_id FROM session_notes WHERE id = ?1",
        params![id.clone()],
        |row| row.get::<_, Option<String>>(0),
      )
      .optional()
      .map_err(|e| format!("failed to read appointment_id: {e}"))?
      .flatten();
    let resolved_appt: Option<String> = match payload.appointment_id.as_ref().map(|s| s.trim()) {
      None => existing_appt,
      Some("") => None,
      Some(s) => Some(s.to_string()),
    };

    conn
      .execute(
        "UPDATE session_notes
         SET brain_dump = ?1, generated_soap_text = ?2, note_format = ?3, extracted_data_json = ?4, note_style = ?5, custom_style_instructions = ?6, progress_summary = ?7, next_session_focus = ?8, subjective = ?9, objective = ?10, assessment = ?11, plan = ?12, linked_goal_ids_json = ?13, linked_objective_ids_json = ?14, treatment_plan_addressed = ?15, appointment_id = ?16, updated_at = ?17
         WHERE id = ?18",
        params![
          payload.brain_dump,
          payload.generated_soap_text,
          payload.note_format,
          payload.extracted_data_json,
          payload.note_style,
          payload.custom_style_instructions,
          payload.progress_summary,
          payload.next_session_focus,
          payload.subjective,
          payload.objective,
          payload.assessment,
          payload.plan,
          payload.linked_goal_ids_json,
          payload.linked_objective_ids_json,
          payload.treatment_plan_addressed,
          resolved_appt,
          now,
          id
        ],
      )
      .map_err(|e| format!("failed to update note: {e}"))?;

    conn
      .execute(
        "UPDATE soap_note_versions SET is_current = 0 WHERE note_id = ?1",
        params![id.clone()],
      )
      .map_err(|e| format!("failed to clear current version flags: {e}"))?;
    create_soap_version_snapshot(
      &conn,
      &id,
      &payload.generated_soap_text,
      &payload.subjective,
      &payload.objective,
      &payload.assessment,
      &payload.plan,
      "saved",
      true,
      Some(payload.note_format.as_str()),
      Some(payload.extracted_data_json.as_str()),
      Some(payload.next_session_focus.as_str()),
    )?;
    (id, created_at, "updated")
  } else {
    let id = Uuid::new_v4().to_string();
    let insert_appt: Option<String> = payload
      .appointment_id
      .as_ref()
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    conn
      .execute(
        "INSERT INTO session_notes
         (id, client_id, brain_dump, generated_soap_text, note_format, extracted_data_json, note_style, custom_style_instructions, progress_summary, next_session_focus, subjective, objective, assessment, plan, linked_goal_ids_json, linked_objective_ids_json, treatment_plan_addressed, appointment_id, signed_at, created_at, updated_at, deleted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, NULL, ?19, ?20, NULL)",
        params![
          id,
          payload.client_id,
          payload.brain_dump,
          payload.generated_soap_text,
          payload.note_format,
          payload.extracted_data_json,
          payload.note_style,
          payload.custom_style_instructions,
          payload.progress_summary,
          payload.next_session_focus,
          payload.subjective,
          payload.objective,
          payload.assessment,
          payload.plan,
          payload.linked_goal_ids_json,
          payload.linked_objective_ids_json,
          payload.treatment_plan_addressed,
          insert_appt,
          now,
          now
        ],
      )
      .map_err(|e| format!("failed to create note: {e}"))?;
    create_soap_version_snapshot(
      &conn,
      &id,
      &payload.generated_soap_text,
      &payload.subjective,
      &payload.objective,
      &payload.assessment,
      &payload.plan,
      "created",
      true,
      Some(payload.note_format.as_str()),
      Some(payload.extracted_data_json.as_str()),
      Some(payload.next_session_focus.as_str()),
    )?;
    (id, now, "created")
  };

  append_audit_log(&conn, "note", action, &note_id, "Saved session note")?;
  if action == "created" && !payload.next_session_focus.trim().is_empty() {
    append_audit_log(
      &conn,
      "note",
      "next_session_focus_created",
      &note_id,
      "Next session focus set on new note",
    )?;
  }
  if action == "updated" {
    if let Some(prev) = prev_next_session_focus {
      if prev.trim() != payload.next_session_focus.trim() {
        append_audit_log(
          &conn,
          "note",
          "next_session_focus_updated",
          &note_id,
          "Updated next session focus text",
        )?;
      }
    }
  }
  let linked_goals = serde_json::from_str::<serde_json::Value>(&payload.linked_goal_ids_json)
    .unwrap_or_else(|_| serde_json::json!([]));
  let linked_objectives =
    serde_json::from_str::<serde_json::Value>(&payload.linked_objective_ids_json)
      .unwrap_or_else(|_| serde_json::json!([]));
  let has_goal_links = linked_goals
    .as_array()
    .map(|arr| !arr.is_empty())
    .unwrap_or(false);
  let has_objective_links = linked_objectives
    .as_array()
    .map(|arr| !arr.is_empty())
    .unwrap_or(false);
  if has_goal_links || has_objective_links || !payload.treatment_plan_addressed.trim().is_empty() {
    append_audit_log(
      &conn,
      "note",
      "note_linked_to_plan",
      &note_id,
      "Saved treatment-plan links on note",
    )?;
  }

  conn
    .query_row(
      &format!("{SESSION_NOTE_SELECT} WHERE id = ?1"),
      params![note_id],
      session_note_from_row,
    )
    .map_err(|e| format!("failed to read saved note: {e}"))
}

#[tauri::command]
pub fn get_latest_session_note(
  client_id: String,
  state: tauri::State<'_, DbState>,
) -> Result<Option<SessionNote>, String> {
  let conn = open_conn(&state.db_path)?;
  let note = conn
    .query_row(
      &format!(
        "{SESSION_NOTE_SELECT} WHERE client_id = ?1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1"
      ),
      params![client_id],
      session_note_from_row,
    )
    .optional()
    .map_err(|e| format!("failed to load latest note: {e}"))?;

  if let Some(ref loaded_note) = note {
    append_audit_log(&conn, "note", "viewed", &loaded_note.id, "Viewed latest note")?;
  }

  Ok(note)
}

fn escape_like_fragment(s: &str) -> String {
  s.replace('\\', "\\\\")
    .replace('%', "\\%")
    .replace('_', "\\_")
}

fn global_search_like_param(query: &str) -> Option<String> {
  let t = query.trim();
  if t.is_empty() {
    return None;
  }
  Some(format!("%{}%", escape_like_fragment(t)))
}

fn truncate_snippet(text: &str, max_chars: usize) -> String {
  let collapsed: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
  if collapsed.chars().count() <= max_chars {
    return collapsed;
  }
  let mut out = String::new();
  for ch in collapsed.chars().take(max_chars.saturating_sub(1)) {
    out.push(ch);
  }
  out.push('…');
  out
}

#[tauri::command]
pub fn get_session_note_by_id(
  note_id: String,
  state: tauri::State<'_, DbState>,
) -> Result<Option<SessionNote>, String> {
  let conn = open_conn(&state.db_path)?;
  let note = conn
    .query_row(
      &format!("{SESSION_NOTE_SELECT} WHERE id = ?1"),
      params![note_id],
      session_note_from_row,
    )
    .optional()
    .map_err(|e| format!("failed to load note by id: {e}"))?;

  if let Some(ref loaded) = note {
    append_audit_log(&conn, "note", "viewed", &loaded.id, "Viewed note by id")?;
  }

  Ok(note)
}

#[tauri::command]
pub fn global_search(
  query: String,
  include_archived: bool,
  state: tauri::State<'_, DbState>,
) -> Result<Vec<GlobalSearchHit>, String> {
  let Some(pat) = global_search_like_param(&query) else {
    return Ok(Vec::new());
  };
  let conn = open_conn(&state.db_path)?;
  let mut out: Vec<GlobalSearchHit> = Vec::new();

  let c_active = if include_archived {
    String::new()
  } else {
    " AND c.deleted_at IS NULL".to_string()
  };
  let n_del = if include_archived {
    String::new()
  } else {
    " AND n.deleted_at IS NULL".to_string()
  };
  let if_del = if include_archived {
    String::new()
  } else {
    " AND iform.deleted_at IS NULL".to_string()
  };
  let p_del = if include_archived {
    String::new()
  } else {
    " AND p.deleted_at IS NULL".to_string()
  };
  let g_del = if include_archived {
    String::new()
  } else {
    " AND g.deleted_at IS NULL".to_string()
  };
  let o_del = if include_archived {
    String::new()
  } else {
    " AND o.deleted_at IS NULL".to_string()
  };
  let i_del = if include_archived {
    String::new()
  } else {
    " AND i.deleted_at IS NULL".to_string()
  };

  // Clients
  {
    let sql = format!(
      "SELECT c.id,
              COALESCE(NULLIF(TRIM(c.name), ''), c.full_name),
              COALESCE(c.contact_info, ''),
              COALESCE(c.pronouns, ''),
              COALESCE(c.preferred_name, ''),
              COALESCE(c.notes, ''),
              c.updated_at
       FROM clients c
       WHERE (
         LOWER(COALESCE(NULLIF(TRIM(c.name), ''), c.full_name)) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(COALESCE(c.preferred_name, '')) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(COALESCE(c.contact_info, '')) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(COALESCE(c.pronouns, '')) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(COALESCE(c.notes, '')) LIKE LOWER(?1) ESCAPE '\\'
       ){c_active}
       ORDER BY c.updated_at DESC
       LIMIT 15"
    );
    let mut stmt = conn
      .prepare(&sql)
      .map_err(|e| format!("global_search clients: {e}"))?;
    let rows = stmt
      .query_map(params![pat.clone()], |row| {
        let id: String = row.get(0)?;
        let name: String = row.get(1)?;
        let contact: String = row.get(2)?;
        let pronouns: String = row.get(3)?;
        let preferred_name: String = row.get(4)?;
        let notes: String = row.get(5)?;
        let updated_at: i64 = row.get(6)?;
        let snippet_raw = format!("{name} {preferred_name} {pronouns} {contact} {notes}");
        Ok(GlobalSearchHit {
          kind: "client".to_string(),
          id: id.clone(),
          client_id: id,
          title: name.clone(),
          snippet: truncate_snippet(&snippet_raw, 160),
          source_type: "Client".to_string(),
          updated_at: Some(updated_at),
          plan_id: None,
        })
      })
      .map_err(|e| format!("global_search clients map: {e}"))?;
    for r in rows {
      out.push(r.map_err(|e| e.to_string())?);
    }
  }

  // Intake forms
  {
    let sql = format!(
      "SELECT iform.id, iform.client_id, iform.updated_at,
        iform.presenting_concerns, iform.client_stated_goals, iform.reason_for_seeking_services,
        iform.symptom_notes, iform.clinician_summary, iform.diagnosis_or_clinical_focus
       FROM intake_forms iform
       JOIN clients c ON c.id = iform.client_id
       WHERE (
         LOWER(iform.presenting_concerns) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.client_stated_goals) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.reason_for_seeking_services) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.symptom_notes) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.clinician_summary) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.diagnosis_or_clinical_focus) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.functional_impact) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.risk_concerns) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.barriers) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(iform.prior_treatment) LIKE LOWER(?1) ESCAPE '\\'
       ){if_del}{c_active}
       ORDER BY iform.updated_at DESC
       LIMIT 15"
    );
    let mut stmt = conn
      .prepare(&sql)
      .map_err(|e| format!("global_search intake: {e}"))?;
    let rows = stmt
      .query_map(params![pat.clone()], |row| {
        let id: String = row.get(0)?;
        let client_id: String = row.get(1)?;
        let updated_at: i64 = row.get(2)?;
        let pc: String = row.get(3)?;
        let cg: String = row.get(4)?;
        let rs: String = row.get(5)?;
        let sn: String = row.get(6)?;
        let cs: String = row.get(7)?;
        let dx: String = row.get(8)?;
        let blob = format!("{pc} {cg} {rs} {sn} {cs} {dx}");
        Ok(GlobalSearchHit {
          kind: "intake".to_string(),
          id,
          client_id,
          title: "Intake form".to_string(),
          snippet: truncate_snippet(&blob, 160),
          source_type: "Intake".to_string(),
          updated_at: Some(updated_at),
          plan_id: None,
        })
      })
      .map_err(|e| format!("global_search intake map: {e}"))?;
    for r in rows {
      out.push(r.map_err(|e| e.to_string())?);
    }
  }

  // Session notes
  {
    let sql = format!(
      "SELECT n.id, n.client_id, n.updated_at, n.brain_dump, n.generated_soap_text,
        n.subjective, n.objective, n.assessment, n.plan, n.progress_summary, n.next_session_focus
       FROM session_notes n
       JOIN clients c ON c.id = n.client_id
       WHERE (
         LOWER(n.brain_dump) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.generated_soap_text) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.subjective) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.objective) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.assessment) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.plan) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.progress_summary) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.next_session_focus) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(n.treatment_plan_addressed) LIKE LOWER(?1) ESCAPE '\\'
       ){n_del}{c_active}
       ORDER BY n.updated_at DESC
       LIMIT 15"
    );
    let mut stmt = conn
      .prepare(&sql)
      .map_err(|e| format!("global_search notes: {e}"))?;
    let rows = stmt
      .query_map(params![pat.clone()], |row| {
        let id: String = row.get(0)?;
        let client_id: String = row.get(1)?;
        let updated_at: i64 = row.get(2)?;
        let bd: String = row.get(3)?;
        let gen: String = row.get(4)?;
        let blob = format!("{bd} {gen}");
        Ok(GlobalSearchHit {
          kind: "note".to_string(),
          id,
          client_id,
          title: "Session note".to_string(),
          snippet: truncate_snippet(&blob, 160),
          source_type: "Note".to_string(),
          updated_at: Some(updated_at),
          plan_id: None,
        })
      })
      .map_err(|e| format!("global_search notes map: {e}"))?;
    for r in rows {
      out.push(r.map_err(|e| e.to_string())?);
    }
  }

  // Treatment plans
  {
    let sql = format!(
      "SELECT p.id, p.client_id, p.title, p.description, p.updated_at
       FROM treatment_plans p
       JOIN clients c ON c.id = p.client_id
       WHERE (
         LOWER(p.title) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(p.description) LIKE LOWER(?1) ESCAPE '\\'
       ){p_del}{c_active}
       ORDER BY p.updated_at DESC
       LIMIT 15"
    );
    let mut stmt = conn
      .prepare(&sql)
      .map_err(|e| format!("global_search plans: {e}"))?;
    let rows = stmt
      .query_map(params![pat.clone()], |row| {
        let id: String = row.get(0)?;
        let client_id: String = row.get(1)?;
        let title: String = row.get(2)?;
        let description: String = row.get(3)?;
        let updated_at: i64 = row.get(4)?;
        let tid = id.clone();
        let blob = format!("{title} {description}");
        Ok(GlobalSearchHit {
          kind: "treatment_plan".to_string(),
          id: tid.clone(),
          client_id,
          title: if title.trim().is_empty() {
            "Treatment plan".to_string()
          } else {
            title.clone()
          },
          snippet: truncate_snippet(&blob, 160),
          source_type: "Treatment plan".to_string(),
          updated_at: Some(updated_at),
          plan_id: Some(tid),
        })
      })
      .map_err(|e| format!("global_search plans map: {e}"))?;
    for r in rows {
      out.push(r.map_err(|e| e.to_string())?);
    }
  }

  // Goals
  {
    let sql = format!(
      "SELECT g.id, p.client_id, g.title, g.progress_notes, p.id as plan_id, g.updated_at
       FROM treatment_plan_goals g
       JOIN treatment_plans p ON p.id = g.treatment_plan_id
       JOIN clients c ON c.id = p.client_id
       WHERE (
         LOWER(g.title) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(g.progress_notes) LIKE LOWER(?1) ESCAPE '\\'
       ){g_del}{p_del}{c_active}
       ORDER BY g.updated_at DESC
       LIMIT 15"
    );
    let mut stmt = conn
      .prepare(&sql)
      .map_err(|e| format!("global_search goals: {e}"))?;
    let rows = stmt
      .query_map(params![pat.clone()], |row| {
        let id: String = row.get(0)?;
        let client_id: String = row.get(1)?;
        let title: String = row.get(2)?;
        let notes: String = row.get(3)?;
        let plan_id: String = row.get(4)?;
        let updated_at: i64 = row.get(5)?;
        let blob = format!("{title} {notes}");
        Ok(GlobalSearchHit {
          kind: "goal".to_string(),
          id,
          client_id,
          title: if title.trim().is_empty() {
            "Goal".to_string()
          } else {
            title.clone()
          },
          snippet: truncate_snippet(&blob, 160),
          source_type: "Goal".to_string(),
          updated_at: Some(updated_at),
          plan_id: Some(plan_id),
        })
      })
      .map_err(|e| format!("global_search goals map: {e}"))?;
    for r in rows {
      out.push(r.map_err(|e| e.to_string())?);
    }
  }

  // Objectives
  {
    let sql = format!(
      "SELECT o.id, p.client_id, o.title, o.progress_notes, p.id as plan_id, o.updated_at
       FROM treatment_plan_objectives o
       JOIN treatment_plan_goals g ON g.id = o.goal_id
       JOIN treatment_plans p ON p.id = g.treatment_plan_id
       JOIN clients c ON c.id = p.client_id
       WHERE (
         LOWER(o.title) LIKE LOWER(?1) ESCAPE '\\' OR
         LOWER(o.progress_notes) LIKE LOWER(?1) ESCAPE '\\'
       ){o_del}{g_del}{p_del}{c_active}
       ORDER BY o.updated_at DESC
       LIMIT 15"
    );
    let mut stmt = conn
      .prepare(&sql)
      .map_err(|e| format!("global_search objectives: {e}"))?;
    let rows = stmt
      .query_map(params![pat.clone()], |row| {
        let id: String = row.get(0)?;
        let client_id: String = row.get(1)?;
        let title: String = row.get(2)?;
        let notes: String = row.get(3)?;
        let plan_id: String = row.get(4)?;
        let updated_at: i64 = row.get(5)?;
        let blob = format!("{title} {notes}");
        Ok(GlobalSearchHit {
          kind: "objective".to_string(),
          id,
          client_id,
          title: if title.trim().is_empty() {
            "Objective".to_string()
          } else {
            title.clone()
          },
          snippet: truncate_snippet(&blob, 160),
          source_type: "Objective".to_string(),
          updated_at: Some(updated_at),
          plan_id: Some(plan_id),
        })
      })
      .map_err(|e| format!("global_search objectives map: {e}"))?;
    for r in rows {
      out.push(r.map_err(|e| e.to_string())?);
    }
  }

  // Interventions
  {
    let sql = format!(
      "SELECT i.id, p.client_id, i.title, p.id as plan_id, i.updated_at
       FROM treatment_plan_interventions i
       JOIN treatment_plan_goals g ON g.id = i.goal_id
       JOIN treatment_plans p ON p.id = g.treatment_plan_id
       JOIN clients c ON c.id = p.client_id
       WHERE LOWER(i.title) LIKE LOWER(?1) ESCAPE '\\'
       {i_del}{g_del}{p_del}{c_active}
       ORDER BY i.updated_at DESC
       LIMIT 15"
    );
    let mut stmt = conn
      .prepare(&sql)
      .map_err(|e| format!("global_search interventions: {e}"))?;
    let rows = stmt
      .query_map(params![pat], |row| {
        let id: String = row.get(0)?;
        let client_id: String = row.get(1)?;
        let title: String = row.get(2)?;
        let plan_id: String = row.get(3)?;
        let updated_at: i64 = row.get(4)?;
        Ok(GlobalSearchHit {
          kind: "intervention".to_string(),
          id,
          client_id,
          title: if title.trim().is_empty() {
            "Intervention".to_string()
          } else {
            title.clone()
          },
          snippet: truncate_snippet(&title, 160),
          source_type: "Intervention".to_string(),
          updated_at: Some(updated_at),
          plan_id: Some(plan_id),
        })
      })
      .map_err(|e| format!("global_search interventions map: {e}"))?;
    for r in rows {
      out.push(r.map_err(|e| e.to_string())?);
    }
  }

  out.sort_by_key(|h| std::cmp::Reverse(h.updated_at.unwrap_or(0)));
  out.truncate(80);
  Ok(out)
}

#[tauri::command]
pub fn get_latest_deleted_session_note(
  client_id: String,
  state: tauri::State<'_, DbState>,
) -> Result<Option<SessionNote>, String> {
  let conn = open_conn(&state.db_path)?;
  conn
    .query_row(
      &format!(
        "{SESSION_NOTE_SELECT} WHERE client_id = ?1 AND deleted_at IS NOT NULL ORDER BY updated_at DESC LIMIT 1"
      ),
      params![client_id],
      session_note_from_row,
    )
    .optional()
    .map_err(|e| format!("failed to load deleted note: {e}"))
}

#[tauri::command]
pub fn create_session_note_from_appointment(
  appointment_id: String,
  state: tauri::State<'_, DbState>,
) -> Result<SessionNote, String> {
  let conn = open_conn(&state.db_path)?;
  let client_id: String = conn
    .query_row(
      "SELECT client_id FROM appointments WHERE id = ?1 AND deleted_at IS NULL",
      params![appointment_id.clone()],
      |r| r.get(0),
    )
    .map_err(|_| "appointment not found or archived".to_string())?;
  let client_active: i64 = conn
    .query_row(
      "SELECT COUNT(*) FROM clients WHERE id = ?1 AND deleted_at IS NULL",
      params![client_id.clone()],
      |r| r.get(0),
    )
    .map_err(|e| format!("client check: {e}"))?;
  if client_active == 0 {
    return Err("client not available".to_string());
  }
  let now = now_unix();
  let id = Uuid::new_v4().to_string();
  let brain = "Session note for scheduled appointment.\n\n".to_string();
  conn
    .execute(
      "INSERT INTO session_notes
       (id, client_id, brain_dump, generated_soap_text, note_format, extracted_data_json, note_style, custom_style_instructions, progress_summary, next_session_focus, subjective, objective, assessment, plan, linked_goal_ids_json, linked_objective_ids_json, treatment_plan_addressed, appointment_id, signed_at, created_at, updated_at, deleted_at)
       VALUES (?1, ?2, ?3, '', 'SOAP', '{}', 'Balanced', '', '', '', '', '', '', '', '[]', '[]', '', ?4, NULL, ?5, ?6, NULL)",
      params![id, client_id, brain, appointment_id.clone(), now, now],
    )
    .map_err(|e| format!("failed to create note from appointment: {e}"))?;
  create_soap_version_snapshot(
    &conn,
    &id,
    "",
    "",
    "",
    "",
    "",
    "created_from_appointment",
    true,
    Some("SOAP"),
    Some("{}"),
    Some(""),
  )?;
  append_audit_log(
    &conn,
    "note",
    "created",
    &id,
    "Created session note from appointment",
  )?;
  append_audit_log(
    &conn,
    "appointment",
    "session_note_started",
    &appointment_id,
    &format!("note_id={id}"),
  )?;
  conn
    .query_row(
      &format!("{SESSION_NOTE_SELECT} WHERE id = ?1"),
      params![id],
      session_note_from_row,
    )
    .map_err(|e| format!("failed to read new note: {e}"))
}

#[tauri::command]
pub fn list_recent_session_notes(
  client_id: String,
  limit: Option<i64>,
  state: tauri::State<'_, DbState>,
) -> Result<Vec<RecentSessionNoteSummary>, String> {
  let conn = open_conn(&state.db_path)?;
  let lim = limit.unwrap_or(12).clamp(1, 50);
  let mut stmt = conn
    .prepare(
      "SELECT id, client_id, note_format, extracted_data_json, progress_summary, next_session_focus,
              linked_goal_ids_json, linked_objective_ids_json, treatment_plan_addressed, signed_at, updated_at
       FROM session_notes
       WHERE client_id = ?1 AND deleted_at IS NULL
       ORDER BY updated_at DESC
       LIMIT ?2",
    )
    .map_err(|e| format!("failed to prepare recent notes query: {e}"))?;
  let mapped = stmt
    .query_map(params![client_id, lim], |row| {
      Ok(RecentSessionNoteSummary {
        id: row.get(0)?,
        client_id: row.get(1)?,
        note_format: row.get(2)?,
        extracted_data_json: row.get(3)?,
        progress_summary: row.get(4)?,
        next_session_focus: row.get(5)?,
        linked_goal_ids_json: row.get(6)?,
        linked_objective_ids_json: row.get(7)?,
        treatment_plan_addressed: row.get(8)?,
        signed_at: row.get(9)?,
        updated_at: row.get(10)?,
      })
    })
    .map_err(|e| format!("failed to query recent notes: {e}"))?;
  mapped
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("failed to read recent notes: {e}"))
}

#[tauri::command]
pub fn list_client_timeline_events(
  client_id: String,
  limit: Option<i64>,
  state: tauri::State<'_, DbState>,
) -> Result<Vec<ClientTimelineEvent>, String> {
  let conn = open_conn(&state.db_path)?;
  let lim = limit.unwrap_or(200).clamp(1, 500);
  let mut stmt = conn
    .prepare(
      "SELECT entity_type, action, entity_id, details, created_at
       FROM audit_logs
       WHERE (
         (entity_type = 'intake_form' AND entity_id IN (SELECT id FROM intake_forms WHERE client_id = ?1))
         OR (entity_type = 'note' AND entity_id IN (SELECT id FROM session_notes WHERE client_id = ?1))
         OR (entity_type = 'treatment_plan' AND entity_id IN (SELECT id FROM treatment_plans WHERE client_id = ?1))
         OR (entity_type = 'treatment_plan_goal' AND entity_id IN (
           SELECT g.id FROM treatment_plan_goals g
           JOIN treatment_plans p ON p.id = g.treatment_plan_id
           WHERE p.client_id = ?1
         ))
         OR (entity_type = 'treatment_plan_objective' AND entity_id IN (
           SELECT o.id FROM treatment_plan_objectives o
           JOIN treatment_plan_goals g ON g.id = o.goal_id
           JOIN treatment_plans p ON p.id = g.treatment_plan_id
           WHERE p.client_id = ?1
         ))
       )
       AND (
         (entity_type = 'intake_form' AND action IN ('created', 'updated'))
         OR (entity_type = 'note' AND action IN ('created', 'signed'))
         OR (entity_type = 'treatment_plan' AND action IN ('created', 'plan_reviewed'))
         OR (entity_type = 'treatment_plan_goal' AND action IN ('goal_progress_updated', 'progress_updated_from_note', 'updated'))
         OR (entity_type = 'treatment_plan_objective' AND action IN ('objective_progress_updated', 'progress_updated_from_note', 'updated'))
       )
       ORDER BY created_at DESC
       LIMIT ?2",
    )
    .map_err(|e| format!("failed to prepare timeline query: {e}"))?;
  let mapped = stmt
    .query_map(params![client_id, lim], |row| {
      Ok((
        row.get::<_, String>(0)?,
        row.get::<_, String>(1)?,
        row.get::<_, String>(2)?,
        row.get::<_, String>(3)?,
        row.get::<_, i64>(4)?,
      ))
    })
    .map_err(|e| format!("failed to query timeline: {e}"))?;

  let mut out = Vec::new();
  for item in mapped {
    let (entity_type, action, entity_id, details, created_at) =
      item.map_err(|e| format!("failed to read timeline row: {e}"))?;
    let (category, event_type) = match (entity_type.as_str(), action.as_str()) {
      ("note", "created") => ("Notes", "Session note created"),
      ("note", "signed") => ("Notes", "Session note signed"),
      ("intake_form", "created") => ("Intake", "Intake created"),
      ("intake_form", "updated") => ("Intake", "Intake updated"),
      ("treatment_plan", "created") => ("Treatment Plan", "Treatment plan created"),
      ("treatment_plan", "plan_reviewed") => ("Treatment Plan", "Treatment plan reviewed"),
      ("treatment_plan_goal", "goal_progress_updated") => ("Progress", "Goal reviewed/updated"),
      ("treatment_plan_goal", "progress_updated_from_note") => ("Progress", "Goal progress updated from note"),
      ("treatment_plan_goal", "updated") => ("Progress", "Goal updated"),
      ("treatment_plan_objective", "objective_progress_updated") => {
        ("Progress", "Objective reviewed/updated")
      }
      ("treatment_plan_objective", "progress_updated_from_note") => {
        ("Progress", "Objective progress updated from note")
      }
      ("treatment_plan_objective", "updated") => ("Progress", "Objective updated"),
      _ => continue,
    };
    let related_entity = match entity_type.as_str() {
      "intake_form" => Some("Intake form".to_string()),
      "note" => conn
        .query_row(
          "SELECT note_format FROM session_notes WHERE id = ?1",
          params![entity_id.clone()],
          |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten()
        .map(|fmt| format!("{} note", fmt)),
      "treatment_plan" => conn
        .query_row(
          "SELECT title FROM treatment_plans WHERE id = ?1",
          params![entity_id.clone()],
          |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten(),
      "treatment_plan_goal" => conn
        .query_row(
          "SELECT title FROM treatment_plan_goals WHERE id = ?1",
          params![entity_id.clone()],
          |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten(),
      "treatment_plan_objective" => conn
        .query_row(
          "SELECT title FROM treatment_plan_objectives WHERE id = ?1",
          params![entity_id.clone()],
          |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten(),
      _ => None,
    };
    out.push(ClientTimelineEvent {
      occurred_at: created_at,
      category: category.to_string(),
      event_type: event_type.to_string(),
      description: details,
      entity_type,
      entity_id,
      related_entity,
    });
  }
  Ok(out)
}

#[tauri::command]
pub async fn generate_soap_note(
  payload: GenerateSoapPayload,
  state: tauri::State<'_, DbState>,
) -> Result<GeneratedSoap, String> {
  let trimmed = payload.brain_dump.trim();
  if trimmed.is_empty() {
    return Err("brain dump is empty".to_owned());
  }
  let note_format = payload
    .note_format
    .clone()
    .unwrap_or_else(|| "SOAP".to_string());
  let mut extracted = extract_structured_clinical_data(trimmed);
  let theme_prompt = format!(
    "{THEME_EXTRACTION_PROMPT}\n\n---\nBrain dump:\n{trimmed}\n\nOutput only the JSON object."
  );
  // Shorter than the main draft call: best-effort only; fail fast if the engine is unreachable.
  if let Ok(theme_raw) = crate::local_ai::ollama_generate(&state.db_path, theme_prompt, 35).await {
    merge_ai_themes_json(&theme_raw, &mut extracted);
  }
  let extracted_json =
    serde_json::to_string(&extracted).map_err(|e| format!("failed to encode extracted data: {e}"))?;

  let progress_summary = open_conn(&state.db_path)
    .map(|c| compute_progress_summary_for_generate(&c, payload.note_id.as_ref(), &extracted_json))
    .unwrap_or_default();

  let style_ext = compose_style_extension(
    payload.note_style.as_deref(),
    payload.custom_style_instructions.as_deref(),
  );
  let mut system_prompt = SOAP_SYSTEM_PROMPT.to_string();
  system_prompt.push_str("\n\n");
  system_prompt.push_str(&style_ext);

  let prompt = format!(
    "{system_prompt}\n\nTarget note format: {note_format}\n\nClinical themes and markers (JSON plus local heuristics—use for coverage only; brain dump is the fact source):\n{extracted_json}\n\nTherapist brain dump:\n{trimmed}\n\n{SOAP_SYNTHESIS_FROM_THEMES}\n\nFinal check: each section ≤3 sentences (Assessment ≤2), short sentences, no banned jargon tone, no meta language, no unsupported claims; proofread for typos and duplicates. Output only the note—no preface or commentary."
  );

  if let Ok(text) = crate::local_ai::ollama_generate(&state.db_path, prompt, 180).await {
    let mut generated = if note_format == "Freeform Clinical Note" {
      parse_freeform_generated(system_prompt.clone(), &text, "local-ollama")
    } else if note_format == "SOAP" {
      let mut g = parse_soap_sections(system_prompt.clone(), &text, &note_format);
      g.extracted_data_json = extracted_json.clone();
      g
    } else {
      let mut g = parse_non_soap_generated(
        system_prompt.clone(),
        &text,
        &note_format,
        "local-ollama",
      );
      g.extracted_data_json = extracted_json.clone();
      g
    };
    generated.note_format = note_format.clone();
    generated.extracted_data_json = extracted_json.clone();
    generated.progress_summary = progress_summary.clone();
    generated.next_session_focus = build_next_session_focus(
      &extracted,
      &progress_summary,
      &generated.plan,
    );
    let conn = open_conn(&state.db_path)?;
    let entity = payload.note_id.clone().unwrap_or_else(|| "draft".to_string());
    let _ = append_audit_log(
      &conn,
      "note",
      "ai_generated",
      &entity,
      "Generated clinical note from brain dump (theme extraction + SOAP, local Ollama)",
    );
    return Ok(generated);
  }

  let mut generated = fallback_generate_clinical(system_prompt, trimmed, &note_format);
  generated.extracted_data_json = extracted_json.clone();
  generated.progress_summary = progress_summary.clone();
  generated.next_session_focus =
    build_next_session_focus(&extracted, &progress_summary, &generated.plan);
  let conn = open_conn(&state.db_path)?;
  let entity = payload.note_id.clone().unwrap_or_else(|| "draft".to_string());
  let _ = append_audit_log(
    &conn,
    "note",
    "ai_generated",
    &entity,
    "Generated SOAP from Brain Dump using local fallback",
  );
  Ok(generated)
}

#[tauri::command]
pub fn regenerate_next_session_focus(
  payload: NextSessionFocusPayload,
  state: tauri::State<'_, DbState>,
) -> Result<String, String> {
  let extracted: ExtractedClinicalData =
    serde_json::from_str(&payload.extracted_data_json).unwrap_or_else(|_| ExtractedClinicalData {
      symptoms: vec![],
      stressors: vec![],
      interventions_used: vec![],
      functional_impact: vec![],
      progress_indicators: vec![],
      relational_patterns: vec![],
      cognitive_patterns: vec![],
      developmental_origins: vec![],
      clinical_concepts_discussed: vec![],
    });
  let out = build_next_session_focus(
    &extracted,
    payload.progress_summary.trim(),
    payload.plan.trim(),
  );
  if let Some(ref nid) = payload.note_id {
    if !nid.trim().is_empty() {
      let conn = open_conn(&state.db_path)?;
      append_audit_log(
        &conn,
        "note",
        "next_session_focus_regenerated",
        nid,
        "Regenerated next session focus locally from extracted markers, progress summary, and plan",
      )?;
    }
  }
  Ok(out)
}

#[tauri::command]
pub async fn refine_soap_note(
  payload: RefineSoapPayload,
  state: tauri::State<'_, DbState>,
) -> Result<GeneratedSoap, String> {
  let current = payload.current_soap_text.trim();
  let note_format = payload
    .note_format
    .clone()
    .unwrap_or_else(|| "SOAP".to_string());
  if current.is_empty() {
    return Err("current soap note is empty".to_owned());
  }

  let mode_instruction = refinement_mode_instruction(payload.mode.as_str());
  let style_ext = compose_style_extension(
    payload.note_style.as_deref(),
    payload.custom_style_instructions.as_deref(),
  );
  let system_prompt = format!(
    "{SOAP_SYSTEM_PROMPT}\n\nAdditional refinement instruction: {mode_instruction}\n\n{style_ext}"
  );
  let prompt = if note_format == "Freeform Clinical Note" {
    format!(
      "{system_prompt}\n\nNote format: {note_format}\n\nCurrent clinical note:\n{current}\n\nReturn only the revised narrative: short paragraphs, plain therapist chart voice, no academic filler, no meta commentary, no new facts. Fix typos and duplicate words. No preface."
    )
  } else {
    let heading_labels = headings_list(&note_format).join(", ");
    format!(
      "{system_prompt}\n\nNote format: {note_format}\n\nCurrent clinical note:\n{current}\n\nReturn only the revised note. Headings in order, each on its own line ending with a colon, then the section body: {heading_labels}. Each section 1–3 sentences (Assessment 1–2); short simple sentences; plain clinical language; no jargon filler; no meta text; no new facts. Fix typos and duplicate words. No preface."
    )
  };

  let text = crate::local_ai::ollama_generate(&state.db_path, prompt, 300).await.map_err(|e| {
    format!(
      "{e} Use Smart Notes setup in Notes to fix this. The note was not changed."
    )
  })?;

  let refined = if note_format == "Freeform Clinical Note" {
    parse_freeform_generated(system_prompt.clone(), &text, "local-ollama")
  } else if note_format == "SOAP" {
    parse_soap_sections(system_prompt.clone(), &text, &note_format)
  } else {
    parse_non_soap_generated(
      system_prompt.clone(),
      &text,
      &note_format,
      "local-ollama",
    )
  };
  let conn = open_conn(&state.db_path)?;
  let entity = payload.note_id.clone().unwrap_or_else(|| "draft".to_string());
  let _ = append_audit_log(&conn, "note", "ai_refined", &entity, "Refined SOAP note");
  Ok(refined)
}

#[tauri::command]
pub fn transcribe_audio_locally(
  payload: TranscribeAudioPayload,
  state: tauri::State<'_, DbState>,
) -> Result<LocalTranscription, String> {
  let audio_bytes = base64::engine::general_purpose::STANDARD
    .decode(&payload.audio_base64)
    .map_err(|e| format!("failed to decode audio payload: {e}"))?;
  if audio_bytes.is_empty() {
    return Err("audio payload is empty".to_owned());
  }

  // TODO(whisper.cpp): write bytes to temp file and call local whisper.cpp binding.
  // This placeholder remains strictly local and does not send audio externally.
  let transcript_text = format!(
    "Local transcript placeholder. Audio received: {} bytes ({}). Review and edit before saving.",
    audio_bytes.len(),
    payload
      .mime_type
      .clone()
      .unwrap_or_else(|| "unknown-type".to_string())
  );

  let conn = open_conn(&state.db_path)?;
  let entity = payload.note_id.clone().unwrap_or_else(|| "draft".to_string());
  let _ = append_audit_log(
    &conn,
    "note",
    "audio_transcribed",
    &entity,
    "Transcribed audio locally (placeholder whisper integration)",
  );

  Ok(LocalTranscription {
    transcript_text,
    engine: "local-whisper-placeholder".to_string(),
    source: payload
      .file_name
      .unwrap_or_else(|| "recorded-audio".to_string()),
  })
}

#[tauri::command]
pub fn create_soap_version(
  note_id: String,
  generated_soap_text: String,
  subjective: String,
  objective: String,
  assessment: String,
  plan: String,
  source_action: String,
  state: tauri::State<'_, DbState>,
) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let (nf, ex, nxf) = conn
    .query_row(
      "SELECT note_format, extracted_data_json, next_session_focus FROM session_notes WHERE id = ?1",
      params![note_id.clone()],
      |row| {
        Ok((
          row.get::<_, String>(0)?,
          row.get::<_, String>(1)?,
          row.get::<_, String>(2)?,
        ))
      },
    )
    .optional()
    .map_err(|e| format!("failed to read note for version snapshot: {e}"))?
    .unwrap_or_else(|| ("SOAP".to_string(), "{}".to_string(), String::new()));
  create_soap_version_snapshot(
    &conn,
    &note_id,
    &generated_soap_text,
    &subjective,
    &objective,
    &assessment,
    &plan,
    &source_action,
    false,
    Some(nf.as_str()),
    Some(ex.as_str()),
    Some(nxf.as_str()),
  )?;
  append_audit_log(
    &conn,
    "note_version",
    "created",
    &note_id,
    "Created SOAP version snapshot",
  )?;
  Ok(())
}

#[tauri::command]
pub fn list_soap_versions(note_id: String, state: tauri::State<'_, DbState>) -> Result<Vec<SoapVersion>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, note_id, generated_soap_text, subjective, objective, assessment, plan, source_action, is_current, note_format, extracted_data_json, next_session_focus, created_at
       FROM soap_note_versions
       WHERE note_id = ?1
       ORDER BY created_at DESC",
    )
    .map_err(|e| format!("failed to prepare soap versions query: {e}"))?;

  let mapped = stmt
    .query_map(params![note_id], |row| {
      Ok(SoapVersion {
        id: row.get(0)?,
        note_id: row.get(1)?,
        generated_soap_text: row.get(2)?,
        subjective: row.get(3)?,
        objective: row.get(4)?,
        assessment: row.get(5)?,
        plan: row.get(6)?,
        source_action: row.get(7)?,
        is_current: row.get::<_, i64>(8)? == 1,
        note_format: row.get(9)?,
        extracted_data_json: row.get(10)?,
        next_session_focus: row.get(11)?,
        created_at: row.get(12)?,
      })
    })
    .map_err(|e| format!("failed to query soap versions: {e}"))?;

  mapped
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("failed to read soap versions: {e}"))
}

#[tauri::command]
pub fn set_current_soap_version(
  note_id: String,
  version_id: String,
  state: tauri::State<'_, DbState>,
) -> Result<SessionNote, String> {
  let conn = open_conn(&state.db_path)?;

  let version: Option<(String, String, String, String, String)> = conn
    .query_row(
      "SELECT generated_soap_text, subjective, objective, assessment, plan
       FROM soap_note_versions
       WHERE id = ?1 AND note_id = ?2",
      params![version_id, note_id.clone()],
      |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
    )
    .optional()
    .map_err(|e| format!("failed to load selected version: {e}"))?;

  let (generated, subjective, objective, assessment, plan) =
    version.ok_or_else(|| "version not found".to_owned())?;

  let now = now_unix();
  conn
    .execute(
      "UPDATE session_notes
       SET generated_soap_text = ?1, subjective = ?2, objective = ?3, assessment = ?4, plan = ?5, updated_at = ?6
       WHERE id = ?7",
      params![generated, subjective, objective, assessment, plan, now, note_id.clone()],
    )
    .map_err(|e| format!("failed to apply selected version: {e}"))?;

  conn
    .execute(
      "UPDATE soap_note_versions SET is_current = 0 WHERE note_id = ?1",
      params![note_id.clone()],
    )
    .map_err(|e| format!("failed clearing current flags: {e}"))?;
  conn
    .execute(
      "UPDATE soap_note_versions SET is_current = 1 WHERE id = ?1 AND note_id = ?2",
      params![version_id, note_id.clone()],
    )
    .map_err(|e| format!("failed marking current version: {e}"))?;

  append_audit_log(
    &conn,
    "note_version",
    "set_current",
    &note_id,
    "Applied historical SOAP version as current",
  )?;

  conn
    .query_row(
      &format!("{SESSION_NOTE_SELECT} WHERE id = ?1"),
      params![note_id],
      session_note_from_row,
    )
    .map_err(|e| format!("failed reading current note after version apply: {e}"))
}

#[tauri::command]
pub fn sign_session_note(note_id: String, state: tauri::State<'_, DbState>) -> Result<SessionNote, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE session_notes
       SET signed_at = ?1, updated_at = ?2
       WHERE id = ?3 AND deleted_at IS NULL",
      params![now, now, note_id.clone()],
    )
    .map_err(|e| format!("failed to sign note: {e}"))?;
  if changed == 0 {
    return Err("note not found".to_owned());
  }

  append_audit_log(&conn, "note", "signed", &note_id, "Signed and locked note")?;

  conn
    .query_row(
      &format!("{SESSION_NOTE_SELECT} WHERE id = ?1"),
      params![note_id],
      session_note_from_row,
    )
    .map_err(|e| format!("failed to read signed note: {e}"))
}

#[tauri::command]
pub fn unlock_session_note(
  note_id: String,
  state: tauri::State<'_, DbState>,
) -> Result<SessionNote, String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE session_notes
       SET signed_at = NULL, updated_at = ?1
       WHERE id = ?2 AND deleted_at IS NULL",
      params![now, note_id.clone()],
    )
    .map_err(|e| format!("failed to unlock note: {e}"))?;
  if changed == 0 {
    return Err("note not found".to_owned());
  }
  append_audit_log(&conn, "note", "unlocked", &note_id, "Unlocked signed note")?;

  conn
    .query_row(
      &format!("{SESSION_NOTE_SELECT} WHERE id = ?1"),
      params![note_id],
      session_note_from_row,
    )
    .map_err(|e| format!("failed to read unlocked note: {e}"))
}

#[tauri::command]
pub fn delete_session_note(note_id: String, state: tauri::State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE session_notes SET deleted_at = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
      params![now, now, note_id],
    )
    .map_err(|e| format!("failed to soft-delete note: {e}"))?;

  if changed == 0 {
    return Err("note not found".to_owned());
  }

  append_audit_log(&conn, "note", "deleted", &note_id, "Soft-deleted note")?;
  Ok(())
}

#[tauri::command]
pub fn restore_session_note(note_id: String, state: tauri::State<'_, DbState>) -> Result<(), String> {
  let conn = open_conn(&state.db_path)?;
  let now = now_unix();
  let changed = conn
    .execute(
      "UPDATE session_notes SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NOT NULL",
      params![now, note_id],
    )
    .map_err(|e| format!("failed to restore note: {e}"))?;

  if changed == 0 {
    return Err("note not found for restore".to_owned());
  }

  append_audit_log(&conn, "note", "restored", &note_id, "Restored soft-deleted note")?;
  Ok(())
}

#[tauri::command]
pub fn list_audit_logs(state: tauri::State<'_, DbState>) -> Result<Vec<AuditLog>, String> {
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, entity_type, action, entity_id, details, created_at
       FROM audit_logs
       ORDER BY created_at DESC
       LIMIT 200",
    )
    .map_err(|e| format!("failed to prepare audit query: {e}"))?;

  let mapped = stmt
    .query_map([], |row| {
      Ok(AuditLog {
        id: row.get(0)?,
        entity_type: row.get(1)?,
        action: row.get(2)?,
        entity_id: row.get(3)?,
        details: row.get(4)?,
        created_at: row.get(5)?,
      })
    })
    .map_err(|e| format!("failed to query audit logs: {e}"))?;

  mapped
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("failed to read audit logs: {e}"))
}

#[derive(Debug, Deserialize)]
pub struct EntityAuditTrailParams {
  pub entity_type: String,
  pub entity_id: String,
  #[serde(default)]
  pub limit: Option<i64>,
}

#[tauri::command]
pub fn list_entity_audit_trail(
  params: EntityAuditTrailParams,
  state: tauri::State<'_, DbState>,
) -> Result<Vec<AuditLog>, String> {
  let entity_type = params.entity_type.trim();
  let entity_id = params.entity_id.trim();
  if entity_type.is_empty() || entity_id.is_empty() {
    return Err("entity_type and entity_id are required".to_string());
  }
  let limit = params.limit.unwrap_or(40).clamp(1, 200);
  let conn = open_conn(&state.db_path)?;
  let mut stmt = conn
    .prepare(
      "SELECT id, entity_type, action, entity_id, details, created_at
       FROM audit_logs
       WHERE entity_type = ?1 AND entity_id = ?2
       ORDER BY created_at DESC
       LIMIT ?3",
    )
    .map_err(|e| format!("failed to prepare entity audit query: {e}"))?;
  let mapped = stmt
    .query_map(params![entity_type, entity_id, limit], |row| {
      Ok(AuditLog {
        id: row.get(0)?,
        entity_type: row.get(1)?,
        action: row.get(2)?,
        entity_id: row.get(3)?,
        details: row.get(4)?,
        created_at: row.get(5)?,
      })
    })
    .map_err(|e| format!("failed to query entity audit trail: {e}"))?;
  mapped
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| format!("failed to read entity audit trail: {e}"))
}

#[derive(Debug, Deserialize)]
pub struct LogIntakeTreatmentDraftPayload {
  pub client_id: String,
  #[serde(default)]
  pub intake_form_id: Option<String>,
  #[serde(default)]
  pub treatment_plan_id: Option<String>,
  pub action: String,
  pub item_kind: String,
  pub details: String,
}

#[derive(Debug, Deserialize)]
pub struct LogCompassWorkflowPayload {
  pub action: String,
  pub entity_type: String,
  pub entity_id: String,
  pub details: String,
}

fn clamp_audit_text(s: &str, max: usize) -> String {
  let t = s.trim();
  if t.chars().count() <= max {
    return t.to_string();
  }
  let mut out = String::new();
  for ch in t.chars().take(max.saturating_sub(1)) {
    out.push(ch);
  }
  out.push('…');
  out
}

/// Audit trail for locally generated treatment-plan draft suggestions from intake (review only).
#[tauri::command]
pub fn log_intake_treatment_draft_audit(
  payload: LogIntakeTreatmentDraftPayload,
  state: tauri::State<'_, DbState>,
) -> Result<(), String> {
  let action = payload.action.trim().to_lowercase();
  if !matches!(action.as_str(), "generated" | "accepted" | "dismissed") {
    return Err("invalid draft audit action".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let entity_id = payload
    .intake_form_id
    .as_deref()
    .filter(|s| !s.is_empty())
    .unwrap_or(&payload.client_id)
    .to_string();
  let plan_note = match payload.treatment_plan_id.as_deref() {
    Some(p) if !p.trim().is_empty() => format!("plan_id={} ", p.trim()),
    _ => String::new(),
  };
  let details = format!(
    "{plan_note}item_kind={} {}",
    payload.item_kind.trim(),
    clamp_audit_text(&payload.details, 400)
  );
  append_audit_log(
    &conn,
    "intake_treatment_draft",
    &action,
    &entity_id,
    &details,
  )?;
  Ok(())
}

/// Audit trail for Clinical Compass send-to-workflow actions.
#[tauri::command]
pub fn log_compass_workflow_action(
  payload: LogCompassWorkflowPayload,
  state: tauri::State<'_, DbState>,
) -> Result<(), String> {
  let action = payload.action.trim().to_lowercase();
  if !matches!(
    action.as_str(),
    "compass_phrase_inserted"
      | "compass_treatment_idea_inserted"
      | "compass_prompt_saved"
      | "billing_session_selected"
      | "invoice_created_from_appointment"
      | "claim_created_from_appointment"
      | "eligibility_checked"
      | "claim_submitted"
      | "payment_report_imported"
      | "payment_posted"
      | "billing_item_marked_needs_review"
  ) {
    return Err("invalid workflow audit action".to_string());
  }
  let conn = open_conn(&state.db_path)?;
  let details = clamp_audit_text(&payload.details, 400);
  append_audit_log(
    &conn,
    payload.entity_type.trim(),
    &action,
    payload.entity_id.trim(),
    &details,
  )?;
  Ok(())
}

#[tauri::command]
pub fn get_db_info(state: tauri::State<'_, DbState>) -> Result<DbInfo, String> {
  let metadata = fs::metadata(&state.db_path);
  let (db_exists, db_size_bytes) = match metadata {
    Ok(meta) => (true, meta.len()),
    Err(err) if err.kind() == ErrorKind::NotFound => (false, 0),
    Err(err) => return Err(format!("failed to read db metadata: {err}")),
  };

  Ok(DbInfo {
    db_path: state.db_path.to_string_lossy().to_string(),
    db_exists,
    db_size_bytes,
    backup_dir: state.backup_dir.to_string_lossy().to_string(),
  })
}

#[tauri::command]
pub fn list_backups(state: tauri::State<'_, DbState>) -> Result<Vec<BackupFileInfo>, String> {
  let mut backups = Vec::new();
  let entries =
    fs::read_dir(&state.backup_dir).map_err(|e| format!("failed to read backup dir: {e}"))?;

  for entry in entries {
    let entry = entry.map_err(|e| format!("failed reading backup entry: {e}"))?;
    let path = entry.path();
    if !path.is_file() {
      continue;
    }
    if path.extension().and_then(|e| e.to_str()) != Some("sqlite3") {
      continue;
    }
    let meta =
      fs::metadata(&path).map_err(|e| format!("failed reading backup metadata: {e}"))?;
    let modified = meta.modified().ok();
    let modified_at_unix = modified
      .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
      .map(|d| d.as_secs() as i64)
      .unwrap_or(0);

    let file_name = path
      .file_name()
      .and_then(|n| n.to_str())
      .unwrap_or("unknown.sqlite3")
      .to_owned();
    backups.push(BackupFileInfo {
      file_name,
      file_path: path.to_string_lossy().to_string(),
      size_bytes: meta.len(),
      modified_at_unix,
    });
  }

  backups.sort_by(|a, b| b.modified_at_unix.cmp(&a.modified_at_unix));
  Ok(backups)
}

#[tauri::command]
pub fn create_backup(state: tauri::State<'_, DbState>) -> Result<String, String> {
  let timestamp = now_unix();
  let file_name = format!("nonlinear_ehr_backup_{timestamp}.sqlite3");
  let backup_path = state.backup_dir.join(file_name);

  fs::copy(&state.db_path, &backup_path).map_err(|e| format!("failed to create backup: {e}"))?;

  let conn = open_conn(&state.db_path)?;
  append_audit_log(
    &conn,
    "system",
    "backup_created",
    "database",
    &format!(
      "Created local backup at {}",
      backup_path.to_string_lossy()
    ),
  )?;

  Ok(backup_path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn restore_from_backup(
  payload: RestoreBackupPayload,
  state: tauri::State<'_, DbState>,
) -> Result<(), String> {
  let source_path = PathBuf::from(&payload.backup_path);
  if !source_path.exists() {
    return Err("backup file not found".to_owned());
  }
  if !source_path.is_file() {
    return Err("backup path is not a file".to_owned());
  }
  if source_path == state.db_path {
    return Err("backup path must be different from active database".to_owned());
  }

  let pre_restore_file = format!("pre_restore_{}.sqlite3", now_unix());
  let pre_restore_path = state.backup_dir.join(pre_restore_file);
  let _ = fs::copy(&state.db_path, &pre_restore_path);

  fs::copy(&source_path, &state.db_path).map_err(|e| format!("failed to restore db: {e}"))?;

  let conn = open_conn(&state.db_path)?;
  apply_migrations(&conn)?;
  append_audit_log(
    &conn,
    "system",
    "backup_restored",
    "database",
    &format!("Restored local backup from {}", source_path.to_string_lossy()),
  )?;

  Ok(())
}
