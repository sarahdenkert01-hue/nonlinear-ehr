/** Clinical note format helpers: parse ↔ build ↔ legacy SOAP column mapping. */

export const NOTE_STYLES = ['Concise', 'Balanced', 'Detailed'] as const
export type NoteStyle = (typeof NOTE_STYLES)[number]

export type FormatField = { key: string; heading: string; label: string }

const FORMAT_FIELDS: Record<string, FormatField[]> = {
  SOAP: [
    { key: 'subjective', heading: 'Subjective', label: 'Subjective' },
    { key: 'objective', heading: 'Objective', label: 'Objective' },
    { key: 'assessment', heading: 'Assessment', label: 'Assessment' },
    { key: 'plan', heading: 'Plan', label: 'Plan' },
  ],
  DAP: [
    { key: 'data', heading: 'Data', label: 'Data' },
    { key: 'assessment', heading: 'Assessment', label: 'Assessment' },
    { key: 'plan', heading: 'Plan', label: 'Plan' },
  ],
  BIRP: [
    { key: 'behavior', heading: 'Behavior', label: 'Behavior' },
    { key: 'intervention', heading: 'Intervention', label: 'Intervention' },
    { key: 'response', heading: 'Response', label: 'Response' },
    { key: 'plan', heading: 'Plan', label: 'Plan' },
  ],
  GIRP: [
    { key: 'goal', heading: 'Goal', label: 'Goal' },
    { key: 'intervention', heading: 'Intervention', label: 'Intervention' },
    { key: 'response', heading: 'Response', label: 'Response' },
    { key: 'plan', heading: 'Plan', label: 'Plan' },
  ],
  SIRP: [
    { key: 'situation', heading: 'Situation', label: 'Situation' },
    { key: 'intervention', heading: 'Intervention', label: 'Intervention' },
    { key: 'response', heading: 'Response', label: 'Response' },
    { key: 'plan', heading: 'Plan', label: 'Plan' },
  ],
  'Freeform Clinical Note': [],
}

export function getFormatFieldDefinitions(format: string): FormatField[] {
  return FORMAT_FIELDS[format] ?? FORMAT_FIELDS.SOAP
}

export function initialSectionFields(format: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of getFormatFieldDefinitions(format)) {
    out[f.key] = ''
  }
  return out
}

export function isFreeformFormat(format: string): boolean {
  return format === 'Freeform Clinical Note'
}

/** Normalize user-facing style label. */
export function normalizeNoteStyle(raw: string | null | undefined): NoteStyle {
  const t = (raw ?? '').trim()
  if (t === 'Concise' || t === 'Detailed') {
    return t
  }
  return 'Balanced'
}

/**
 * Parse stored full note text into section values.
 * Returns structured: true when expected headings for the format are all present.
 */
export function parseNoteSections(
  fullText: string,
  format: string,
): { sections: Record<string, string>; structured: boolean } {
  if (isFreeformFormat(format)) {
    return { sections: {}, structured: false }
  }

  const fields = getFormatFieldDefinitions(format)
  if (fields.length === 0) {
    return { sections: {}, structured: false }
  }

  const sections = initialSectionFields(format)
  let currentKey: string | null = null

  for (const line of fullText.split('\n')) {
    const trimmed = line.trim()
    const lower = trimmed.toLowerCase()
    let matchedKey: string | null = null
    for (const f of fields) {
      const prefix = `${f.heading.toLowerCase()}:`
      if (lower.startsWith(prefix)) {
        matchedKey = f.key
        const rest = trimmed.slice(f.heading.length + 1).trim()
        if (rest) {
          sections[f.key] = sections[f.key] ? `${sections[f.key]} ${rest}`.trim() : rest
        }
        currentKey = f.key
        break
      }
    }
    if (matchedKey !== null) {
      continue
    }
    if (!trimmed) {
      continue
    }
    if (currentKey) {
      const prev = sections[currentKey]
      sections[currentKey] = prev ? `${prev} ${trimmed}`.trim() : trimmed
    }
  }

  const structured = fields.every((f) => {
    const v = sections[f.key]?.trim() ?? ''
    return v.length > 0
  })

  return { sections, structured }
}

export function buildFormattedNoteText(
  format: string,
  sections: Record<string, string>,
): string {
  if (isFreeformFormat(format)) {
    return (sections.narrative ?? '').trimEnd()
  }
  const fields = getFormatFieldDefinitions(format)
  const parts: string[] = []
  for (const f of fields) {
    const body = (sections[f.key] ?? '').trim()
    parts.push(`${f.heading}:\n${body}`)
  }
  return parts.join('\n\n')
}

export type SoapColumns = {
  subjective: string
  objective: string
  assessment: string
  plan: string
}

/** Map structured sections to legacy SOAP columns for DB / version snapshots. */
export function sectionsToSoapColumns(
  format: string,
  sections: Record<string, string>,
): SoapColumns {
  const s = (k: string) => (sections[k] ?? '').trim()
  switch (format) {
    case 'SOAP':
      return {
        subjective: s('subjective'),
        objective: s('objective'),
        assessment: s('assessment'),
        plan: s('plan'),
      }
    case 'DAP':
      return {
        subjective: s('data'),
        objective: '',
        assessment: s('assessment'),
        plan: s('plan'),
      }
    case 'BIRP':
      return {
        subjective: s('behavior'),
        objective: s('intervention'),
        assessment: s('response'),
        plan: s('plan'),
      }
    case 'GIRP':
      return {
        subjective: s('goal'),
        objective: s('intervention'),
        assessment: s('response'),
        plan: s('plan'),
      }
    case 'SIRP':
      return {
        subjective: s('situation'),
        objective: s('intervention'),
        assessment: s('response'),
        plan: s('plan'),
      }
    default:
      return { subjective: '', objective: '', assessment: '', plan: '' }
  }
}

/** Hydrate section state from legacy columns when full text has no headings. */
export function soapColumnsToSections(
  format: string,
  soap: SoapColumns,
): Record<string, string> {
  const sec = initialSectionFields(format)
  switch (format) {
    case 'SOAP':
      sec.subjective = soap.subjective
      sec.objective = soap.objective
      sec.assessment = soap.assessment
      sec.plan = soap.plan
      break
    case 'DAP':
      sec.data = soap.subjective
      sec.assessment = soap.assessment
      sec.plan = soap.plan
      break
    case 'BIRP':
      sec.behavior = soap.subjective
      sec.intervention = soap.objective
      sec.response = soap.assessment
      sec.plan = soap.plan
      break
    case 'GIRP':
      sec.goal = soap.subjective
      sec.intervention = soap.objective
      sec.response = soap.assessment
      sec.plan = soap.plan
      break
    case 'SIRP':
      sec.situation = soap.subjective
      sec.intervention = soap.objective
      sec.response = soap.assessment
      sec.plan = soap.plan
      break
    default:
      break
  }
  return sec
}

export function hasMeaningfulSections(
  format: string,
  sections: Record<string, string>,
  narrativeText: string,
  useStructuredEditor: boolean,
): boolean {
  if (isFreeformFormat(format) || !useStructuredEditor) {
    return narrativeText.trim().length > 0
  }
  return getFormatFieldDefinitions(format).some(
    (f) => (sections[f.key] ?? '').trim().length > 0,
  )
}

/** Block save when structured format is unusable or freeform is empty. */
/** Section values for version diff: prefer parsed headings, else legacy SOAP columns. */
export function resolveSectionsForDiff(
  fullText: string,
  format: string,
  soapCols: SoapColumns,
): Record<string, string> {
  if (isFreeformFormat(format)) {
    return { narrative: fullText.trim() }
  }
  const { sections, structured } = parseNoteSections(fullText, format)
  if (structured) {
    return sections
  }
  return soapColumnsToSections(format, soapCols)
}

/** Labels for diff rows matching the clinical format (incl. freeform narrative). */
export function getDiffFieldsForFormat(format: string): { key: string; label: string }[] {
  if (isFreeformFormat(format)) {
    return [{ key: 'narrative', label: 'Narrative Note' }]
  }
  return getFormatFieldDefinitions(format).map((f) => ({
    key: f.key,
    label: f.label,
  }))
}

export function isNoteSaveBlocked(
  format: string,
  generatedSoapText: string,
  sections: Record<string, string>,
  useStructuredEditor: boolean,
  soap: SoapColumns,
  brainDump?: string,
): boolean {
  if (brainDump?.trim()) {
    return false
  }
  if (isFreeformFormat(format)) {
    return generatedSoapText.trim().length === 0
  }
  if (!useStructuredEditor) {
    return generatedSoapText.trim().length === 0
  }
  const fields = getFormatFieldDefinitions(format)
  const allEmpty = fields.every((f) => (sections[f.key] ?? '').trim().length === 0)
  if (allEmpty) {
    const cols = sectionsToSoapColumns(format, sections)
    const legacyAny =
      cols.subjective.trim() ||
      cols.objective.trim() ||
      cols.assessment.trim() ||
      cols.plan.trim()
    const soapAny =
      soap.subjective.trim() ||
      soap.objective.trim() ||
      soap.assessment.trim() ||
      soap.plan.trim()
    return !legacyAny && !soapAny
  }
  const text = generatedSoapText.trim()
  if (text.length === 0) {
    return false
  }
  const headingsOk = fields.every((f) =>
    text.toLowerCase().includes(`${f.heading.toLowerCase()}:`),
  )
  return !headingsOk
}
