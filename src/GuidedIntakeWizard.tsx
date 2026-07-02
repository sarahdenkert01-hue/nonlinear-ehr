import { useCallback, useEffect, useMemo } from 'react'
import type { FormContent, FormSection } from './formsTypes'
import { normalizeFormContent, withDefaultPlaceholders } from './formsTypes'
import { FormFieldInput } from './formFieldControls'

const ND_TIPS = [
  'There are no perfect answers.',
  'You can skip anything you do not want to answer.',
  'Bullet points are completely okay.',
  'You do not need to explain everything perfectly.',
  'You are allowed to say “I don’t know.”',
]

type Props = {
  content: FormContent
  values: Record<string, unknown>
  onChange: (id: string, v: unknown) => void
  readOnly?: boolean
  stepIndex: number
  onStepIndexChange: (i: number) => void
  expandedOptionalIds: Set<string>
  onExpandedOptionalIdsChange: (next: Set<string>) => void
}

export function GuidedIntakeWizard({
  content,
  values,
  onChange,
  readOnly,
  stepIndex,
  onStepIndexChange,
  expandedOptionalIds,
  onExpandedOptionalIdsChange,
}: Props) {
  const n = useMemo(() => normalizeFormContent(withDefaultPlaceholders(content)), [content])
  const sections = n.sections
  const total = Math.max(1, sections.length)
  const safeStep = Math.min(Math.max(0, stepIndex), total - 1)
  const sec: FormSection | undefined = sections[safeStep]

  const tip = ND_TIPS[safeStep % ND_TIPS.length]
  const showNd = content.meta?.nd_microcopy === true

  const go = useCallback(
    (delta: number) => {
      const next = Math.min(Math.max(0, safeStep + delta), total - 1)
      onStepIndexChange(next)
    },
    [safeStep, total, onStepIndexChange],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readOnly) return
      if (e.key === 'Escape') e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readOnly])

  if (!sec) {
    return <p className="field-help">This form has no steps yet.</p>
  }

  const optionalCollapsed = sec.optional && !expandedOptionalIds.has(sec.id) && !readOnly

  return (
    <div className="guided-intake">
      <div className="guided-intake-progress" aria-label="Form progress">
        <div
          className="guided-intake-progress-fill"
          style={{ width: `${((safeStep + 1) / total) * 100}%` }}
        />
      </div>
      <p className="guided-intake-step-label">
        Step {safeStep + 1} of {total}
      </p>
      {showNd ? <p className="guided-intake-microcopy">{tip}</p> : null}

      <article className="guided-intake-card card">
        <h3 className="guided-intake-card-title">{sec.title}</h3>
        {sec.description?.trim() ? <p className="guided-intake-card-desc">{sec.description}</p> : null}

        {sec.optional && !readOnly ? (
          <div className="guided-intake-optional-banner">
            <p className="field-help">This section is optional. Open it only if you want to.</p>
            {optionalCollapsed ? (
              <button
                type="button"
                className="soft-btn primary-btn"
                onClick={() => onExpandedOptionalIdsChange(new Set(expandedOptionalIds).add(sec.id))}
              >
                Answer this section (optional)
              </button>
            ) : (
              <button
                type="button"
                className="soft-btn"
                onClick={() => {
                  const nxt = new Set(expandedOptionalIds)
                  nxt.delete(sec.id)
                  onExpandedOptionalIdsChange(nxt)
                }}
              >
                Skip this section for now
              </button>
            )}
          </div>
        ) : null}

        {!optionalCollapsed ? (
          <div className="client-forms-section-fields guided-intake-fields">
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
        ) : null}
      </article>

      <div className="guided-intake-nav button-row">
        <button type="button" className="soft-btn" disabled={safeStep <= 0 || readOnly} onClick={() => go(-1)}>
          Back
        </button>
        <button
          type="button"
          className="soft-btn primary-btn"
          disabled={safeStep >= total - 1 || readOnly}
          onClick={() => go(1)}
        >
          Next
        </button>
      </div>
    </div>
  )
}
