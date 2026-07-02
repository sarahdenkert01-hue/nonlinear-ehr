import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { PacketLayoutChrome } from './PacketLayoutChrome'
import {
  type ClientFormRow,
  type FormContent,
  type FormPacketSummary,
  type FormPlaceholders,
  type FormTemplate,
  normalizeFormContent,
  parseFormContent,
  withDefaultPlaceholders,
} from './formsTypes'
import { FormFillBody } from './formFieldControls'
import { GuidedIntakeWizard } from './GuidedIntakeWizard'
import {
  GUIDED_SAVED_AT_KEY,
  GUIDED_STEP_KEY,
  initialExpandedOptionalIds,
  missingRequiredInGuidedForm,
  parseResponses,
  readGuidedStep,
  stripInternalResponseKeys,
} from './intakeFormUtils'
import { useFormPacketAssets } from './useFormPacketAssets'

type Props = {
  clientId: string
  setStatus: (s: string) => void
  onAuditRefresh?: () => void
}

function formatFormStatus(s: string): string {
  switch (s) {
    case 'assigned':
      return 'Assigned'
    case 'not_started':
      return 'Not started'
    case 'in_progress':
      return 'In progress'
    case 'completed':
      return 'Completed'
    case 'reviewed':
      return 'Reviewed'
    default:
      return s
  }
}

type SummarizeIntakeResult = {
  summary: string
  source: string
}

export function ClientFormsPage({ clientId, setStatus, onAuditRefresh }: Props) {
  const [rows, setRows] = useState<ClientFormRow[]>([])
  const [templates, setTemplates] = useState<FormTemplate[]>([])
  const [packets, setPackets] = useState<FormPacketSummary[]>([])
  const [assignOpen, setAssignOpen] = useState(false)
  const [packetAssignOpen, setPacketAssignOpen] = useState(false)
  const [pickTemplateId, setPickTemplateId] = useState('')
  const [pickPacketId, setPickPacketId] = useState('')
  const [activeRow, setActiveRow] = useState<ClientFormRow | null>(null)
  const [fillContent, setFillContent] = useState<FormContent | null>(null)
  const [fillValues, setFillValues] = useState<Record<string, unknown>>({})
  const [fillNotes, setFillNotes] = useState('')
  const [signedDateInput, setSignedDateInput] = useState('')
  const [guidedExpandedOptional, setGuidedExpandedOptional] = useState<Set<string>>(() => new Set())
  const [autosaveStatus, setAutosaveStatus] = useState('')
  const [intakeSummary, setIntakeSummary] = useState('')
  const [intakeSummarySource, setIntakeSummarySource] = useState('')
  const [intakeSummaryLoading, setIntakeSummaryLoading] = useState(false)
  const skipNextAutosave = useRef(true)

  const packetAssets = useFormPacketAssets()

  const packetPlaceholders = useMemo((): FormPlaceholders | null => {
    if (!fillContent) return null
    return withDefaultPlaceholders(fillContent).placeholders!
  }, [fillContent])

  const isGuidedIntake = Boolean(fillContent?.meta?.guided_intake)

  const load = useCallback(async () => {
    if (!isTauri() || !clientId.trim()) {
      await Promise.resolve()
      setRows([])
      setTemplates([])
      setPackets([])
      return
    }
    try {
      const [cf, tpl, pk] = await Promise.all([
        invoke<ClientFormRow[]>('list_client_forms', { payload: { client_id: clientId } }),
        invoke<FormTemplate[]>('list_form_templates', { payload: { include_archived: false } }),
        invoke<FormPacketSummary[]>('list_form_packets', { payload: { include_archived: false } }),
      ])
      setRows(cf)
      setTemplates(tpl.filter((t) => t.is_active && !t.is_archived))
      setPackets(pk.filter((p) => !p.is_archived))
    } catch (e) {
      setStatus(`Failed to load client forms: ${String(e)}`)
    }
  }, [clientId, setStatus])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => {
      if (!cancelled) void load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  const assignableTemplates = useMemo(
    () => templates.filter((t) => t.is_active && !t.is_archived),
    [templates],
  )

  const openRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.archived_at == null &&
          (r.status === 'assigned' || r.status === 'not_started' || r.status === 'in_progress'),
      ),
    [rows],
  )
  const doneRows = useMemo(
    () =>
      rows.filter(
        (r) => r.archived_at == null && (r.status === 'completed' || r.status === 'reviewed'),
      ),
    [rows],
  )
  const archivedRows = useMemo(() => rows.filter((r) => r.archived_at != null || r.status === 'archived'), [rows])

  const resetModalState = useCallback(() => {
    setActiveRow(null)
    setFillContent(null)
    setFillValues({})
    setFillNotes('')
    setSignedDateInput('')
    setGuidedExpandedOptional(new Set())
    setAutosaveStatus('')
    setIntakeSummary('')
    setIntakeSummarySource('')
    setIntakeSummaryLoading(false)
    skipNextAutosave.current = true
  }, [])

  const openFill = async (row: ClientFormRow) => {
    if (!isTauri()) return
    try {
      const tpl = await invoke<FormTemplate>('get_form_template', { payload: { id: row.form_template_id } })
      const snap = row.content_snapshot_json?.trim()
      const useSnap = Boolean(snap && snap !== '{}')
      const json = useSnap ? snap! : tpl.content_json
      const parsed = withDefaultPlaceholders(normalizeFormContent(parseFormContent(json)))
      const vals = parseResponses(row.response_json)
      setActiveRow(row)
      setFillContent(parsed)
      setFillValues(vals)
      setFillNotes(row.notes ?? '')
      setGuidedExpandedOptional(initialExpandedOptionalIds(parsed, vals))
      setIntakeSummary('')
      setIntakeSummarySource('')
      const sd =
        row.signed_at != null && row.signed_at > 0
          ? new Date(row.signed_at * 1000).toISOString().slice(0, 10)
          : ''
      setSignedDateInput(sd)
      skipNextAutosave.current = true
    } catch (e) {
      setStatus(`Failed to open form: ${String(e)}`)
    }
  }

  const persistToServer = useCallback(
    async (opts: {
      status: string
      markCompleted?: boolean
      markReviewed?: boolean
      closeModal: boolean
      silent?: boolean
    }) => {
      if (!activeRow || !isTauri()) return
      const now = Math.floor(Date.now() / 1000)
      let status = opts.status
      let completed_at: number | null | undefined = activeRow.completed_at ?? undefined
      let reviewed_at: number | null | undefined = activeRow.reviewed_at ?? undefined
      if (opts.markCompleted) {
        status = 'completed'
        completed_at = now
      }
      if (opts.markReviewed) {
        status = 'reviewed'
        reviewed_at = now
      }
      let signed_at: number | null = activeRow.signed_at
      if (signedDateInput.trim() !== '') {
        const t = Math.floor(new Date(`${signedDateInput}T12:00:00`).getTime() / 1000)
        signed_at = Number.isFinite(t) ? t : null
      }
      try {
        await invoke('update_client_form', {
          payload: {
            id: activeRow.id,
            status,
            response_json: JSON.stringify(fillValues),
            notes: fillNotes,
            completed_at: completed_at ?? null,
            reviewed_at: reviewed_at ?? null,
            signed_at,
            archive: false,
          },
        })
        if (!opts.silent) {
          setStatus(opts.closeModal ? 'Form saved.' : 'Progress saved on this device.')
        } else {
          setAutosaveStatus('Saved on this device')
          window.setTimeout(() => setAutosaveStatus(''), 2400)
        }
        if (opts.closeModal) {
          resetModalState()
        }
        onAuditRefresh?.()
        await load()
      } catch (e) {
        setStatus(`Save failed: ${String(e)}`)
      }
    },
    [
      activeRow,
      fillValues,
      fillNotes,
      signedDateInput,
      load,
      onAuditRefresh,
      resetModalState,
      setStatus,
    ],
  )

  useEffect(() => {
    if (!activeRow || !fillContent?.meta?.guided_intake) return
    const ro = activeRow.status === 'completed' || activeRow.status === 'reviewed'
    if (ro) return
    if (skipNextAutosave.current) {
      skipNextAutosave.current = false
      return
    }
    const t = window.setTimeout(() => {
      void persistToServer({ status: 'in_progress', closeModal: false, silent: true })
    }, 900)
    return () => window.clearTimeout(t)
  }, [fillValues, activeRow, fillContent, persistToServer])

  const saveFill = async (opts?: { markCompleted?: boolean; markReviewed?: boolean }) => {
    if (!activeRow || !fillContent) return
    if (opts?.markCompleted && fillContent.meta?.guided_intake) {
      const miss = missingRequiredInGuidedForm(fillContent, fillValues, guidedExpandedOptional)
      if (miss.length > 0) {
        setStatus(`Please complete required items: ${miss.slice(0, 6).join('; ')}${miss.length > 6 ? '…' : ''}`)
        return
      }
    }
    let nextStatus = activeRow.status
    if (opts?.markCompleted) nextStatus = 'completed'
    else if (opts?.markReviewed) nextStatus = 'reviewed'
    await persistToServer({
      status: nextStatus,
      markCompleted: opts?.markCompleted,
      markReviewed: opts?.markReviewed,
      closeModal: Boolean(opts?.markCompleted || opts?.markReviewed),
    })
  }

  const archiveRow = async (row: ClientFormRow) => {
    if (!isTauri()) return
    if (!window.confirm('Archive this form for this client?')) return
    try {
      await invoke('update_client_form', {
        payload: {
          id: row.id,
          status: 'archived',
          response_json: row.response_json,
          notes: row.notes,
          completed_at: row.completed_at,
          reviewed_at: row.reviewed_at,
          signed_at: row.signed_at,
          archive: true,
        },
      })
      setStatus('Form archived.')
      onAuditRefresh?.()
      await load()
    } catch (e) {
      setStatus(`Archive failed: ${String(e)}`)
    }
  }

  const assign = async () => {
    if (!pickTemplateId || !isTauri()) {
      setStatus('Choose a template.')
      return
    }
    try {
      await invoke('assign_client_form', {
        payload: { client_id: clientId, form_template_id: pickTemplateId },
      })
      setStatus('Form assigned.')
      setAssignOpen(false)
      setPickTemplateId('')
      onAuditRefresh?.()
      await load()
    } catch (e) {
      setStatus(`Assign failed: ${String(e)}`)
    }
  }

  const assignPacket = async () => {
    if (!pickPacketId || !isTauri()) {
      setStatus('Choose a packet.')
      return
    }
    try {
      await invoke('assign_form_packet_to_client', {
        payload: { client_id: clientId, packet_id: pickPacketId },
      })
      setStatus('Packet assigned — forms appear in Open.')
      setPacketAssignOpen(false)
      setPickPacketId('')
      onAuditRefresh?.()
      await load()
    } catch (e) {
      setStatus(`Packet assign failed: ${String(e)}`)
    }
  }

  const runSummarize = async () => {
    if (!activeRow || !fillContent) return
    setIntakeSummaryLoading(true)
    setIntakeSummary('')
    try {
      const stripped = stripInternalResponseKeys(fillValues)
      const r = await invoke<SummarizeIntakeResult>('summarize_intake_form_responses', {
        payload: {
          content_snapshot_json: activeRow.content_snapshot_json,
          response_json: JSON.stringify(stripped),
        },
      })
      setIntakeSummary(r.summary)
      setIntakeSummarySource(r.source)
    } catch (e) {
      setStatus(`Summary failed: ${String(e)}`)
    } finally {
      setIntakeSummaryLoading(false)
    }
  }

  const copyResponsesPlain = async () => {
    const stripped = stripInternalResponseKeys(fillValues)
    const lines: string[] = []
    const n = normalizeFormContent(withDefaultPlaceholders(fillContent!))
    for (const sec of n.sections) {
      lines.push(`## ${sec.title}`)
      for (const f of sec.fields) {
        const v = stripped[f.id]
        lines.push(`- ${f.label}: ${v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      }
    }
    const text = lines.join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setStatus('Responses copied as plain text.')
    } catch {
      setStatus('Clipboard unavailable in this environment.')
    }
  }

  const readOnlyFields =
    activeRow?.status === 'completed' || activeRow?.status === 'reviewed'
  const showMarkReviewedInModal = activeRow?.status === 'completed'
  const showIntakeReview = Boolean(
    activeRow && fillContent?.meta?.guided_intake && (activeRow.status === 'completed' || activeRow.status === 'reviewed'),
  )

  const guidedStep = readGuidedStep(fillValues)

  return (
    <section className="page client-forms-page">
      <h2 className="client-chart-tab-heading">Forms & packets</h2>
      <p className="page-intro client-forms-intro">
        Local-only paperwork tracking. Assign individual templates or a full intake packet from the Forms Library.
        Guided intakes autosave on this device while in progress.
      </p>
      <div className="button-row client-forms-actions">
        <button type="button" className="soft-btn primary-btn" onClick={() => setAssignOpen(true)}>
          Assign form
        </button>
        <button type="button" className="soft-btn primary-btn" onClick={() => setPacketAssignOpen(true)}>
          Assign packet
        </button>
      </div>

      <h3 className="client-forms-subhead">Open</h3>
      {openRows.length === 0 ? (
        <p className="field-help">No open forms.</p>
      ) : (
        <ul className="client-forms-list">
          {openRows.map((r) => (
            <li key={r.id} className="client-forms-list-item">
              <div>
                <p className="client-forms-list-title">{r.template_title}</p>
                <p className="field-help">
                  {r.template_category} · {formatFormStatus(r.status)}
                  {r.assigned_at ? ` · assigned ${new Date(r.assigned_at * 1000).toLocaleDateString()}` : ''}
                  {typeof r.template_version === 'number' ? ` · revision ${r.template_version}` : ''}
                </p>
              </div>
              <div className="button-row">
                <button type="button" className="soft-btn primary-btn" onClick={() => void openFill(r)}>
                  Open form
                </button>
                <button type="button" className="soft-btn" onClick={() => void archiveRow(r)}>
                  Archive
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="client-forms-subhead">Completed / reviewed</h3>
      {doneRows.length === 0 ? (
        <p className="field-help">None yet.</p>
      ) : (
        <ul className="client-forms-list">
          {doneRows.map((r) => (
            <li key={r.id} className="client-forms-list-item">
              <div>
                <p className="client-forms-list-title">{r.template_title}</p>
                <p className="field-help">
                  {formatFormStatus(r.status)}
                  {typeof r.template_version === 'number' ? ` · revision ${r.template_version}` : ''}
                  {r.completed_at ? ` · completed ${new Date(r.completed_at * 1000).toLocaleDateString()}` : ''}
                  {r.reviewed_at ? ` · reviewed ${new Date(r.reviewed_at * 1000).toLocaleDateString()}` : ''}
                </p>
              </div>
              <div className="button-row">
                <button type="button" className="soft-btn" onClick={() => void openFill(r)}>
                  View
                </button>
                {r.status === 'completed' ? (
                  <button
                    type="button"
                    className="soft-btn primary-btn"
                    onClick={async () => {
                      if (!isTauri()) return
                      const now = Math.floor(Date.now() / 1000)
                      try {
                        await invoke('update_client_form', {
                          payload: {
                            id: r.id,
                            status: 'reviewed',
                            response_json: r.response_json,
                            notes: r.notes,
                            completed_at: r.completed_at,
                            reviewed_at: now,
                            signed_at: r.signed_at,
                            archive: false,
                          },
                        })
                        setStatus('Marked reviewed.')
                        onAuditRefresh?.()
                        await load()
                      } catch (e) {
                        setStatus(`Failed: ${String(e)}`)
                      }
                    }}
                  >
                    Mark reviewed
                  </button>
                ) : null}
                <button type="button" className="soft-btn" onClick={() => void archiveRow(r)}>
                  Archive
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="client-forms-subhead">Archived</h3>
      {archivedRows.length === 0 ? (
        <p className="field-help">No archived forms.</p>
      ) : (
        <ul className="client-forms-list client-forms-list--muted">
          {archivedRows.map((r) => (
            <li key={r.id} className="client-forms-list-item">
              <p className="client-forms-list-title">{r.template_title}</p>
              <p className="field-help">
                Archived{' '}
                {r.archived_at ? new Date(r.archived_at * 1000).toLocaleDateString() : '—'}
              </p>
            </li>
          ))}
        </ul>
      )}

      {assignOpen ? (
        <div className="modal-overlay" role="presentation" onClick={() => setAssignOpen(false)}>
          <div
            className="modal-card forms-library-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-form-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="assign-form-title">Assign form</h2>
            <label className="field">
              <span>Template</span>
              <select
                className="text-input"
                value={pickTemplateId}
                onChange={(e) => setPickTemplateId(e.target.value)}
              >
                <option value="">Choose…</option>
                {assignableTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} — {t.category} (revision {t.version})
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              <button type="button" className="soft-btn primary-btn" onClick={() => void assign()}>
                Assign
              </button>
              <button type="button" className="soft-btn" onClick={() => setAssignOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {packetAssignOpen ? (
        <div className="modal-overlay" role="presentation" onClick={() => setPacketAssignOpen(false)}>
          <div
            className="modal-card forms-library-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-packet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="assign-packet-title">Assign packet</h2>
            <p className="field-help">Creates one client form per template in the packet, in library order.</p>
            <label className="field">
              <span>Packet</span>
              <select
                className="text-input"
                value={pickPacketId}
                onChange={(e) => setPickPacketId(e.target.value)}
              >
                <option value="">Choose…</option>
                {packets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.template_count} forms)
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              <button type="button" className="soft-btn primary-btn" onClick={() => void assignPacket()}>
                Assign packet
              </button>
              <button type="button" className="soft-btn" onClick={() => setPacketAssignOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {activeRow && fillContent ? (
        <div className="modal-overlay" role="presentation" onClick={() => resetModalState()}>
          <div
            className="modal-card client-forms-modal client-forms-modal--packet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fill-form-title"
            onClick={(e) => e.stopPropagation()}
          >
            {packetPlaceholders ? (
              <PacketLayoutChrome
                placeholders={packetPlaceholders}
                branding={packetAssets.branding}
                therapistSignature={packetAssets.therapistSignature}
                region="header"
              />
            ) : null}
            <h2 id="fill-form-title">{fillContent.title?.trim() || activeRow.template_title}</h2>
            <p className="client-forms-packet-meta">
              Revision {activeRow.template_version} · snapshot from assignment · {formatFormStatus(activeRow.status)}
              {activeRow.status === 'reviewed' ? (
                <span className="client-forms-locked-badge">Reviewed · read-only</span>
              ) : activeRow.status === 'completed' ? (
                <span className="client-forms-locked-badge">Completed · answers locked</span>
              ) : null}
            </p>
            {isGuidedIntake && !readOnlyFields && autosaveStatus ? (
              <p className="guided-intake-autosave" role="status">
                {autosaveStatus}
              </p>
            ) : null}
            {fillContent.disclaimer ? <p className="client-forms-packet-disclaimer">{fillContent.disclaimer}</p> : null}
            {isGuidedIntake ? (
              <GuidedIntakeWizard
                content={fillContent}
                values={fillValues}
                readOnly={readOnlyFields}
                stepIndex={guidedStep}
                onStepIndexChange={(i) =>
                  setFillValues((prev) => ({
                    ...prev,
                    [GUIDED_STEP_KEY]: i,
                    [GUIDED_SAVED_AT_KEY]: Math.floor(Date.now() / 1000),
                  }))
                }
                expandedOptionalIds={guidedExpandedOptional}
                onExpandedOptionalIdsChange={setGuidedExpandedOptional}
                onChange={(id, v) => setFillValues((prev) => ({ ...prev, [id]: v }))}
              />
            ) : (
              <FormFillBody
                content={fillContent}
                values={fillValues}
                readOnly={readOnlyFields}
                onChange={(id, v) => setFillValues((prev) => ({ ...prev, [id]: v }))}
              />
            )}
            {packetPlaceholders ? (
              <PacketLayoutChrome
                placeholders={packetPlaceholders}
                branding={packetAssets.branding}
                therapistSignature={packetAssets.therapistSignature}
                region="footer"
              />
            ) : null}
            {showIntakeReview ? (
              <div className="intake-review-panel card">
                <h3 className="intake-review-title">Intake review</h3>
                <p className="field-help">
                  Highlights are derived only from submitted answers. Use Generate for a local AI draft (or a stub if
                  the engine is offline). Never fabricate clinical facts beyond the text below.
                </p>
                <div className="button-row intake-review-actions">
                  <button
                    type="button"
                    className="soft-btn primary-btn"
                    disabled={intakeSummaryLoading}
                    onClick={() => void runSummarize()}
                  >
                    {intakeSummaryLoading ? 'Generating…' : 'Generate intake summary'}
                  </button>
                  <button type="button" className="soft-btn" onClick={() => void copyResponsesPlain()}>
                    Copy responses (plain text)
                  </button>
                  {intakeSummary ? (
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(intakeSummary)
                          setStatus('Summary copied.')
                        } catch {
                          setStatus('Clipboard unavailable.')
                        }
                      }}
                    >
                      Copy summary
                    </button>
                  ) : null}
                </div>
                {intakeSummarySource ? (
                  <p className="field-help">Source: {intakeSummarySource === 'ollama' ? 'Local AI (Ollama)' : intakeSummarySource}</p>
                ) : null}
                {intakeSummary ? (
                  <pre className="intake-review-summary">{intakeSummary}</pre>
                ) : null}
              </div>
            ) : null}
            <label className="field">
              <span>Notes (internal)</span>
              <textarea
                className="text-area small"
                rows={3}
                disabled={readOnlyFields}
                value={fillNotes}
                onChange={(e) => setFillNotes(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Signed date (optional)</span>
              <input
                type="date"
                className="text-input"
                disabled={readOnlyFields}
                value={signedDateInput}
                onChange={(e) => setSignedDateInput(e.target.value)}
              />
            </label>
            <div className="button-row client-forms-modal-actions">
              {!readOnlyFields ? (
                <>
                  <button
                    type="button"
                    className="soft-btn"
                    onClick={() => void persistToServer({ status: isGuidedIntake ? 'in_progress' : activeRow.status, closeModal: false, silent: false })}
                  >
                    Save &amp; continue later
                  </button>
                  <button type="button" className="soft-btn primary-btn" onClick={() => void saveFill({ markCompleted: true })}>
                    Mark completed
                  </button>
                </>
              ) : null}
              {showMarkReviewedInModal ? (
                <button type="button" className="soft-btn primary-btn" onClick={() => void saveFill({ markReviewed: true })}>
                  Mark reviewed
                </button>
              ) : null}
              <button type="button" className="soft-btn" onClick={() => resetModalState()}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
