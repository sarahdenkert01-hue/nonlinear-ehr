import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { BillingItemDetail, BillingWorkbenchRow } from './insuranceBillingUtils'
import { BillingWorkflowTrail } from './BillingWorkflowTrail'
import {
  auditActionLabel,
  formatShortDate,
  formatUsdFromCents,
  ledgerEntryLabel,
  readinessStatusLabel,
  statusBadgeClass,
} from './insuranceBillingUtils'

type Props = {
  row: BillingWorkbenchRow
  stubMode: boolean
  onClose: () => void
  onAction: (message: string) => void
  onRefresh: () => void
}

export function BillingDetailDrawer({ row, stubMode, onClose, onAction, onRefresh }: Props) {
  const [detail, setDetail] = useState<BillingItemDetail | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [diagnosisInput, setDiagnosisInput] = useState('')
  const [serviceCodeInput, setServiceCodeInput] = useState('')
  const [posInput, setPosInput] = useState('11')
  const [clinicianInput, setClinicianInput] = useState('')
  const [modifiersInput, setModifiersInput] = useState('')
  const [paymentPreviewOpen, setPaymentPreviewOpen] = useState(false)
  const [clientPaymentAmount, setClientPaymentAmount] = useState('')
  const [clientPaymentMethod, setClientPaymentMethod] = useState('cash')
  const [clientPaymentNote, setClientPaymentNote] = useState('')

  const rawDetailId = row.id.replace(/^(session|claim|payment|balance)-/, '')

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      try {
        const d = await invoke<BillingItemDetail>('get_billing_item_detail', {
          kind: row.kind,
          id: rawDetailId,
        })
        if (!cancelled) {
          setDetail(d)
          const clinical = d.clinical ?? d.claimClinical
          if (clinical) {
            setDiagnosisInput(clinical.diagnosisCodes.join(', '))
            setServiceCodeInput(clinical.serviceCode)
            setPosInput(clinical.placeOfService || '11')
            setClinicianInput(clinical.renderingClinician)
            setModifiersInput(clinical.serviceModifiers.join(', '))
          }
        }
      } catch {
        if (!cancelled) setDetail(null)
      }
    })
    return () => {
      cancelled = true
    }
  }, [row.id, row.kind, rawDetailId])

  const reloadDetail = async () => {
    const d = await invoke<BillingItemDetail>('get_billing_item_detail', {
      kind: row.kind,
      id: rawDetailId,
    })
    setDetail(d)
    const clinical = d.clinical ?? d.claimClinical
    if (clinical) {
      setDiagnosisInput(clinical.diagnosisCodes.join(', '))
      setServiceCodeInput(clinical.serviceCode)
      setPosInput(clinical.placeOfService || '11')
      setClinicianInput(clinical.renderingClinician)
      setModifiersInput(clinical.serviceModifiers.join(', '))
    }
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
      onRefresh()
      await reloadDetail()
    } finally {
      setBusy(false)
    }
  }

  const parseList = (value: string) =>
    value
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)

  const saveClinical = async () => {
    const apptId = row.appointmentId
    if (!apptId) return
    await run(async () => {
      await invoke('update_appointment_billing_clinical', {
        appointmentId: apptId,
        diagnosisCodes: parseList(diagnosisInput),
        serviceCode: serviceCodeInput.trim() || undefined,
        placeOfService: posInput.trim() || undefined,
        renderingClinician: clinicianInput.trim() || undefined,
        serviceModifiers: parseList(modifiersInput),
      })
      if (row.claimId) {
        await invoke('update_insurance_claim', {
          id: row.claimId,
          diagnosisCodes: parseList(diagnosisInput),
          serviceCode: serviceCodeInput.trim() || undefined,
          placeOfService: posInput.trim() || undefined,
          renderingClinician: clinicianInput.trim() || undefined,
          serviceModifiers: parseList(modifiersInput),
        })
      }
      onAction('Billing details saved.')
    })
  }

  const primaryAction = async () => {
    const apptId = row.appointmentId
    if (row.kind === 'payment' && row.remittanceId) {
      setPaymentPreviewOpen(true)
      return
    }
    if (row.kind === 'balance' && row.clientId && row.invoiceId) {
      const cents = Math.round(parseFloat(clientPaymentAmount || '0') * 100)
      if (cents <= 0) {
        onAction('Enter a payment amount greater than zero.')
        return
      }
      await run(async () => {
        await invoke('record_client_payment', {
          clientId: row.clientId,
          invoiceId: row.invoiceId,
          amountCents: cents,
          paymentMethod: clientPaymentMethod,
          paymentDate: Math.floor(Date.now() / 1000),
          note: clientPaymentNote.trim(),
        })
        onAction('Client payment recorded.')
      })
      return
    }
    if (!apptId && row.kind === 'claim' && row.claimId) {
      if (detail?.readiness && !detail.readiness.ready) {
        onAction(detail.readiness.checklistMessage)
        return
      }
      await run(async () => {
        await invoke('submit_claim_via_clearinghouse', { claimId: row.claimId })
        onAction(
          stubMode
            ? 'Claim submitted in test mode.'
            : 'Claim submitted.',
        )
      })
      return
    }
    if (!apptId) return

    if (row.nextAction.toLowerCase().includes('claim') && !row.claimId) {
      if (detail?.readiness && !detail.readiness.ready) {
        onAction(detail.readiness.checklistMessage)
        return
      }
    }

    await run(async () => {
      if (row.nextAction.toLowerCase().includes('invoice')) {
        await invoke('create_invoice_from_appointment', { appointmentId: apptId })
        onAction('Invoice created.')
      } else if (row.nextAction.toLowerCase().includes('claim') && !row.claimId) {
        await invoke('create_claim_from_appointment', { appointmentId: apptId })
        onAction('Insurance claim created.')
      } else if (row.claimId && (row.statusKey === 'ready_to_submit' || row.nextAction.toLowerCase().includes('submit'))) {
        if (detail?.readiness && !detail.readiness.ready) {
          onAction(detail.readiness.checklistMessage)
          return
        }
        await invoke('submit_claim_via_clearinghouse', { claimId: row.claimId })
        onAction(stubMode ? 'Claim submitted in test mode.' : 'Claim submitted.')
      } else if (row.nextAction.toLowerCase().includes('eligibility')) {
        onAction('Open Coverage from the client chart to check eligibility.')
      } else {
        onAction(row.nextAction)
      }
    })
  }

  const confirmPostPayment = async () => {
    if (!row.remittanceId) return
    await run(async () => {
      await invoke('post_era_remittance', { remittanceId: row.remittanceId })
      setPaymentPreviewOpen(false)
      onAction('Insurance payment posted.')
    })
  }

  const fee = row.feeCents ?? row.amountCents
  const preview = detail?.paymentPreview
  const primaryLabel =
    row.kind === 'payment'
      ? 'Review and post payment'
      : row.kind === 'balance'
        ? 'Record payment'
        : row.nextAction
  const actionNeedsReadiness =
    primaryLabel.toLowerCase().includes('submit') ||
    (primaryLabel.toLowerCase().includes('claim') && !row.claimId)

  return (
    <aside className="bw-drawer" aria-label="Billing details">
      <div className="bw-drawer-head">
        <h2 className="bw-drawer-title">Details</h2>
        <button type="button" className="soft-btn bw-drawer-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>

      <div className="bw-drawer-body">
        <p className="bw-drawer-primary-title">{row.title}</p>
        {row.clientName ? <p className="bw-drawer-meta">{row.clientName}</p> : null}
        <p className="bw-drawer-meta">{row.subtitle}</p>

        <span className={statusBadgeClass('session', row.statusKey)}>{row.statusLabel}</span>

        {detail?.readiness && !detail.readiness.ready ? (
          <div className="bw-readiness-checklist" role="alert">
            <p className="bw-readiness-title">Before this claim can be submitted</p>
            <p>{detail.readiness.checklistMessage}</p>
          </div>
        ) : null}

        {detail?.readiness?.ready ? (
          <p className="bw-readiness-ok">
            Claim readiness: {readinessStatusLabel(detail.readiness.readinessStatus)}
          </p>
        ) : null}

        {(detail?.testSubmissionWarning || (stubMode && row.kind === 'claim' && row.statusKey === 'submitted_test')) ? (
          <p className="bw-test-warning" role="status">
            {detail?.testSubmissionWarning ??
              'Test submission — no real payer submission occurred.'}
          </p>
        ) : null}

        {row.kind === 'session' && detail ? (
          <BillingWorkflowTrail
            steps={detail.workflowSteps}
            activeKey={row.workflowStep ?? row.statusKey}
          />
        ) : null}

        {(row.appointmentId || row.kind === 'claim') ? (
          <section className="bw-clinical-section">
            <h3 className="bw-section-mini-title">Session billing details</h3>
            <label className="bw-field">
              <span>Diagnosis</span>
              <input
                className="text-input"
                value={diagnosisInput}
                onChange={(e) => setDiagnosisInput(e.target.value)}
                placeholder="e.g. F41.1, F43.10"
              />
            </label>
            <label className="bw-field">
              <span>Service code</span>
              <input
                className="text-input"
                value={serviceCodeInput}
                onChange={(e) => setServiceCodeInput(e.target.value)}
                placeholder="90837"
              />
            </label>
            <label className="bw-field">
              <span>Location type</span>
              <input
                className="text-input"
                value={posInput}
                onChange={(e) => setPosInput(e.target.value)}
                placeholder="11 — Office"
              />
            </label>
            <label className="bw-field">
              <span>Clinician</span>
              <input
                className="text-input"
                value={clinicianInput}
                onChange={(e) => setClinicianInput(e.target.value)}
                placeholder="Rendering clinician"
              />
            </label>
            <details className="bw-advanced-details">
              <summary>Advanced</summary>
              <label className="bw-field">
                <span>Modifiers</span>
                <input
                  className="text-input"
                  value={modifiersInput}
                  onChange={(e) => setModifiersInput(e.target.value)}
                  placeholder="Optional, comma-separated"
                />
              </label>
            </details>
            {row.appointmentId ? (
              <button type="button" className="soft-btn" disabled={busy} onClick={() => void saveClinical()}>
                Save billing details
              </button>
            ) : null}
          </section>
        ) : null}

        <dl className="bw-detail-list">
          {fee != null ? (
            <>
              <dt>Session fee</dt>
              <dd>{formatUsdFromCents(fee)}</dd>
            </>
          ) : null}
          {row.amountCents != null && row.kind !== 'session' ? (
            <>
              <dt>Amount</dt>
              <dd>{formatUsdFromCents(row.amountCents)}</dd>
            </>
          ) : null}
          {detail?.payerName ? (
            <>
              <dt>Insurance</dt>
              <dd>{detail.payerName}</dd>
            </>
          ) : null}
          {detail?.eligibilityStatus ? (
            <>
              <dt>Eligibility</dt>
              <dd>{detail.eligibilityStatus}</dd>
            </>
          ) : null}
          {detail?.invoiceStatus ? (
            <>
              <dt>Invoice</dt>
              <dd>{detail.invoiceStatus}</dd>
            </>
          ) : null}
          {detail?.claimStatus ? (
            <>
              <dt>Claim</dt>
              <dd>{detail.claimStatus}</dd>
            </>
          ) : null}
        </dl>

        {detail?.denial ? (
          <section className="bw-denial-section">
            <h3 className="bw-section-mini-title">Payer outcome: {detail.denial.outcome}</h3>
            {detail.denial.denialReason ? (
              <p className="field-help">Reason: {detail.denial.denialReason}</p>
            ) : null}
            {detail.denial.payerNote ? (
              <p className="field-help">Payer note: {detail.denial.payerNote}</p>
            ) : null}
            <label className="bw-field">
              <span>Next action</span>
              <select
                className="text-input"
                value={detail.denial.nextAction || ''}
                onChange={(e) => {
                  if (!row.claimId) return
                  void invoke('update_insurance_claim', {
                    id: row.claimId,
                    denialNextAction: e.target.value,
                  }).then(() => onRefresh())
                }}
              >
                <option value="">Choose…</option>
                <option value="correct_and_resubmit">Correct and resubmit</option>
                <option value="client_responsibility">Mark client responsibility</option>
                <option value="archive">Archive / close</option>
              </select>
            </label>
          </section>
        ) : null}

        {row.kind === 'balance' ? (
          <section className="bw-client-payment-section">
            <h3 className="bw-section-mini-title">Record payment</h3>
            <p className="field-help">Record a payment received outside the app. This does not process cards.</p>
            <label className="bw-field">
              <span>Amount</span>
              <input
                className="text-input"
                type="number"
                min="0"
                step="0.01"
                value={clientPaymentAmount}
                onChange={(e) => setClientPaymentAmount(e.target.value)}
              />
            </label>
            <label className="bw-field">
              <span>Method</span>
              <select
                className="text-input"
                value={clientPaymentMethod}
                onChange={(e) => setClientPaymentMethod(e.target.value)}
              >
                <option value="cash">Cash</option>
                <option value="card_external">Card (external)</option>
                <option value="check">Check</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="bw-field">
              <span>Note</span>
              <input
                className="text-input"
                value={clientPaymentNote}
                onChange={(e) => setClientPaymentNote(e.target.value)}
              />
            </label>
          </section>
        ) : null}

        {detail?.ledger && detail.ledger.length > 0 ? (
          <section className="bw-ledger-section">
            <h3 className="bw-section-mini-title">Balance history</h3>
            <ul className="bw-ledger-list">
              {detail.ledger.slice(0, 12).map((entry) => (
                <li key={entry.id} className="bw-ledger-row">
                  <span className="bw-ledger-label">{ledgerEntryLabel(entry.entryType)}</span>
                  <span className="bw-ledger-meta">{formatShortDate(entry.entryDate)}</span>
                  <span className="bw-ledger-amount">{formatUsdFromCents(entry.amountCents)}</span>
                  <span className="bw-ledger-desc">{entry.description}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {detail?.auditTrail && detail.auditTrail.length > 0 ? (
          <section className="bw-audit-section">
            <h3 className="bw-section-mini-title">Activity</h3>
            <ul className="bw-audit-list">
              {detail.auditTrail.slice(0, 10).map((entry, idx) => (
                <li key={`${entry.createdAt}-${idx}`}>
                  <span className="bw-audit-action">{auditActionLabel(entry.action)}</span>
                  <span className="bw-audit-meta">{formatShortDate(entry.createdAt)}</span>
                  {entry.details ? <span className="bw-audit-detail">{entry.details}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {row.needsReview ? (
          <p className="bw-review-notice">
            This item needs your review before billing can continue. Nothing was changed
            automatically.
          </p>
        ) : null}

        <p className="bw-next-label">Suggested next step</p>
        <p className="bw-next-action">{row.nextAction}</p>

        <button
          type="button"
          className="primary-btn bw-drawer-primary-btn"
          disabled={busy || (detail?.readiness != null && !detail.readiness.ready && actionNeedsReadiness)}
          onClick={() => void primaryAction()}
        >
          {busy ? 'Working…' : primaryLabel}
        </button>

        <details
          className="bw-advanced-details"
          open={advancedOpen}
          onToggle={(e) => setAdvancedOpen((e.target as HTMLDetailsElement).open)}
        >
          <summary>Advanced details</summary>
          <dl className="bw-detail-list bw-detail-list--mono">
            {row.appointmentId ? (
              <>
                <dt>Appointment</dt>
                <dd>{row.appointmentId}</dd>
              </>
            ) : null}
            {row.invoiceId ? (
              <>
                <dt>Invoice record</dt>
                <dd>{row.invoiceId}</dd>
              </>
            ) : null}
            {row.claimId ? (
              <>
                <dt>Claim record</dt>
                <dd>{row.claimId}</dd>
              </>
            ) : null}
            {detail?.advanced.claimNumber ? (
              <>
                <dt>Claim number</dt>
                <dd>{detail.advanced.claimNumber}</dd>
              </>
            ) : null}
            {detail?.advanced.clearinghouseReference ? (
              <>
                <dt>Submission reference</dt>
                <dd>{detail.advanced.clearinghouseReference}</dd>
              </>
            ) : null}
            {detail?.advanced.traceNumber ? (
              <>
                <dt>Trace number</dt>
                <dd>{detail.advanced.traceNumber}</dd>
              </>
            ) : null}
            {detail?.advanced.eraRawSummary ? (
              <>
                <dt>Insurance payment report (raw)</dt>
                <dd className="bw-raw">{detail.advanced.eraRawSummary}</dd>
              </>
            ) : null}
          </dl>
        </details>
      </div>

      {paymentPreviewOpen && preview ? (
        <div className="bw-preview-overlay" role="presentation" onClick={() => setPaymentPreviewOpen(false)}>
          <section
            className="bw-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Payment posting preview"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Review before posting</h3>
            <p className="field-help">
              Confirm these amounts before updating invoices and client balances.
            </p>
            {preview.lines.filter((l) => !l.alreadyPosted).map((line) => (
              <div key={line.lineId} className="bw-preview-line">
                <p className="bw-preview-line-title">Claim {line.claimNumber}</p>
                <dl className="bw-detail-list">
                  <dt>Insurance paid</dt>
                  <dd>{formatUsdFromCents(line.insurancePaidCents)}</dd>
                  <dt>Allowed amount</dt>
                  <dd>{line.allowedAmountCents != null ? formatUsdFromCents(line.allowedAmountCents) : '—'}</dd>
                  <dt>Client responsibility</dt>
                  <dd>{formatUsdFromCents(line.clientResponsibilityCents)}</dd>
                  <dt>Write-off / adjustment</dt>
                  <dd>{formatUsdFromCents(line.adjustmentCents)}</dd>
                  <dt>Remaining client balance</dt>
                  <dd>{formatUsdFromCents(line.remainingClientBalanceCents)}</dd>
                  <dt>Invoice status after posting</dt>
                  <dd>{line.invoiceStatusAfter}</dd>
                  <dt>Claim status after posting</dt>
                  <dd>{line.claimStatusAfter}</dd>
                </dl>
                {line.validationIssues.length > 0 ? (
                  <p className="bw-review-notice">
                    {line.validationIssues.join(' · ')} — will move to Needs review.
                  </p>
                ) : null}
              </div>
            ))}
            <dl className="bw-detail-list bw-preview-totals">
              <dt>Total insurance paid</dt>
              <dd>{formatUsdFromCents(preview.totalInsurancePaidCents)}</dd>
            </dl>
            {!preview.canPost && preview.blockingMessage ? (
              <p className="bw-review-notice">{preview.blockingMessage}</p>
            ) : null}
            <div className="button-row">
              <button type="button" className="soft-btn" onClick={() => setPaymentPreviewOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={busy || !preview.canPost}
                onClick={() => void confirmPostPayment()}
              >
                Post payment
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </aside>
  )
}
