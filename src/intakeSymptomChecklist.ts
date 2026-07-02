/** Stable symptom IDs for `symptoms_checked_json` (clinician checklist, not diagnosis). */

export type SymptomItemDef = {
  id: string
  label: string
}

export type SymptomGroupDef = {
  id: string
  label: string
  symptoms: SymptomItemDef[]
}

export const INTAKE_SYMPTOM_GROUPS: SymptomGroupDef[] = [
  {
    id: 'anxiety',
    label: 'Anxiety',
    symptoms: [
      { id: 'anxiety.excessive_worry', label: 'Excessive worry' },
      { id: 'anxiety.panic_attacks', label: 'Panic attacks' },
      { id: 'anxiety.avoidance', label: 'Avoidance' },
      { id: 'anxiety.racing_thoughts', label: 'Racing thoughts' },
      { id: 'anxiety.restlessness', label: 'Restlessness' },
      { id: 'anxiety.physical_tension', label: 'Physical tension' },
      { id: 'anxiety.social_anxiety', label: 'Social anxiety' },
      { id: 'anxiety.phobias', label: 'Phobias' },
    ],
  },
  {
    id: 'depression',
    label: 'Depression',
    symptoms: [
      { id: 'depression.low_mood', label: 'Low mood' },
      { id: 'depression.loss_of_interest', label: 'Loss of interest' },
      { id: 'depression.low_motivation', label: 'Low motivation' },
      { id: 'depression.fatigue', label: 'Fatigue' },
      { id: 'depression.sleep_changes', label: 'Sleep changes' },
      { id: 'depression.appetite_changes', label: 'Appetite changes' },
      {
        id: 'depression.guilt_worthlessness',
        label: 'Feelings of guilt/worthlessness',
      },
      {
        id: 'depression.difficulty_concentrating',
        label: 'Difficulty concentrating',
      },
    ],
  },
  {
    id: 'trauma_stress',
    label: 'Trauma / Stress',
    symptoms: [
      { id: 'trauma_stress.intrusive_memories', label: 'Intrusive memories' },
      { id: 'trauma_stress.nightmares', label: 'Nightmares' },
      { id: 'trauma_stress.hypervigilance', label: 'Hypervigilance' },
      {
        id: 'trauma_stress.avoidance_reminders',
        label: 'Avoidance of reminders',
      },
      { id: 'trauma_stress.emotional_numbing', label: 'Emotional numbing' },
      { id: 'trauma_stress.startle_response', label: 'Startle response' },
      { id: 'trauma_stress.dissociation', label: 'Dissociation' },
      { id: 'trauma_stress.shame_self_blame', label: 'Shame/self-blame' },
    ],
  },
  {
    id: 'adhd',
    label: 'ADHD / Executive Functioning',
    symptoms: [
      {
        id: 'adhd.difficulty_starting_tasks',
        label: 'Difficulty starting tasks',
      },
      {
        id: 'adhd.difficulty_finishing_tasks',
        label: 'Difficulty finishing tasks',
      },
      { id: 'adhd.time_blindness', label: 'Time blindness' },
      { id: 'adhd.disorganization', label: 'Disorganization' },
      { id: 'adhd.forgetfulness', label: 'Forgetfulness' },
      { id: 'adhd.impulsivity', label: 'Impulsivity' },
      {
        id: 'adhd.emotional_dysregulation',
        label: 'Emotional dysregulation',
      },
      { id: 'adhd.task_paralysis', label: 'Task paralysis' },
    ],
  },
  {
    id: 'autism_nd',
    label: 'Autism / Neurodivergent Support',
    symptoms: [
      { id: 'autism_nd.sensory_sensitivity', label: 'Sensory sensitivity' },
      { id: 'autism_nd.social_exhaustion', label: 'Social exhaustion' },
      { id: 'autism_nd.masking', label: 'Masking' },
      {
        id: 'autism_nd.difficulty_transitions',
        label: 'Difficulty with transitions',
      },
      { id: 'autism_nd.shutdowns', label: 'Shutdowns' },
      { id: 'autism_nd.meltdowns', label: 'Meltdowns' },
      { id: 'autism_nd.rigid_routines', label: 'Rigid routines' },
      {
        id: 'autism_nd.communication_differences',
        label: 'Communication differences',
      },
    ],
  },
  {
    id: 'mood_bipolar',
    label: 'Mood / Bipolar-Spectrum Concerns',
    symptoms: [
      { id: 'mood_bipolar.mood_swings', label: 'Mood swings' },
      { id: 'mood_bipolar.irritability', label: 'Irritability' },
      { id: 'mood_bipolar.increased_energy', label: 'Increased energy' },
      {
        id: 'mood_bipolar.decreased_need_for_sleep',
        label: 'Decreased need for sleep',
      },
      {
        id: 'mood_bipolar.racing_thoughts',
        label: 'Racing thoughts',
      },
      { id: 'mood_bipolar.impulsivity', label: 'Impulsivity' },
      {
        id: 'mood_bipolar.elevated_mood_periods',
        label: 'Periods of elevated mood',
      },
    ],
  },
  {
    id: 'ocd',
    label: 'OCD / Intrusive Thoughts',
    symptoms: [
      { id: 'ocd.intrusive_thoughts', label: 'Intrusive thoughts' },
      { id: 'ocd.compulsions', label: 'Compulsions' },
      { id: 'ocd.reassurance_seeking', label: 'Reassurance seeking' },
      { id: 'ocd.checking', label: 'Checking' },
      { id: 'ocd.contamination_fears', label: 'Contamination fears' },
      { id: 'ocd.rumination', label: 'Rumination' },
      { id: 'ocd.mental_rituals', label: 'Mental rituals' },
    ],
  },
  {
    id: 'somatic',
    label: 'Somatic / Nervous System',
    symptoms: [
      { id: 'somatic.muscle_tension', label: 'Muscle tension' },
      { id: 'somatic.gi_distress', label: 'GI distress' },
      { id: 'somatic.headaches', label: 'Headaches' },
      { id: 'somatic.chest_tightness', label: 'Chest tightness' },
      { id: 'somatic.shortness_of_breath', label: 'Shortness of breath' },
      { id: 'somatic.dizziness', label: 'Dizziness' },
      { id: 'somatic.freeze_response', label: 'Freeze response' },
      {
        id: 'somatic.disconnected_from_body',
        label: 'Feeling disconnected from body',
      },
    ],
  },
]

export type SymptomsCheckedJsonV1 = {
  version: 1
  checked: Record<string, boolean>
  groupNotes: Record<string, string>
  otherSymptoms: string
}

export function emptySymptomsJson(): SymptomsCheckedJsonV1 {
  return { version: 1, checked: {}, groupNotes: {}, otherSymptoms: '' }
}

export function parseSymptomsCheckedJson(raw: string): SymptomsCheckedJsonV1 {
  const fallback = emptySymptomsJson()
  if (!raw || raw.trim() === '') return fallback
  try {
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object') return fallback
    const o = v as Record<string, unknown>
    if (o.version !== 1) {
      const checked =
        o.checked && typeof o.checked === 'object' && !Array.isArray(o.checked)
          ? (o.checked as Record<string, boolean>)
          : {}
      const groupNotes =
        o.groupNotes &&
        typeof o.groupNotes === 'object' &&
        !Array.isArray(o.groupNotes)
          ? (o.groupNotes as Record<string, string>)
          : {}
      const otherSymptoms =
        typeof o.otherSymptoms === 'string' ? o.otherSymptoms : ''
      return { version: 1, checked, groupNotes, otherSymptoms }
    }
    return {
      version: 1,
      checked:
        typeof o.checked === 'object' &&
        o.checked !== null &&
        !Array.isArray(o.checked)
          ? (o.checked as Record<string, boolean>)
          : {},
      groupNotes:
        typeof o.groupNotes === 'object' &&
        o.groupNotes !== null &&
        !Array.isArray(o.groupNotes)
          ? (o.groupNotes as Record<string, string>)
          : {},
      otherSymptoms:
        typeof o.otherSymptoms === 'string' ? o.otherSymptoms : '',
    }
  } catch {
    return fallback
  }
}

export function stringifySymptomsCheckedJson(data: SymptomsCheckedJsonV1): string {
  return JSON.stringify(data)
}
