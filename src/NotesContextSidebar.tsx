import type { DragEvent } from 'react'
import type { Appointment } from './SchedulePage'
import { eligibilityLabel, statusBadgeClass } from './insuranceBillingUtils'

export type PlanGoalLink = {
  id: string
  title: string
  plan_title: string
}

export type PlanObjectiveLink = {
  id: string
  title: string
  goal_title: string
  plan_title: string
}

export type NotesBillingInfo = {
  serviceLabel: string
  documentationStatus: string
  hasFeeData: boolean
  appointmentTotal: string | null
  clientOwes: string | null
  noCharge: boolean
  insuranceLabel: string
  primaryPayerName?: string | null
  eligibilityStatus?: string | null
  eligibilityCheckedAt?: number | null
}

type Props = {
  clientName: string
  appointments: Appointment[]
  linkedAppointmentId: string | null
  suggestedInterventions?: string[]
  observedPatterns?: string[]
  planGoals?: PlanGoalLink[]
  planObjectives?: PlanObjectiveLink[]
  linkedGoalIds?: string[]
  linkedObjectiveIds?: string[]
  isSigned?: boolean
  billing?: NotesBillingInfo
  onLinkAppointment?: () => void
  onOpenAppointment?: (appointment: Appointment) => void
  onToggleGoal?: (goalId: string, checked: boolean) => void
  onToggleObjective?: (objectiveId: string, checked: boolean) => void
  onOpenBilling?: () => void
  onOpenInsuranceBilling?: () => void
  onCreateInvoiceFromAppointment?: () => void
  onCreateClaimFromAppointment?: () => void
  onOpenAppointmentPicker?: (actions: ('invoice' | 'claim')[]) => void
}

function formatLongDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatShortDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatApptTime(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatTimeRange(start: number, end: number): string {
  const mins = Math.max(1, Math.round((end - start) / 60))
  return `${formatApptTime(start)} – ${formatApptTime(end)} (${mins} mins)`
}

function formatMiniTimeRange(start: number, end: number): string {
  return `${formatApptTime(start)} – ${formatApptTime(end)}`
}

function clientInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

function patternDisplay(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim()
  if (!compact) return ''
  const first = compact.split(/[.;!?]/)[0]?.trim() || compact
  if (first.length <= 72) return first
  return `${first.slice(0, 71)}…`
}

function interventionDisplay(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim()
  if (!s) return ''
  const first = s.split(/[.;!?]/)[0]?.trim() || s
  const clipped = first.length <= 70 ? first : `${first.slice(0, 69)}…`
  s = clipped
    .replace(/^(consider|try to|you can|it may help to)\s+/i, '')
    .replace(/^to\s+/i, '')
  if (!s) return ''
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function dragPlainText(event: DragEvent<HTMLLIElement>, text: string) {
  event.dataTransfer.setData('text/plain', text)
  event.dataTransfer.effectAllowed = 'copy'
}

export function NotesContextSidebar({
  clientName,
  appointments,
  linkedAppointmentId,
  suggestedInterventions = [],
  observedPatterns = [],
  planGoals = [],
  planObjectives = [],
  linkedGoalIds = [],
  linkedObjectiveIds = [],
  isSigned = false,
  billing,
  onLinkAppointment,
  onOpenAppointment,
  onToggleGoal,
  onToggleObjective,
  onOpenBilling,
  onOpenInsuranceBilling,
  onCreateInvoiceFromAppointment,
  onCreateClaimFromAppointment,
  onOpenAppointmentPicker,
}: Props) {
  const sorted = [...appointments].sort((a, b) => a.start_time - b.start_time)
  const linked =
    (linkedAppointmentId ? sorted.find((a) => a.id === linkedAppointmentId) : null) ??
    sorted[sorted.length - 1] ??
    null

  const linkedIndex = linked ? sorted.findIndex((a) => a.id === linked.id) : -1
  const previous = linkedIndex > 0 ? sorted[linkedIndex - 1] : null
  const next =
    linkedIndex >= 0 && linkedIndex < sorted.length - 1
      ? sorted[linkedIndex + 1]
      : null

  const practiceLabel = linked?.location?.trim() || 'Discover Your Path LLC'

  const patterns = observedPatterns
    .filter((p) => p.trim())
    .map(patternDisplay)
    .filter(Boolean)
    .slice(0, 4)

  const interventions = suggestedInterventions
    .filter((p) => p.trim())
    .map(interventionDisplay)
    .filter(Boolean)
    .slice(0, 4)

  const billingInfo: NotesBillingInfo = billing ?? {
    serviceLabel: linked
      ? linked.appointment_type || linked.title || '90837 Psychotherapy, 60 min'
      : '90837 Psychotherapy, 60 min',
    documentationStatus: 'Documentation in progress',
    hasFeeData: false,
    appointmentTotal: null,
    clientOwes: null,
    noCharge: true,
    insuranceLabel: 'Insurance',
    primaryPayerName: null,
    eligibilityStatus: null,
    eligibilityCheckedAt: null,
  }

  const openAppt = (appt: Appointment | null) => {
    if (appt && onOpenAppointment) onOpenAppointment(appt)
  }

  return (
    <aside className="notes-context-rail" aria-label="Appointment and billing context">
      <section className="notes-rail-block">
        <div className="notes-rail-detail-head">
          <h3 className="notes-rail-detail-title">Appointment Details</h3>
          <button
            type="button"
            className="notes-rail-edit-btn"
            onClick={onLinkAppointment}
            disabled={!onLinkAppointment}
          >
            <span className="notes-rail-edit-icon" aria-hidden="true">
              ✎
            </span>
            Edit
          </button>
        </div>

        {linked ? (
          <>
            <div className="notes-rail-detail-row">
              <span className="notes-rail-row-icon" aria-hidden="true">
                📅
              </span>
              <span className="notes-rail-row-text">{formatLongDate(linked.start_time)}</span>
              <span className="notes-rail-show-badge">Show</span>
            </div>
            <div className="notes-rail-detail-row">
              <span className="notes-rail-row-icon" aria-hidden="true">
                🕐
              </span>
              <span className="notes-rail-row-text">
                {formatTimeRange(linked.start_time, linked.end_time)}
              </span>
            </div>
            <div className="notes-rail-detail-row">
              <span className="notes-rail-avatar" aria-hidden="true">
                {clientInitials(clientName)}
              </span>
              <span className="notes-rail-row-text notes-rail-row-text--strong">
                {clientName || 'Client'}
              </span>
            </div>
            <div className="notes-rail-detail-row">
              <span className="notes-rail-video-icon" aria-hidden="true">
                📹
              </span>
              <span className="notes-rail-row-text">{practiceLabel}</span>
            </div>
            {onOpenAppointment ? (
              <button
                type="button"
                className="notes-rail-link-action"
                onClick={() => onOpenAppointment(linked)}
              >
                Open in calendar
                <span className="notes-rail-external-icon" aria-hidden="true">
                  ↗
                </span>
              </button>
            ) : null}
          </>
        ) : (
          <>
            <p className="notes-rail-muted">No linked appointment for this note.</p>
            <button
              type="button"
              className="notes-rail-link-action"
              onClick={onLinkAppointment}
              disabled={!onLinkAppointment}
            >
              Link appointment
            </button>
          </>
        )}
      </section>

      <section className="notes-rail-block">
        <h3 className="notes-rail-section-title">Services</h3>
        <div className="notes-rail-services-row">
          <span>{billingInfo.serviceLabel}</span>
          <span className="notes-rail-amount">
            {billingInfo.hasFeeData && billingInfo.appointmentTotal
              ? billingInfo.appointmentTotal
              : '—'}
          </span>
        </div>
        {!billingInfo.hasFeeData && !linkedAppointmentId ? (
          <p className="notes-rail-billing-hint">Link an appointment to load fees.</p>
        ) : null}
      </section>

      <section className="notes-rail-block">
        <div className="notes-rail-billing-head">
          <h3 className="notes-rail-section-title">Billing</h3>
          <span className="notes-rail-insurance-label">{billingInfo.insuranceLabel}</span>
        </div>
        <p className="notes-rail-doc-status">{billingInfo.documentationStatus}</p>
        {billingInfo.primaryPayerName || billingInfo.eligibilityStatus ? (
          <div className="notes-rail-eligibility">
            {billingInfo.primaryPayerName ? (
              <span className="notes-rail-muted">{billingInfo.primaryPayerName}</span>
            ) : null}
            {billingInfo.eligibilityStatus ? (
              <span className={statusBadgeClass('eligibility', billingInfo.eligibilityStatus)}>
                {eligibilityLabel(billingInfo.eligibilityStatus)}
              </span>
            ) : null}
            {billingInfo.eligibilityCheckedAt ? (
              <span className="notes-rail-muted">
                · {formatShortDate(billingInfo.eligibilityCheckedAt)}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="notes-rail-billing-row">
          <span>Appointment total</span>
          <span className="notes-rail-amount">
            {billingInfo.hasFeeData && billingInfo.appointmentTotal
              ? billingInfo.appointmentTotal
              : '—'}
          </span>
        </div>
        <div className="notes-rail-billing-row">
          <span>Client owes</span>
          <span className="notes-rail-billing-owe">
            <span className="notes-rail-amount">
              {billingInfo.hasFeeData && billingInfo.clientOwes
                ? billingInfo.clientOwes
                : '—'}
            </span>
            {billingInfo.noCharge ? (
              <span className="notes-rail-billing-badge">no charge</span>
            ) : null}
          </span>
        </div>
        <button
          type="button"
          className="notes-rail-link-action"
          onClick={onOpenBilling}
          disabled={!onOpenBilling || !linkedAppointmentId}
        >
          Edit fee for this session
          <span className="notes-rail-external-icon" aria-hidden="true">
            ↗
          </span>
        </button>
        {onOpenInsuranceBilling ? (
          <button
            type="button"
            className="notes-rail-link-action"
            onClick={onOpenInsuranceBilling}
          >
            Open billing workbench
            <span className="notes-rail-external-icon" aria-hidden="true">
              ↗
            </span>
          </button>
        ) : null}
        {linkedAppointmentId && onCreateInvoiceFromAppointment ? (
          <button
            type="button"
            className="notes-rail-link-action notes-rail-link-action--sub"
            onClick={onCreateInvoiceFromAppointment}
          >
            Create invoice (linked session)
          </button>
        ) : null}
        {linkedAppointmentId && onCreateClaimFromAppointment ? (
          <button
            type="button"
            className="notes-rail-link-action notes-rail-link-action--sub"
            onClick={onCreateClaimFromAppointment}
          >
            Create claim (linked session)
          </button>
        ) : null}
        {onOpenAppointmentPicker ? (
          <button
            type="button"
            className="notes-rail-link-action notes-rail-link-action--sub"
            onClick={() => onOpenAppointmentPicker(['invoice', 'claim'])}
          >
            Choose appointment to bill…
          </button>
        ) : null}
      </section>

      <section className="notes-rail-block">
        <h3 className="notes-rail-section-title">Appointments</h3>
        <div className="notes-rail-appt-row">
          <button
            type="button"
            className="notes-rail-appt-card notes-rail-appt-card--btn"
            disabled={!previous || !onOpenAppointment}
            onClick={() => openAppt(previous)}
          >
            <div className="notes-rail-mini-head">
              <span className="notes-rail-appt-label">Previous</span>
              {previous ? <span className="notes-rail-show-badge">Show</span> : null}
            </div>
            {previous ? (
              <>
                <p className="notes-rail-appt-date">{formatShortDate(previous.start_time)}</p>
                <p className="notes-rail-appt-time">
                  {formatMiniTimeRange(previous.start_time, previous.end_time)}
                </p>
              </>
            ) : (
              <p className="notes-rail-muted">—</p>
            )}
          </button>
          <button
            type="button"
            className="notes-rail-appt-card notes-rail-appt-card--btn"
            disabled={!next || !onOpenAppointment}
            onClick={() => openAppt(next)}
          >
            <div className="notes-rail-mini-head">
              <span className="notes-rail-appt-label">Next</span>
              {next ? (
                <span className="notes-rail-show-badge notes-rail-show-badge--blue">Show</span>
              ) : null}
            </div>
            {next ? (
              <>
                <p className="notes-rail-appt-date">{formatShortDate(next.start_time)}</p>
                <p className="notes-rail-appt-time">
                  {formatMiniTimeRange(next.start_time, next.end_time)}
                </p>
              </>
            ) : (
              <p className="notes-rail-muted">—</p>
            )}
          </button>
        </div>
      </section>

      <section className="notes-rail-block notes-rail-block--last notes-rail-block--compass">
        <h3 className="notes-rail-section-title">Clinical Compass</h3>
        <p className="notes-rail-compass-client">{clientName || 'Current client'}</p>

        <div className="notes-rail-compass-section">
          <h4 className="notes-rail-compass-section__title">What to do next</h4>
          <ul className="notes-rail-compass-list">
            {(interventions.length > 0
              ? interventions.map((t) => `→ ${t}`)
              : ['→ Add one practical next step.']
            ).map((item) => (
              <li
                key={item}
                draggable
                onDragStart={(e) => dragPlainText(e, item)}
              >
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="notes-rail-compass-section">
          <h4 className="notes-rail-compass-section__title">Patterns</h4>
          <ul className="notes-rail-compass-list">
            {(patterns.length > 0 ? patterns : ['No clear symptom pattern yet.']).map(
              (item) => (
                <li
                  key={item}
                  draggable={patterns.length > 0}
                  onDragStart={
                    patterns.length > 0 ? (e) => dragPlainText(e, item) : undefined
                  }
                >
                  {item}
                </li>
              ),
            )}
          </ul>
        </div>

        <div className="notes-rail-compass-section">
          <h4 className="notes-rail-compass-section__title">Goals</h4>
          {planGoals.length === 0 ? (
            <p className="notes-rail-muted">
              No active treatment-plan goals. Add goals in Care → Treatment plan.
            </p>
          ) : (
            <ul className="notes-rail-compass-goals">
              {planGoals.map((goal) => (
                <li key={goal.id}>
                  <label className="notes-rail-goal-check">
                    <input
                      type="checkbox"
                      disabled={isSigned || !onToggleGoal}
                      checked={linkedGoalIds.includes(goal.id)}
                      onChange={(e) => onToggleGoal?.(goal.id, e.target.checked)}
                    />
                    <span>
                      <strong>{goal.title}</strong>
                      <em> ({goal.plan_title})</em>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        {planObjectives.length > 0 ? (
          <div className="notes-rail-compass-section">
            <h4 className="notes-rail-compass-section__title">Objectives</h4>
            <ul className="notes-rail-compass-goals">
              {planObjectives.slice(0, 6).map((objective) => (
                <li key={objective.id}>
                  <label className="notes-rail-goal-check">
                    <input
                      type="checkbox"
                      disabled={isSigned || !onToggleObjective}
                      checked={linkedObjectiveIds.includes(objective.id)}
                      onChange={(e) =>
                        onToggleObjective?.(objective.id, e.target.checked)
                      }
                    />
                    <span>
                      <strong>{objective.title}</strong>
                      <em>
                        {' '}
                        ({objective.goal_title})
                      </em>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="notes-rail-compass-section">
          <h4 className="notes-rail-compass-section__title">Suggested interventions</h4>
          {interventions.length === 0 ? (
            <p className="notes-rail-muted">No suggestions yet.</p>
          ) : (
            <ul className="notes-rail-compass-list">
              {interventions.map((text) => (
                <li
                  key={text}
                  draggable
                  onDragStart={(e) => dragPlainText(e, `→ ${text}`)}
                >
                  → {text}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </aside>
  )
}
