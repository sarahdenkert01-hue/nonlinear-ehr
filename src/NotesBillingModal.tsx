import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

export type AppointmentBillingSnapshot = {
  appointmentId: string
  serviceLabel: string
  serviceCode: string
  feeCents: number
  clientOwesCents: number
  billingNoCharge: boolean
  insuranceLabel: string
  primaryPayerName?: string | null
  eligibilityStatus?: string | null
  eligibilityCheckedAt?: number | null
}

type Props = {
  open: boolean
  snapshot: AppointmentBillingSnapshot | null
  onClose: () => void
  onSaved: (snapshot: AppointmentBillingSnapshot) => void
}

function centsToInput(cents: number): string {
  const dollars = cents / 100
  if (Number.isInteger(dollars)) return String(dollars)
  return dollars.toFixed(2)
}

function parseDollarsToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/^\$/, '')
  if (!trimmed) return null
  const value = Number.parseFloat(trimmed)
  if (!Number.isFinite(value) || value < 0) return null
  return Math.round(value * 100)
}

function NotesBillingForm({
  snapshot,
  onClose,
  onSaved,
}: {
  snapshot: AppointmentBillingSnapshot
  onClose: () => void
  onSaved: (snapshot: AppointmentBillingSnapshot) => void
}) {
  const [serviceCode, setServiceCode] = useState(snapshot.serviceCode)
  const [feeDollars, setFeeDollars] = useState(() => centsToInput(snapshot.feeCents))
  const [clientOwesDollars, setClientOwesDollars] = useState(() =>
    centsToInput(snapshot.clientOwesCents),
  )
  const [noCharge, setNoCharge] = useState(snapshot.billingNoCharge)
  const [insuranceLabel, setInsuranceLabel] = useState(snapshot.insuranceLabel)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    const feeCents = parseDollarsToCents(feeDollars)
    const clientOwesCents = parseDollarsToCents(clientOwesDollars)
    if (feeCents == null || clientOwesCents == null) {
      setError('Enter valid dollar amounts for fee and client owes.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const updated = await invoke<AppointmentBillingSnapshot>('update_appointment_billing', {
        appointmentId: snapshot.appointmentId,
        serviceCode: serviceCode.trim() || undefined,
        feeCents,
        clientOwesCents,
        billingNoCharge: noCharge,
        insuranceLabel: insuranceLabel.trim() || undefined,
      })
      onSaved(updated)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className="modal-card notes-link-appt-modal notes-billing-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Appointment billing"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 className="notes-link-appt-modal__title">Appointment billing</h2>
      <p className="field-help">{snapshot.serviceLabel}</p>

      <label className="field-label">
        Service code (CPT)
        <input
          className="text-input"
          value={serviceCode}
          onChange={(e) => setServiceCode(e.target.value)}
          placeholder="90837"
        />
      </label>

      <label className="field-label">
        Appointment fee ($)
        <input
          className="text-input"
          inputMode="decimal"
          value={feeDollars}
          onChange={(e) => setFeeDollars(e.target.value)}
        />
      </label>

      <label className="field-label">
        Client owes ($)
        <input
          className="text-input"
          inputMode="decimal"
          value={clientOwesDollars}
          onChange={(e) => setClientOwesDollars(e.target.value)}
        />
      </label>

      <label className="notes-billing-check">
        <input
          type="checkbox"
          checked={noCharge}
          onChange={(e) => setNoCharge(e.target.checked)}
        />
        Mark as no charge
      </label>

      <label className="field-label">
        Insurance label
        <input
          className="text-input"
          value={insuranceLabel}
          onChange={(e) => setInsuranceLabel(e.target.value)}
        />
      </label>

      {error ? <p className="field-error">{error}</p> : null}

      <div className="notes-link-appt-modal__actions">
        <button type="button" className="soft-btn" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className="primary-btn"
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {saving ? 'Saving…' : 'Save billing'}
        </button>
      </div>
    </section>
  )
}

export function NotesBillingModal({ open, snapshot, onClose, onSaved }: Props) {
  if (!open || !snapshot) return null

  return (
    <div
      className="modal-overlay notes-link-appt-overlay"
      role="presentation"
      onClick={onClose}
    >
      <NotesBillingForm
        key={`${snapshot.appointmentId}-${snapshot.feeCents}-${snapshot.clientOwesCents}-${snapshot.billingNoCharge}`}
        snapshot={snapshot}
        onClose={onClose}
        onSaved={onSaved}
      />
    </div>
  )
}
