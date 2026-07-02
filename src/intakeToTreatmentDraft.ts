/**
 * Local, rule-based draft treatment plan suggestions from clinician intake.
 * Does not call external services or infer diagnoses.
 */

import { INTAKE_SYMPTOM_GROUPS, parseSymptomsCheckedJson } from './intakeSymptomChecklist'

export type IntakeForTreatmentDraft = {
  presenting_concerns: string
  client_stated_goals: string
  symptoms_checked_json: string
  functional_impact: string
  strengths_protective_factors: string
  barriers: string
  diagnosis_or_clinical_focus: string
  clinician_summary: string
}

export type DraftGoalSuggestion = {
  sid: string
  title: string
}

export type DraftObjectiveSuggestion = {
  sid: string
  title: string
  /** Draft goal sid this objective was written to pair with (for default attach). */
  parentDraftGoalSid: string
}

export type DraftInterventionSuggestion = {
  sid: string
  title: string
  parentDraftGoalSid: string
}

export type TreatmentPlanDraftBundle = {
  goals: DraftGoalSuggestion[]
  objectives: DraftObjectiveSuggestion[]
  interventions: DraftInterventionSuggestion[]
}

function clip(s: string, max: number): string {
  const t = s.trim().replace(/\s+/g, ' ')
  if (!t) return ''
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

function hasText(s: string): boolean {
  return s.trim().length > 0
}

function symptomGroupsByCheckCount(symptomsJson: string): { sid: string; label: string; count: number }[] {
  const parsed = parseSymptomsCheckedJson(symptomsJson)
  const out: { sid: string; label: string; count: number }[] = []
  for (const g of INTAKE_SYMPTOM_GROUPS) {
    let count = 0
    for (const sym of g.symptoms) {
      if (parsed.checked[sym.id]) count += 1
    }
    if (count > 0) out.push({ sid: g.id, label: g.label, count })
  }
  out.sort((a, b) => b.count - a.count)
  return out
}

export function hasDraftableIntakeContent(intake: IntakeForTreatmentDraft): boolean {
  if (symptomGroupsByCheckCount(intake.symptoms_checked_json).length > 0) return true
  return (
    hasText(intake.presenting_concerns) ||
    hasText(intake.client_stated_goals) ||
    hasText(intake.functional_impact) ||
    hasText(intake.strengths_protective_factors) ||
    hasText(intake.barriers) ||
    hasText(intake.diagnosis_or_clinical_focus) ||
    hasText(intake.clinician_summary)
  )
}

/**
 * Produces 1–3 goals, 2–5 objectives, 2–5 interventions using only intake-derived themes
 * and neutral collaborative wording.
 */
export function generateTreatmentPlanDraftFromIntake(
  intake: IntakeForTreatmentDraft,
): TreatmentPlanDraftBundle {
  const goals: DraftGoalSuggestion[] = []
  const groups = symptomGroupsByCheckCount(intake.symptoms_checked_json)

  if (hasText(intake.client_stated_goals)) {
    goals.push({
      sid: 'dg0',
      title: `Collaborate on client-stated goals documented in intake: ${clip(intake.client_stated_goals, 130)}`,
    })
  }
  if (goals.length < 3 && hasText(intake.presenting_concerns)) {
    goals.push({
      sid: `dg${goals.length}`,
      title: `Reduce distress and build skills related to presenting concerns described in intake: ${clip(intake.presenting_concerns, 130)}`,
    })
  }
  for (const g of groups) {
    if (goals.length >= 3) break
    goals.push({
      sid: `dg${goals.length}`,
      title: `Develop coping strategies and supports aligned with ${g.label} areas endorsed in the intake symptom checklist.`,
    })
  }
  if (goals.length < 3 && hasText(intake.diagnosis_or_clinical_focus)) {
    goals.push({
      sid: `dg${goals.length}`,
      title: `Organize treatment priorities around the clinical focus recorded in intake (not a diagnosis): ${clip(intake.diagnosis_or_clinical_focus, 120)}`,
    })
  }
  if (goals.length < 3 && hasText(intake.strengths_protective_factors)) {
    goals.push({
      sid: `dg${goals.length}`,
      title: `Leverage strengths and protective factors noted in intake to support sustainable change: ${clip(intake.strengths_protective_factors, 110)}`,
    })
  }
  if (goals.length === 0 && (hasText(intake.functional_impact) || hasText(intake.clinician_summary))) {
    const basis = hasText(intake.functional_impact)
      ? clip(intake.functional_impact, 100)
      : clip(intake.clinician_summary, 100)
    goals.push({
      sid: 'dg0',
      title: `Improve day-to-day functioning using themes documented in intake: ${basis}`,
    })
  }

  const goalSids = goals.map((g) => g.sid)
  const pickGoalSid = (i: number) => {
    const n = goalSids.length
    if (n === 0) return 'dg0'
    return goalSids[i % n]!
  }

  const objectivePool: string[] = []
  if (hasText(intake.functional_impact)) {
    objectivePool.push(
      'Client will choose one functional impact area named in intake and co-write a measurable weekly target with the clinician.',
    )
  }
  if (hasText(intake.barriers)) {
    objectivePool.push(
      'Client will identify one barrier listed in intake and experiment with one small adjustment before the next session.',
    )
  }
  if (hasText(intake.strengths_protective_factors)) {
    objectivePool.push(
      'Client will apply one strength or protective factor from intake between sessions and report what changed.',
    )
  }
  if (groups.length > 0) {
    objectivePool.push(
      'Client will practice one self-management skill tied to an intake checklist theme and rate usefulness with the clinician.',
    )
  }
  if (hasText(intake.diagnosis_or_clinical_focus)) {
    objectivePool.push(
      'Client and clinician will track agreed session-to-session markers that match the clinical focus described in intake.',
    )
  }
  objectivePool.push(
    'Client will complete a brief weekly review of progress on intake-derived priorities before each appointment.',
  )
  objectivePool.push(
    'Client will share one real-world example of a challenge reflected in intake and co-plan one response strategy.',
  )

  const seenObj = new Set<string>()
  const objectives: DraftObjectiveSuggestion[] = []
  let oi = 0
  for (const t of objectivePool) {
    if (objectives.length >= 5) break
    if (seenObj.has(t)) continue
    seenObj.add(t)
    objectives.push({
      sid: `do${oi}`,
      title: t,
      parentDraftGoalSid: pickGoalSid(oi),
    })
    oi += 1
  }
  while (objectives.length < 2 && goalSids.length > 0) {
    objectives.push({
      sid: `do${oi}`,
      title:
        'Client will revisit intake goals with the clinician and adjust one measurable action step for the coming week.',
      parentDraftGoalSid: pickGoalSid(oi),
    })
    oi += 1
  }

  const interventionPool: string[] = []
  interventionPool.push(
    'Psychoeducation and skills practice aligned with symptom checklist themes the client selected in intake, using client examples only.',
  )
  interventionPool.push(
    'Collaborative problem-solving focused on barriers explicitly documented in intake, without introducing new problem areas.',
  )
  if (hasText(intake.functional_impact)) {
    interventionPool.push(
      'Session check-in on functional impact areas from intake with client-chosen indicators of progress.',
    )
  }
  if (hasText(intake.strengths_protective_factors)) {
    interventionPool.push(
      'In-session rehearsal of coping responses that build on strengths listed in intake.',
    )
  }
  interventionPool.push(
    'Grounding or regulation strategies matched to nervous-system themes reflected in intake, paced collaboratively.',
  )
  interventionPool.push(
    'Review of between-session practice related only to intake-stated goals and concerns.',
  )

  const seenInv = new Set<string>()
  const interventions: DraftInterventionSuggestion[] = []
  let ii = 0
  for (const t of interventionPool) {
    if (interventions.length >= 5) break
    if (seenInv.has(t)) continue
    seenInv.add(t)
    interventions.push({
      sid: `di${ii}`,
      title: t,
      parentDraftGoalSid: pickGoalSid(ii + 1),
    })
    ii += 1
  }
  while (interventions.length < 2 && goalSids.length > 0) {
    interventions.push({
      sid: `di${ii}`,
      title:
        'Reflective dialogue each session on intake priorities, inviting the client to correct or refine wording as needed.',
      parentDraftGoalSid: pickGoalSid(ii),
    })
    ii += 1
  }

  return { goals, objectives, interventions }
}
