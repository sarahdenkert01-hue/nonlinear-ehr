import type { FormContent, FormField } from './formsTypes'
import { normalizeFormContent, withDefaultPlaceholders } from './formsTypes'

export function FormFillBody({
  content,
  values,
  onChange,
  readOnly,
}: {
  content: FormContent
  values: Record<string, unknown>
  onChange: (id: string, v: unknown) => void
  readOnly?: boolean
}) {
  const n = normalizeFormContent(withDefaultPlaceholders(content))
  return (
    <div className="client-forms-fill-fields">
      {n.sections.map((sec) => (
        <div key={sec.id} className="client-forms-section">
          <h3 className="client-forms-section-title">{sec.title}</h3>
          {sec.description?.trim() ? (
            <p className="client-forms-section-desc">{sec.description}</p>
          ) : null}
          <div className="client-forms-section-fields">
            {sec.fields.map((f) => (
              <FormFieldInput
                key={f.id}
                field={f}
                value={values[f.id]}
                readOnly={readOnly}
                onChange={(v) => onChange(f.id, v)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function FormFieldInput({
  field,
  value,
  onChange,
  readOnly,
}: {
  field: FormField
  value: unknown
  onChange: (v: unknown) => void
  readOnly?: boolean
}) {
  const ro = readOnly ?? false
  const label = (
    <span className="client-forms-field-label">
      {field.label}
      {field.required ? <span className="client-forms-req"> *</span> : null}
    </span>
  )
  const helper =
    field.helperText?.trim() ? <p className="guided-intake-helper">{field.helperText.trim()}</p> : null

  switch (field.type) {
    case 'short_text':
      return (
        <label className="field client-forms-field">
          {label}
          {helper}
          <input
            type="text"
            className="text-input"
            disabled={ro}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      )
    case 'long_text':
      return (
        <label className="field client-forms-field">
          {label}
          {helper}
          <textarea
            className="text-area small"
            rows={4}
            disabled={ro}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      )
    case 'date':
      return (
        <label className="field client-forms-field">
          {label}
          {helper}
          <input
            type="date"
            className="text-input"
            disabled={ro}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      )
    case 'phone':
      return (
        <label className="field client-forms-field">
          {label}
          {helper}
          <input
            type="tel"
            autoComplete="tel"
            className="text-input"
            disabled={ro}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      )
    case 'email':
      return (
        <label className="field client-forms-field">
          {label}
          {helper}
          <input
            type="email"
            autoComplete="email"
            className="text-input"
            disabled={ro}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      )
    case 'scale_10': {
      const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0
      const clamped = Math.min(10, Math.max(0, n))
      return (
        <div className="field client-forms-field">
          <label className="guided-intake-scale-label" htmlFor={`scale-${field.id}`}>
            {label}
          </label>
          {helper}
          <div className="guided-intake-scale-row">
            <input
              id={`scale-${field.id}`}
              type="range"
              min={0}
              max={10}
              step={1}
              disabled={ro}
              value={clamped}
              onChange={(e) => onChange(Number(e.target.value))}
              className="guided-intake-scale"
            />
            <span className="guided-intake-scale-value" aria-live="polite">
              {clamped}
            </span>
          </div>
        </div>
      )
    }
    case 'tag_multiselect': {
      const opts = field.options?.length ? field.options : []
      const selected = Array.isArray(value) ? (value.filter((x): x is string => typeof x === 'string') as string[]) : []
      const toggle = (o: string) => {
        if (ro) return
        const next = selected.includes(o) ? selected.filter((x) => x !== o) : [...selected, o]
        onChange(next)
      }
      return (
        <fieldset className="field client-forms-field guided-intake-tags">
          <legend className="client-forms-field-label">
            {field.label}
            {field.required ? <span className="client-forms-req"> *</span> : null}
          </legend>
          {helper}
          <div className="guided-intake-tag-grid" role="group">
            {opts.map((o) => {
              const on = selected.includes(o)
              return (
                <button
                  key={o}
                  type="button"
                  disabled={ro}
                  className={`guided-intake-tag${on ? ' guided-intake-tag--on' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggle(o)}
                >
                  {o}
                </button>
              )
            })}
          </div>
        </fieldset>
      )
    }
    case 'checkbox':
      return (
        <label className="field inline-field client-forms-field">
          <input
            type="checkbox"
            disabled={ro}
            checked={value === true || value === 'true'}
            onChange={(e) => onChange(e.target.checked)}
          />
          {label}
          {helper}
        </label>
      )
    case 'yes_no':
      return (
        <fieldset className="field client-forms-field">
          <legend>{field.label}</legend>
          {helper}
          <label className="inline-field">
            <input
              type="radio"
              name={field.id}
              disabled={ro}
              checked={value === 'yes'}
              onChange={() => onChange('yes')}
            />
            Yes
          </label>
          <label className="inline-field">
            <input
              type="radio"
              name={field.id}
              disabled={ro}
              checked={value === 'no'}
              onChange={() => onChange('no')}
            />
          </label>
        </fieldset>
      )
    case 'dropdown': {
      const opts = field.options?.length ? field.options : ['—']
      return (
        <label className="field client-forms-field">
          {label}
          {helper}
          <select
            className="text-input"
            disabled={ro}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="">Select…</option>
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
      )
    }
    case 'signature_ack':
      return (
        <label className="field inline-field client-forms-field">
          <input
            type="checkbox"
            disabled={ro}
            checked={value === true || value === 'true'}
            onChange={(e) => onChange(e.target.checked)}
          />
          {label}
          {helper}
        </label>
      )
    case 'emergency_contact_block': {
      const o = (value && typeof value === 'object' ? value : {}) as Record<string, string>
      const setPart = (k: string, s: string) => onChange({ ...o, [k]: s })
      return (
        <div className="field client-forms-field client-forms-block">
          <span className="client-forms-field-label">{field.label}</span>
          {helper}
          <input
            type="text"
            className="text-input"
            disabled={ro}
            placeholder="Name"
            value={o.name ?? ''}
            onChange={(e) => setPart('name', e.target.value)}
          />
          <input
            type="text"
            className="text-input"
            disabled={ro}
            placeholder="Relationship"
            value={o.relationship ?? ''}
            onChange={(e) => setPart('relationship', e.target.value)}
          />
          <input
            type="text"
            className="text-input"
            disabled={ro}
            placeholder="Phone"
            value={o.phone ?? ''}
            onChange={(e) => setPart('phone', e.target.value)}
          />
        </div>
      )
    }
    case 'insurance_info_block': {
      const o = (value && typeof value === 'object' ? value : {}) as Record<string, string>
      const setPart = (k: string, s: string) => onChange({ ...o, [k]: s })
      return (
        <div className="field client-forms-field client-forms-block">
          <span className="client-forms-field-label">{field.label}</span>
          {helper}
          <input
            type="text"
            className="text-input"
            disabled={ro}
            placeholder="Payer / plan name"
            value={o.payer ?? ''}
            onChange={(e) => setPart('payer', e.target.value)}
          />
          <input
            type="text"
            className="text-input"
            disabled={ro}
            placeholder="Member ID"
            value={o.member_id ?? ''}
            onChange={(e) => setPart('member_id', e.target.value)}
          />
          <input
            type="text"
            className="text-input"
            disabled={ro}
            placeholder="Group number (optional)"
            value={o.group ?? ''}
            onChange={(e) => setPart('group', e.target.value)}
          />
        </div>
      )
    }
    default:
      return (
        <p className="field-help" key={field.id}>
          This question is not available in this version of the app.
        </p>
      )
  }
}
