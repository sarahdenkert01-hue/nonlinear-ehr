import type { DragEvent } from 'react'

type Props = {
  clientName: string
  suggestedInterventions: string[]
  observedPatterns: string[]
  /** When true, render a compact header only (full patterns/interventions live in the notes context rail). */
  embeddedInContextRail?: boolean
}

function oneLine(input: string, max = 88): string {
  const compact = input.replace(/\s+/g, ' ').trim()
  if (!compact) return ''
  const first = compact.split(/[.;!?]/)[0]?.trim() || compact
  if (first.length <= max) return first
  return `${first.slice(0, max - 1)}…`
}

function actionLine(input: string): string {
  const cleaned = oneLine(input, 70)
    .replace(/^(consider|try to|you can|it may help to)\s+/i, '')
    .replace(/^to\s+/i, '')
  if (!cleaned) return ''
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

export function ClinicalCompassPanel({
  clientName,
  suggestedInterventions,
  observedPatterns,
  embeddedInContextRail = false,
}: Props) {
  if (embeddedInContextRail) {
    return (
      <div
        className="compass-side-panel compass-side-panel--rail-embed"
        role="complementary"
        aria-label="Clinical Compass"
      >
        <p className="compass-side-kicker">Clinical Compass</p>
        <p className="compass-side-subtle">{clientName || 'Current client'}</p>
        <p className="compass-side-hint notes-rail-muted">
          Session-aware cues; use patterns, goals, and interventions below while you write.
        </p>
      </div>
    )
  }

  const nextSteps = suggestedInterventions
    .map((item) => actionLine(item))
    .filter(Boolean)
    .slice(0, 4)
    .map((item) => `→ ${item}`)
  const patterns = observedPatterns.map((item) => oneLine(item, 72)).filter(Boolean).slice(0, 3)

  const dragStart = (event: DragEvent<HTMLLIElement>, text: string) => {
    event.dataTransfer.setData('text/plain', text)
    event.dataTransfer.effectAllowed = 'copy'
  }

  return (
    <aside className="compass-side-panel" aria-label="Clinical Compass">
      <p className="compass-side-kicker">Clinical Compass</p>
      <p className="compass-side-subtle">{clientName || 'Current client'}</p>

      <details open className="compass-side-section compass-side-section--primary">
        <summary>What to do next</summary>
        <ul className="compass-side-list">
          {(nextSteps.length > 0 ? nextSteps : ['→ Add one practical next step.']).map((item) => (
            <li key={`int-${item}`} draggable onDragStart={(e) => dragStart(e, item)}>
              {item}
            </li>
          ))}
        </ul>
      </details>

      <details className="compass-side-section" open>
        <summary>Patterns</summary>
        <ul className="compass-side-list">
          {(patterns.length > 0 ? patterns : ['No clear symptom pattern yet.']).map((item) => (
            <li key={`pat-${item}`} draggable onDragStart={(e) => dragStart(e, item)}>
              {item}
            </li>
          ))}
        </ul>
      </details>
    </aside>
  )
}
