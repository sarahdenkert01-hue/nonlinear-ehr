import { useCallback, useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { AppointmentBillingPicker, type AppointmentBillingAction } from './AppointmentBillingPicker'
import { BillingDetailDrawer } from './BillingDetailDrawer'
import './insurance-billing.css'
import type {
  BillingWorkbenchHome,
  BillingWorkbenchRow,
} from './insuranceBillingUtils'
import { formatUsdFromCents, statusBadgeClass } from './insuranceBillingUtils'

type ClientRow = {
  id: string
  name: string
  preferred_name?: string | null
}

type Props = {
  clients: ClientRow[]
  lockedClientId?: string | null
  setStatus: (msg: string) => void
}

function clientLabel(c: ClientRow): string {
  return c.preferred_name?.trim() || c.name || 'Client'
}

function BillingSection({
  title,
  empty,
  rows,
  selectedId,
  onSelect,
  hideTitle,
}: {
  title: string
  empty: string
  rows: BillingWorkbenchRow[]
  selectedId: string | null
  onSelect: (row: BillingWorkbenchRow) => void
  hideTitle?: boolean
}) {
  if (rows.length === 0) return null
  return (
    <section className="bw-section">
      {!hideTitle && title ? <h2 className="bw-section-title">{title}</h2> : null}
      {rows.length === 0 ? (
        <p className="field-help">{empty}</p>
      ) : (
        <ul className="bw-row-list">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className={`bw-row${selectedId === row.id ? ' is-selected' : ''}${row.needsReview ? ' needs-review' : ''}`}
                onClick={() => onSelect(row)}
              >
                <span className="bw-row-text">
                  <span className="bw-row-title">{row.title}</span>
                  <span className="bw-row-sub">{row.subtitle}</span>
                </span>
                <span className="bw-row-end">
                  {row.amountCents != null ? (
                    <span className="bw-row-amount">{formatUsdFromCents(row.amountCents)}</span>
                  ) : null}
                  <span className={statusBadgeClass('session', row.statusKey)}>
                    {row.statusLabel}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function InsuranceBillingPage({ clients, lockedClientId = null, setStatus }: Props) {
  const [clientFilter, setClientFilter] = useState(() => lockedClientId ?? '')
  const [home, setHome] = useState<BillingWorkbenchHome | null>(null)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<BillingWorkbenchRow | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerActions, setPickerActions] = useState<AppointmentBillingAction[]>(['invoice'])
  const [importOpen, setImportOpen] = useState(false)
  const [importJson, setImportJson] = useState('')

  const activeClientId = lockedClientId ?? (clientFilter.trim() || null)
  const activeClient = clients.find((c) => c.id === activeClientId) ?? null

  const loadHome = useCallback(async () => {
    if (!isTauri()) return
    const data = await invoke<BillingWorkbenchHome>('get_billing_workbench_home', {
      clientId: activeClientId ?? undefined,
    })
    setHome(data)
  }, [activeClientId])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      setLoading(true)
      try {
        await loadHome()
      } catch (err) {
        if (!cancelled) setStatus(`Could not load billing: ${String(err)}`)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [loadHome, setStatus])

  const selectRow = (row: BillingWorkbenchRow) => {
    setSelected(row)
    if (isTauri()) {
      void invoke('log_compass_workflow_action', {
        payload: {
          action: 'billing_session_selected',
          entity_type: row.kind,
          entity_id: row.id,
          details: row.title,
        },
      }).catch(() => {})
    }
  }

  const openPicker = (actions: AppointmentBillingAction[]) => {
    if (!activeClientId) {
      setStatus('Choose a client to bill a session.')
      return
    }
    setPickerActions(actions)
    setPickerOpen(true)
  }

  const importPaymentReport = async () => {
    try {
      const payload = JSON.parse(importJson) as {
        payerName: string
        remittanceDate: number
        payments: { claimNumber: string; paidCents: number }[]
      }
      await invoke('import_era_835', payload)
      setStatus('Payment report imported. Review under Payments to post.')
      setImportOpen(false)
      await loadHome()
    } catch (err) {
      setStatus(`Import failed: ${String(err)}`)
    }
  }

  const sections = home?.sections

  return (
    <section
      className={`page insurance-billing-page bw-page${lockedClientId ? ' insurance-billing-page--embedded' : ''}`}
    >
      <div className="bw-page-head">
        <div>
          <h1>{lockedClientId ? 'Billing' : 'Billing workbench'}</h1>
          <p className="page-intro bw-intro">
            What needs your attention — sessions to bill, claims, and insurance payments.
          </p>
        </div>
        {home ? (
          <div className="bw-connection">
            <span className={home.connectionOk ? 'ib-badge ib-badge--ok' : 'ib-badge ib-badge--warn'}>
              {home.connectionLabel}
            </span>
          </div>
        ) : null}
      </div>

      {home?.stubMode ? (
        <p className="bw-stub-banner" role="status">
          Insurance billing is in <strong>test mode</strong> on this device. Submission and payment
          import use simplified local stubs — not live payer processing.
        </p>
      ) : null}

      {home?.localOnlyNotice ? (
        <p className="field-help bw-local-notice">{home.localOnlyNotice}</p>
      ) : null}

      {!lockedClientId ? (
        <div className="bw-toolbar">
          <label className="ib-client-filter">
            <span className="ib-field-label">Filter by client</span>
            <select
              className="text-input"
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
            >
              <option value="">All clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {clientLabel(c)}
                </option>
              ))}
            </select>
          </label>
          {activeClientId ? (
            <button
              type="button"
              className="soft-btn primary-btn"
              onClick={() => openPicker(['invoice', 'claim'])}
            >
              Bill a session…
            </button>
          ) : null}
        </div>
      ) : (
        <div className="button-row bw-toolbar">
          <button
            type="button"
            className="soft-btn primary-btn"
            onClick={() => openPicker(['invoice', 'claim'])}
          >
            Bill a session…
          </button>
        </div>
      )}

      <div className={`bw-layout${selected ? ' bw-layout--with-drawer' : ''}`}>
        <div className="bw-queue-panel">
          {loading ? <p className="field-help">Loading…</p> : null}

          {!loading && sections ? (
            <>
              <BillingSection
                title="Sessions ready to bill"
                empty="No sessions waiting."
                rows={sections.readyToBill}
                selectedId={selected?.id ?? null}
                onSelect={selectRow}
              />
              <BillingSection
                title="Draft claims"
                empty="No draft claims."
                rows={sections.draftClaims}
                selectedId={selected?.id ?? null}
                onSelect={selectRow}
              />
              <BillingSection
                title="Submitted claims"
                empty="No submitted claims in progress."
                rows={sections.submittedClaims}
                selectedId={selected?.id ?? null}
                onSelect={selectRow}
              />

              <section className="bw-section">
                <div className="bw-section-head">
                  <div>
                    <h2 className="bw-section-title">Insurance payments</h2>
                    <p className="field-help bw-section-sub">
                      Import or review payer payment reports.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="soft-btn"
                    onClick={() => setImportOpen(true)}
                  >
                    Import payment report
                  </button>
                </div>
                <BillingSection
                  title="Payments to post"
                  empty="No payments waiting to post."
                  rows={sections.paymentsToPost}
                  selectedId={selected?.id ?? null}
                  onSelect={selectRow}
                  hideTitle
                />
              </section>

              <BillingSection
                title="Client balances"
                empty="No outstanding balances."
                rows={sections.clientBalances}
                selectedId={selected?.id ?? null}
                onSelect={selectRow}
              />
              <BillingSection
                title="Needs review"
                empty="Nothing flagged for review."
                rows={sections.needsReview}
                selectedId={selected?.id ?? null}
                onSelect={selectRow}
              />

              {!sections.readyToBill.length &&
              !sections.draftClaims.length &&
              !sections.submittedClaims.length &&
              !sections.paymentsToPost.length &&
              !sections.clientBalances.length &&
              !sections.needsReview.length ? (
                <p className="field-help">You&apos;re all caught up on billing.</p>
              ) : null}
            </>
          ) : null}
        </div>

        {selected ? (
          <BillingDetailDrawer
            row={selected}
            stubMode={home?.stubMode ?? true}
            onClose={() => setSelected(null)}
            onAction={setStatus}
            onRefresh={() => void loadHome()}
          />
        ) : null}
      </div>

      {importOpen ? (
        <div className="modal-overlay" role="presentation" onClick={() => setImportOpen(false)}>
          <section
            className="modal-card bw-import-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Import payment report"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Import payment report</h2>
            <p className="field-help">
              For testing: paste a simplified payment report. Production use would accept ERA / 835
              remittance files from your payer.
            </p>
            <details className="bw-advanced-details">
              <summary>Advanced: payment report data (ERA / 835 style JSON)</summary>
              <textarea
                className="text-input bw-era-json"
                rows={12}
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                spellCheck={false}
              />
            </details>
            <div className="button-row">
              <button type="button" className="soft-btn" onClick={() => setImportOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void importPaymentReport()}
              >
                Import
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {activeClientId && activeClient ? (
        <AppointmentBillingPicker
          open={pickerOpen}
          clientId={activeClientId}
          clientName={clientLabel(activeClient)}
          allowedActions={pickerActions}
          onClose={() => setPickerOpen(false)}
          onComplete={(msg) => {
            setStatus(msg)
            void loadHome()
          }}
        />
      ) : null}
    </section>
  )
}
