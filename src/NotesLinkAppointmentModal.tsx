import type { Appointment } from './SchedulePage'

type Props = {
  open: boolean
  appointments: Appointment[]
  linkedAppointmentId: string | null
  onClose: () => void
  onSelect: (appointmentId: string | null) => void
}

function formatApptDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString(undefined, {
    weekday: 'short',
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

export function NotesLinkAppointmentModal({
  open,
  appointments,
  linkedAppointmentId,
  onClose,
  onSelect,
}: Props) {
  if (!open) return null

  const sorted = [...appointments].sort((a, b) => b.start_time - a.start_time)

  return (
    <div
      className="modal-overlay notes-link-appt-overlay"
      role="presentation"
      onClick={onClose}
    >
      <section
        className="modal-card notes-link-appt-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Link appointment"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="notes-link-appt-modal__title">Link appointment</h2>
        <p className="field-help">
          Choose the session this note belongs to. The link is saved when you save the note.
        </p>

        {sorted.length === 0 ? (
          <p className="notes-rail-muted">No appointments found for this client.</p>
        ) : (
          <ul className="notes-link-appt-list">
            {sorted.map((appt) => {
              const selected = linkedAppointmentId === appt.id
              return (
                <li key={appt.id}>
                  <button
                    type="button"
                    className={`notes-link-appt-item${selected ? ' is-selected' : ''}`}
                    onClick={() => onSelect(appt.id)}
                  >
                    <span className="notes-link-appt-item__date">
                      {formatApptDate(appt.start_time)}
                    </span>
                    <span className="notes-link-appt-item__meta">
                      {formatApptTime(appt.start_time)} – {formatApptTime(appt.end_time)}
                      {appt.appointment_type || appt.title
                        ? ` · ${appt.appointment_type || appt.title}`
                        : ''}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        <div className="button-row notes-link-appt-modal__actions">
          <button
            type="button"
            className="soft-btn"
            onClick={() => onSelect(null)}
            disabled={!linkedAppointmentId}
          >
            Clear link
          </button>
          <button type="button" className="soft-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  )
}
