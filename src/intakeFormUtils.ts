import type { FormContent, FormField } from './formsTypes'
import { normalizeFormContent, withDefaultPlaceholders } from './formsTypes'

export const GUIDED_STEP_KEY = '__guided_step'
export const GUIDED_SAVED_AT_KEY = '__guided_saved_at'

export function parseResponses(json: string): Record<string, unknown> {
  try {
    const v = JSON.parse(json) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function stripInternalResponseKeys(v: Record<string, unknown>): Record<string, unknown> {
  const o = { ...v }
  delete o[GUIDED_STEP_KEY]
  delete o[GUIDED_SAVED_AT_KEY]
  return o
}

export function isEmptyValue(f: FormField, v: unknown): boolean {
  if (v == null || v === '') return true
  if (f.type === 'checkbox' || f.type === 'signature_ack') return v !== true && v !== 'true'
  if (f.type === 'tag_multiselect') return !Array.isArray(v) || v.length === 0
  if (f.type === 'yes_no') return v !== 'yes' && v !== 'no'
  if (f.type === 'scale_10') return typeof v !== 'number' || !Number.isFinite(v)
  if (f.type === 'emergency_contact_block' || f.type === 'insurance_info_block') {
    const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
    return Object.keys(o).length === 0 || !Object.values(o).some((x) => String(x ?? '').trim() !== '')
  }
  return false
}

export function initialExpandedOptionalIds(
  content: FormContent,
  values: Record<string, unknown>,
): Set<string> {
  const n = normalizeFormContent(withDefaultPlaceholders(content))
  const s = new Set<string>()
  for (const sec of n.sections) {
    if (!sec.optional) continue
    if (sec.fields.some((f) => !isEmptyValue(f, values[f.id]))) s.add(sec.id)
  }
  return s
}

export function missingRequiredInGuidedForm(
  content: FormContent,
  values: Record<string, unknown>,
  expandedOptionalIds: Set<string>,
): string[] {
  const n = normalizeFormContent(withDefaultPlaceholders(content))
  const missing: string[] = []
  for (const sec of n.sections) {
    if (sec.optional && !expandedOptionalIds.has(sec.id)) continue
    for (const f of sec.fields) {
      if (!f.required) continue
      if (isEmptyValue(f, values[f.id])) missing.push(f.label)
    }
  }
  return missing
}

export function readGuidedStep(values: Record<string, unknown>): number {
  const raw = values[GUIDED_STEP_KEY]
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.floor(raw))
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw)
    if (Number.isFinite(n)) return Math.max(0, Math.floor(n))
  }
  return 0
}
