import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  type BillableAppointmentRow,
  formatApptDateTime,
  formatUsdFromCents,
} from './insuranceBillingUtils'

export type AppointmentBillingAction = 'invoice' | 'claim'

type Props = {
  open: boolean
  clientId: string
  clientName: string
  /** Which actions the picker offers. */
  allowedActions: AppointmentBillingAction[]
  onClose: () => void
  onComplete: (message: string) => void
}

export function AppointmentBillingPicker({
  open,
  clientId,
  clientName,
  allowedActions,
  onClose,
  onComplete,
}: Props) {
  const [rows, setRows] = useState<BillableAppointmentRow[]>([])
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !clientId.trim()) return
    let cancelled = false
    void Promise.resolve().then(async () => {
      setLoading(true)
      try {
        const list = await invoke<BillableAppointmentRow[]>('list_client_billable_appointments', {
          clientId,
        })
        if (!cancelled) setRows(list)
      } catch {
        if (!cancelled) setRows([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, clientId])

  if (!open) return null

  const runAction = async (appointmentId: string, action: AppointmentBillingAction) => {
    setBusyId(`${appointmentId}-${action}`)
    try {
      if (action === 'invoice') {
        await invoke('create_invoice_from_appointment', { appointmentId })
        onComplete('Invoice created for selected appointment.')
      } else {
        await invoke('create_claim_from_appointment', { appointmentId })
        onComplete('Insurance claim created for selected appointment.')
      }
      onClose()
    } catch (err) {
      onComplete(String(err))
    } finally {
      setBusyId(null)
    }
  }

  const canInvoice = (row: BillableAppointmentRow) =>
    allowedActions.includes('invoice') && !row.hasInvoice
  const canClaim = (row: BillableAppointmentRow) =>
    allowedActions.includes('claim') && !row.hasClaim

  return (
    <div className="modal-overlay notes-link-appt-overlay" role="presentation" onClick={onClose}>
      <section
        className="modal-card notes-link-appt-modal ib-appt-picker"
        role="dialog"
        aria-modal="true"
        aria-label="Select appointment"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="notes-link-appt-modal__title">Select appointment</h2>
        <p className="field-help">
          Sessions for <strong>{clientName}</strong>. Choose an appointment to bill.
        </p>

        {loading ? (
          <p className="field-help">Loading appointments…</p>
        ) : rows.length === 0 ? (
          <p className="field-help">No appointments found in the last 90 days.</p>
        ) : (
          <ul className="notes-link-appt-list ib-appt-picker-list">
            {rows.map((row) => {
              const label = row.appointmentType || row.title || 'Session'
              const busy = busyId?.startsWith(row.appointmentId) ?? false
              return (
                <li key={row.appointmentId} className="ib-appt-picker-item">
                  <div className="ib-appt-picker-item__main">
                    <span className="notes-link-appt-item__date">
                      {formatApptDateTime(row.startTime, row.endTime)}
                    </span>
                    <span className="notes-link-appt-item__meta">
                      {label} · {formatUsdFromCents(row.feeCents)}
                    </span>
                    <span className="ib-appt-picker-flags">
                      {row.hasInvoice ? (
                        <span className="ib-badge ib-badge--ok">Invoice {row.invoiceStatus}</span>
                      ) : null}
                      {row.hasClaim ? (
                        <span className="ib-badge ib-badge--warn">Claim {row.claimStatus}</span>
                      ) : null}
                    </span>
                  </div>
                  <div className="button-row ib-appt-picker-actions">
                    {canInvoice(row) ? (
                      <button
                        type="button"
                        className="soft-btn primary-btn"
                        disabled={busy}
                        onClick={() => void runAction(row.appointmentId, 'invoice')}
                      >
                        Create invoice
                      </button>
                    ) : null}
                    {canClaim(row) ? (
                      <button
                        type="button"
                        className="soft-btn"
                        disabled={busy}
                        onClick={() => void runAction(row.appointmentId, 'claim')}
                      >
                        Create claim
                      </button>
                    ) : null}
                    {!canInvoice(row) && !canClaim(row) ? (
                      <span className="ib-muted">Fully billed</span>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <div className="notes-link-appt-modal__actions">
          <button type="button" className="soft-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </section>
    </div>
  )
}
