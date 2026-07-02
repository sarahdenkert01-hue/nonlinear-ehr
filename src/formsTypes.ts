export const FORM_CATEGORIES = [
  'Consent',
  'Privacy / HIPAA',
  'Telehealth',
  'Billing / Payment',
  'Insurance',
  'Demographics',
  'Intake',
  'Emergency / Safety',
  'Releases',
  'Practice Policies',
  'AI Disclosure',
  'Communication',
  'Other',
] as const

export type FormCategory = (typeof FORM_CATEGORIES)[number]

export type FormFieldType =
  | 'short_text'
  | 'long_text'
  | 'date'
  | 'checkbox'
  | 'yes_no'
  | 'dropdown'
  | 'signature_ack'
  | 'emergency_contact_block'
  | 'insurance_info_block'
  | 'phone'
  | 'email'
  | 'scale_10'
  | 'tag_multiselect'

/** Therapist-facing labels (never show internal type strings in UI). */
export function formFieldTypeLabel(type: FormFieldType): string {
  switch (type) {
    case 'short_text':
      return 'Short response'
    case 'long_text':
      return 'Long response'
    case 'date':
      return 'Date'
    case 'checkbox':
      return 'Checkbox'
    case 'yes_no':
      return 'Yes / No'
    case 'dropdown':
      return 'Multiple choice'
    case 'signature_ack':
      return 'Signature acknowledgement'
    case 'emergency_contact_block':
      return 'Emergency contact'
    case 'insurance_info_block':
      return 'Insurance details'
    case 'phone':
      return 'Phone'
    case 'email':
      return 'Email'
    case 'scale_10':
      return 'Scale (0–10)'
    case 'tag_multiselect':
      return 'Tag / chip selector'
  }
}

export type FormField = {
  id: string
  type: FormFieldType
  label: string
  required?: boolean
  options?: string[]
  /** Shown under the label in client and library previews. */
  helperText?: string
}

/** Future-ready: toggled when those features ship (structure only for now). */
export type FormPlaceholders = {
  practice_logo?: boolean
  therapist_info?: boolean
  signature_area?: boolean
  footer_disclaimer?: boolean
  contact_details?: boolean
}

export type FormSection = {
  id: string
  title: string
  description?: string
  /** When true, section starts collapsed in guided intake; expand to answer. */
  optional?: boolean
  fields: FormField[]
}

export type FormContentMeta = {
  estimated_minutes?: number
  /** Multi-step guided client flow (progress, optional sections, autosave). */
  guided_intake?: boolean
  /** Show neurodivergent-affirming microcopy in the guided shell. */
  nd_microcopy?: boolean
}

export type FormContent = {
  disclaimer?: string
  title?: string
  category?: string
  meta?: FormContentMeta
  /** Reserved for future packet chrome (logo, practice block, footer). */
  placeholders?: FormPlaceholders
  /** Linear sections only; each holds its own fields. */
  sections?: FormSection[]
  /** @deprecated Use sections[].fields — kept for parse backward compatibility. */
  fields?: FormField[]
}

export const DEFAULT_FORM_PLACEHOLDERS: FormPlaceholders = {
  practice_logo: false,
  therapist_info: false,
  signature_area: false,
  footer_disclaimer: false,
  contact_details: false,
}

export function withDefaultPlaceholders(c: FormContent): FormContent {
  return {
    ...c,
    placeholders: { ...DEFAULT_FORM_PLACEHOLDERS, ...c.placeholders },
  }
}

export type FormTemplate = {
  id: string
  title: string
  category: string
  description: string
  content_json: string
  version: number
  is_required: boolean
  is_active: boolean
  is_archived: boolean
  created_at: number
  updated_at: number
}

export type FormPacketSummary = {
  id: string
  title: string
  description: string
  is_archived: boolean
  template_count: number
  created_at: number
  updated_at: number
}

export type FormPacketItemRow = {
  sort_order: number
  template: FormTemplate
}

export type FormPacketDetail = {
  id: string
  title: string
  description: string
  is_archived: boolean
  created_at: number
  updated_at: number
  items: FormPacketItemRow[]
}

export type ClientFormRow = {
  id: string
  client_id: string
  form_template_id: string
  template_title: string
  template_category: string
  /** Template version locked at assignment (document integrity). */
  template_version: number
  /** Full form definition JSON frozen at assignment. */
  content_snapshot_json: string
  status: string
  assigned_at: number | null
  completed_at: number | null
  reviewed_at: number | null
  signed_at: number | null
  response_json: string
  notes: string
  created_at: number
  updated_at: number
  archived_at: number | null
}

const FORM_FIELD_TYPES: Set<string> = new Set([
  'short_text',
  'long_text',
  'date',
  'checkbox',
  'yes_no',
  'dropdown',
  'signature_ack',
  'emergency_contact_block',
  'insurance_info_block',
  'phone',
  'email',
  'scale_10',
  'tag_multiselect',
])

function isFormFieldShape(x: unknown): x is Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false
  const o = x as Record<string, unknown>
  return (
    typeof o.id === 'string' &&
    typeof o.type === 'string' &&
    FORM_FIELD_TYPES.has(o.type) &&
    typeof o.label === 'string'
  )
}

function parseField(x: unknown): FormField | null {
  if (!isFormFieldShape(x)) return null
  const o = x as Record<string, unknown>
  const opts = Array.isArray(o.options)
    ? (o.options as unknown[]).filter((t): t is string => typeof t === 'string')
    : undefined
  return {
    id: o.id as string,
    type: o.type as FormFieldType,
    label: o.label as string,
    required: o.required === true,
    options: opts && opts.length > 0 ? opts : undefined,
    helperText: typeof o.helperText === 'string' ? o.helperText : undefined,
  }
}

function parseFields(arr: unknown): FormField[] {
  if (!Array.isArray(arr)) return []
  return arr.map(parseField).filter((f): f is FormField => f != null)
}

function parseSection(x: unknown): FormSection | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const o = x as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.title !== 'string') return null
  return {
    id: o.id,
    title: o.title,
    description: typeof o.description === 'string' ? o.description : undefined,
    optional: o.optional === true,
    fields: parseFields(o.fields),
  }
}

function parseSections(arr: unknown): FormSection[] | undefined {
  if (!Array.isArray(arr)) return undefined
  const out = arr.map(parseSection).filter((s): s is FormSection => s != null)
  return out.length > 0 ? out : undefined
}

export function parseFormContent(json: string): FormContent {
  try {
    const raw = JSON.parse(json) as unknown
    if (!raw || typeof raw !== 'object') return { sections: [] }
    const o = raw as Record<string, unknown>
    const sections = parseSections(o.sections)
    const legacyFields = parseFields(o.fields)
    const placeholders =
      o.placeholders && typeof o.placeholders === 'object' && !Array.isArray(o.placeholders)
        ? (o.placeholders as FormPlaceholders)
        : undefined
    return {
      disclaimer: typeof o.disclaimer === 'string' ? o.disclaimer : undefined,
      title: typeof o.title === 'string' ? o.title : undefined,
      category: typeof o.category === 'string' ? o.category : undefined,
      meta:
        o.meta && typeof o.meta === 'object' && !Array.isArray(o.meta)
          ? (o.meta as FormContentMeta)
          : undefined,
      placeholders,
      sections,
      fields: legacyFields.length > 0 ? legacyFields : undefined,
    }
  } catch {
    return { sections: [] }
  }
}

/** Single linear list of all fields (section order preserved). */
export function flattenFormFields(c: FormContent): FormField[] {
  const n = normalizeFormContent(c)
  return n.sections.flatMap((s) => s.fields)
}

/** Ensures at least one section; migrates legacy `fields` into one section. */
export function normalizeFormContent(c: FormContent): FormContent & { sections: FormSection[] } {
  if (c.sections && c.sections.length > 0) {
    return {
      ...c,
      sections: c.sections.map((s) => ({
        ...s,
        fields: s.fields.map(parseField).filter((f): f is FormField => f != null),
      })),
    }
  }
  const fields = (c.fields ?? []).map(parseField).filter((f): f is FormField => f != null)
  return {
    ...c,
    sections: [
      {
        id: 'sec_main',
        title: 'Form',
        description: undefined,
        fields,
      },
    ],
  }
}

export function stringifyFormContent(c: FormContent): string {
  const wd = withDefaultPlaceholders(c)
  const n = normalizeFormContent(wd)
  return JSON.stringify(
    {
      disclaimer: wd.disclaimer ?? '',
      title: wd.title,
      category: wd.category,
      meta: wd.meta,
      placeholders: wd.placeholders,
      sections: n.sections.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description ?? '',
        ...(s.optional ? { optional: true } : {}),
        fields: s.fields.map((f) => ({
          id: f.id,
          type: f.type,
          label: f.label,
          ...(f.required ? { required: true } : {}),
          ...(f.options && f.options.length > 0 ? { options: f.options } : {}),
          ...(f.helperText?.trim() ? { helperText: f.helperText.trim() } : {}),
        })),
      })),
    },
    null,
    2,
  )
}

/** Display estimate for library cards; prefers `content.meta.estimated_minutes` when set. */
export function estimateFormCompletionMinutes(content: FormContent): number {
  const meta = content.meta?.estimated_minutes
  if (meta != null && meta > 0 && Number.isFinite(meta)) {
    return Math.round(meta)
  }
  const n = normalizeFormContent(withDefaultPlaceholders(content))
  let min = 2 + n.sections.length * 0.4
  for (const s of n.sections) {
    for (const f of s.fields) {
      switch (f.type) {
        case 'long_text':
          min += 1.8
          break
        case 'emergency_contact_block':
        case 'insurance_info_block':
          min += 2.2
          break
        case 'signature_ack':
          min += 1.2
          break
        case 'dropdown':
        case 'yes_no':
          min += 0.45
          break
        case 'tag_multiselect':
          min += 0.85
          break
        case 'scale_10':
        case 'phone':
        case 'email':
          min += 0.35
          break
        default:
          min += 0.35
      }
    }
  }
  return Math.max(3, Math.round(min / 5) * 5)
}

export function estimatePacketCompletionMinutes(detail: FormPacketDetail): number {
  let t = 0
  for (const it of detail.items) {
    try {
      t += estimateFormCompletionMinutes(parseFormContent(it.template.content_json))
    } catch {
      t += 8
    }
  }
  return Math.max(5, Math.round(t / 5) * 5)
}
