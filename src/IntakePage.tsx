import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  INTAKE_SYMPTOM_GROUPS,
  emptySymptomsJson,
  parseSymptomsCheckedJson,
  stringifySymptomsCheckedJson,
  type SymptomsCheckedJsonV1,
} from './intakeSymptomChecklist'

export type IntakeClient = {
  id: string
  full_name: string
}

export type IntakeFormDto = {
  id: string
  client_id: string
  presenting_concerns: string
  client_stated_goals: string
  reason_for_seeking_services: string
  symptoms_checked_json: string
  symptom_notes: string
  onset_duration: string
  frequency_intensity: string
  functional_impact: string
  work_school_impact: string
  relationship_impact: string
  daily_living_impact: string
  strengths_protective_factors: string
  coping_skills: string
  barriers: string
  trauma_history_summary: string
  risk_concerns: string
  current_medications: string
  prior_treatment: string
  diagnosis_or_clinical_focus: string
  cultural_identity_considerations: string
  sleep: string
  appetite: string
  substance_use: string
  medical_concerns: string
  clinician_summary: string
  created_at: number
  updated_at: number
}

type DeletedIntakeRow = {
  id: string
  client_id: string
  updated_at: number
}

type IntakeTextFields = {
  presenting_concerns: string
  client_stated_goals: string
  reason_for_seeking_services: string
  symptom_notes: string
  onset_duration: string
  frequency_intensity: string
  functional_impact: string
  work_school_impact: string
  relationship_impact: string
  daily_living_impact: string
  strengths_protective_factors: string
  coping_skills: string
  barriers: string
  trauma_history_summary: string
  risk_concerns: string
  current_medications: string
  prior_treatment: string
  diagnosis_or_clinical_focus: string
  cultural_identity_considerations: string
  sleep: string
  appetite: string
  substance_use: string
  medical_concerns: string
  clinician_summary: string
}

function fieldsFromDto(row: IntakeFormDto): IntakeTextFields {
  return {
    presenting_concerns: row.presenting_concerns,
    client_stated_goals: row.client_stated_goals,
    reason_for_seeking_services: row.reason_for_seeking_services,
    symptom_notes: row.symptom_notes,
    onset_duration: row.onset_duration,
    frequency_intensity: row.frequency_intensity,
    functional_impact: row.functional_impact,
    work_school_impact: row.work_school_impact,
    relationship_impact: row.relationship_impact,
    daily_living_impact: row.daily_living_impact,
    strengths_protective_factors: row.strengths_protective_factors,
    coping_skills: row.coping_skills,
    barriers: row.barriers,
    trauma_history_summary: row.trauma_history_summary,
    risk_concerns: row.risk_concerns,
    current_medications: row.current_medications,
    prior_treatment: row.prior_treatment,
    diagnosis_or_clinical_focus: row.diagnosis_or_clinical_focus,
    cultural_identity_considerations: row.cultural_identity_considerations,
    sleep: row.sleep,
    appetite: row.appetite,
    substance_use: row.substance_use,
    medical_concerns: row.medical_concerns,
    clinician_summary: row.clinician_summary,
  }
}

function emptyTextFields(): IntakeTextFields {
  return {
    presenting_concerns: '',
    client_stated_goals: '',
    reason_for_seeking_services: '',
    symptom_notes: '',
    onset_duration: '',
    frequency_intensity: '',
    functional_impact: '',
    work_school_impact: '',
    relationship_impact: '',
    daily_living_impact: '',
    strengths_protective_factors: '',
    coping_skills: '',
    barriers: '',
    trauma_history_summary: '',
    risk_concerns: '',
    current_medications: '',
    prior_treatment: '',
    diagnosis_or_clinical_focus: '',
    cultural_identity_considerations: '',
    sleep: '',
    appetite: '',
    substance_use: '',
    medical_concerns: '',
    clinician_summary: '',
  }
}

type Props = {
  clients: IntakeClient[]
  selectedClientId: string
  setSelectedClientId: (id: string) => void
  setStatus: (s: string) => void
  onAuditRefresh: () => void
}

const AUTOSAVE_MS = 900

function formatSavedAt(ts: number): string {
  try {
    return new Date(ts * 1000).toLocaleString()
  } catch {
    return '—'
  }
}

export function IntakePage({
  clients,
  selectedClientId,
  setSelectedClientId,
  setStatus,
  onAuditRefresh,
}: Props) {
  const [fields, setFields] = useState<IntakeTextFields>(emptyTextFields)
  const [symptoms, setSymptoms] = useState<SymptomsCheckedJsonV1>(emptySymptomsJson)
  const [intakeId, setIntakeId] = useState<string | null>(null)
  const [createdAt, setCreatedAt] = useState<number | null>(null)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [autosaveState, setAutosaveState] = useState<
    'idle' | 'dirty' | 'saving' | 'saved' | 'error'
  >('idle')
  const [autosaveError, setAutosaveError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [deletedRows, setDeletedRows] = useState<DeletedIntakeRow[]>([])
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingSave = useRef(false)

  const loadDeleted = useCallback(async (clientId: string) => {
    if (!clientId) {
      setDeletedRows([])
      return
    }
    try {
      const rows = await invoke<DeletedIntakeRow[]>('list_deleted_intake_forms', {
        clientId,
      })
      setDeletedRows(rows)
    } catch {
      setDeletedRows([])
    }
  }, [])

  const loadIntake = useCallback(async () => {
    if (!selectedClientId) {
      setFields(emptyTextFields())
      setSymptoms(emptySymptomsJson())
      setIntakeId(null)
      setCreatedAt(null)
      setLastSavedAt(null)
      setAutosaveState('idle')
      setDeletedRows([])
      return
    }
    setLoading(true)
    try {
      const row = await invoke<IntakeFormDto | null>('get_latest_intake_form', {
        clientId: selectedClientId,
      })
      if (row) {
        setFields(fieldsFromDto(row))
        setSymptoms(parseSymptomsCheckedJson(row.symptoms_checked_json))
        setIntakeId(row.id)
        setCreatedAt(row.created_at)
        setLastSavedAt(row.updated_at)
        setAutosaveState('saved')
      } else {
        setFields(emptyTextFields())
        setSymptoms(emptySymptomsJson())
        setIntakeId(null)
        setCreatedAt(null)
        setLastSavedAt(null)
        setAutosaveState('idle')
      }
      await loadDeleted(selectedClientId)
      setAutosaveError(null)
    } catch (e) {
      console.error('loadIntake failed', e)
      setStatus(`Failed to load intake: ${String(e)}`)
    } finally {
      setLoading(false)
    }
  }, [loadDeleted, selectedClientId, setStatus])

  useEffect(() => {
    startTransition(() => {
      void loadIntake()
    })
  }, [loadIntake])

  const buildSavePayload = useCallback(() => {
    return {
      client_id: selectedClientId,
      presenting_concerns: fields.presenting_concerns,
      client_stated_goals: fields.client_stated_goals,
      reason_for_seeking_services: fields.reason_for_seeking_services,
      symptoms_checked_json: stringifySymptomsCheckedJson(symptoms),
      symptom_notes: fields.symptom_notes,
      onset_duration: fields.onset_duration,
      frequency_intensity: fields.frequency_intensity,
      functional_impact: fields.functional_impact,
      work_school_impact: fields.work_school_impact,
      relationship_impact: fields.relationship_impact,
      daily_living_impact: fields.daily_living_impact,
      strengths_protective_factors: fields.strengths_protective_factors,
      coping_skills: fields.coping_skills,
      barriers: fields.barriers,
      trauma_history_summary: fields.trauma_history_summary,
      risk_concerns: fields.risk_concerns,
      current_medications: fields.current_medications,
      prior_treatment: fields.prior_treatment,
      diagnosis_or_clinical_focus: fields.diagnosis_or_clinical_focus,
      cultural_identity_considerations: fields.cultural_identity_considerations,
      sleep: fields.sleep,
      appetite: fields.appetite,
      substance_use: fields.substance_use,
      medical_concerns: fields.medical_concerns,
      clinician_summary: fields.clinician_summary,
    }
  }, [fields, selectedClientId, symptoms])

  const performSave = useCallback(async () => {
    if (!selectedClientId) return
    setAutosaveState('saving')
    setAutosaveError(null)
    try {
      const saved = await invoke<IntakeFormDto>('save_intake_form', {
        payload: buildSavePayload(),
      })
      pendingSave.current = false
      setIntakeId(saved.id)
      setCreatedAt(saved.created_at)
      setLastSavedAt(saved.updated_at)
      setAutosaveState('saved')
      setStatus('Intake saved.')
      onAuditRefresh()
    } catch (e) {
      console.error('performSave failed', e)
      setAutosaveState('error')
      setAutosaveError(String(e))
      setStatus(`Intake save failed: ${String(e)}`)
    }
  }, [buildSavePayload, onAuditRefresh, selectedClientId, setStatus])

  const scheduleSave = useCallback(() => {
    if (!selectedClientId) return
    pendingSave.current = true
    setAutosaveState((s) => (s === 'saving' ? s : 'dirty'))
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null
      void performSave()
    }, AUTOSAVE_MS)
  }, [performSave, selectedClientId])

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
    }
  }, [])

  const updateField = useCallback(
    (key: keyof IntakeTextFields, value: string) => {
      setFields((f) => ({ ...f, [key]: value }))
      scheduleSave()
    },
    [scheduleSave],
  )

  const toggleSymptom = useCallback(
    (symptomId: string) => {
      setSymptoms((s) => {
        const next = { ...s, checked: { ...s.checked } }
        next.checked[symptomId] = !next.checked[symptomId]
        return next
      })
      scheduleSave()
    },
    [scheduleSave],
  )

  const setGroupNote = useCallback(
    (groupId: string, note: string) => {
      setSymptoms((s) => ({
        ...s,
        groupNotes: { ...s.groupNotes, [groupId]: note },
      }))
      scheduleSave()
    },
    [scheduleSave],
  )

  const setOtherSymptoms = useCallback(
    (text: string) => {
      setSymptoms((s) => ({ ...s, otherSymptoms: text }))
      scheduleSave()
    },
    [scheduleSave],
  )

  const handleArchive = async () => {
    if (!intakeId) return
    try {
      await invoke('soft_delete_intake_form', { intakeId })
      setStatus('Intake archived.')
      onAuditRefresh()
      await loadIntake()
    } catch (e) {
      console.error('handleArchive failed', e)
      setStatus(`Archive failed: ${String(e)}`)
    }
  }

  const handleRestore = async (id: string) => {
    try {
      await invoke<IntakeFormDto>('restore_intake_form', { intakeId: id })
      setStatus('Intake restored.')
      onAuditRefresh()
      await loadIntake()
    } catch (e) {
      console.error('handleRestore failed', e)
      setStatus(`Restore failed: ${String(e)}`)
    }
  }

  const flushSave = async () => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    if (selectedClientId && (autosaveState === 'dirty' || pendingSave.current)) {
      pendingSave.current = false
      await performSave()
    }
  }

  const autosaveLabel =
    autosaveState === 'saving'
      ? 'Saving…'
      : autosaveState === 'dirty'
        ? 'Unsaved changes…'
        : autosaveState === 'error'
          ? autosaveError ?? 'Save error'
          : autosaveState === 'saved' && lastSavedAt
            ? `Last saved ${formatSavedAt(lastSavedAt)}`
            : 'Not saved yet'

  return (
    <section className="page intake-page">
      <div className="page-title-row">
        <img src="/icons/notes.png" alt="" className="page-title-icon" />
        <h1>Intake</h1>
      </div>
      <p className="page-intro">
        Clinician-entered structured intake for the selected client. All data stays on this
        device. Changes autosave after a short pause.
      </p>

      <div className="grid">
        <article className="card">
          <h2>Client</h2>
          <label className="field">
            <span>Selected client</span>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="text-input"
            >
              <option value="">Choose a client…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name}
                </option>
              ))}
            </select>
          </label>
          {selectedClientId ? (
            <p className="intake-meta muted">
              {intakeId ? (
                <>
                  Intake ID: <code>{intakeId}</code>
                  {createdAt != null ? (
                    <>
                      {' '}
                      · Created {formatSavedAt(createdAt)}
                    </>
                  ) : null}
                </>
              ) : (
                'No intake on file yet — edits will create one on first save.'
              )}
            </p>
          ) : null}
          <div className="button-row intake-save-row">
            <span className="intake-autosave-label">{autosaveLabel}</span>
            <button type="button" className="soft-btn" onClick={() => void flushSave()}>
              Save now
            </button>
            {intakeId ? (
              <button type="button" className="soft-btn danger-outline" onClick={handleArchive}>
                Archive intake
              </button>
            ) : null}
          </div>
        </article>
      </div>

      {!selectedClientId ? (
        <p className="muted">Select a client to view or edit intake.</p>
      ) : loading ? (
        <p>Loading intake…</p>
      ) : (
        <div className="intake-form grid">
          <details className="intake-details card" open>
            <summary>1. Presenting concerns</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Presenting concerns</span>
                <textarea
                  className="text-input"
                  rows={5}
                  value={fields.presenting_concerns}
                  onChange={(e) => updateField('presenting_concerns', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Reason for seeking services</span>
                <textarea
                  className="text-input"
                  rows={4}
                  value={fields.reason_for_seeking_services}
                  onChange={(e) => updateField('reason_for_seeking_services', e.target.value)}
                />
              </label>
              <div className="field-row two-col">
                <label className="field">
                  <span>Onset / duration</span>
                  <textarea
                    className="text-input"
                    rows={3}
                    value={fields.onset_duration}
                    onChange={(e) => updateField('onset_duration', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Frequency / intensity</span>
                  <textarea
                    className="text-input"
                    rows={3}
                    value={fields.frequency_intensity}
                    onChange={(e) => updateField('frequency_intensity', e.target.value)}
                  />
                </label>
              </div>
            </div>
          </details>

          <details className="intake-details card">
            <summary>2. Client goals</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Client-stated goals</span>
                <textarea
                  className="text-input"
                  rows={5}
                  value={fields.client_stated_goals}
                  onChange={(e) => updateField('client_stated_goals', e.target.value)}
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>3. Symptom checklist</summary>
            <div className="intake-details-body">
              <p className="intake-disclaimer">
                Symptom checklist is for clinical organization and does not determine diagnosis.
              </p>
              <label className="field">
                <span>General symptom notes (clinician)</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.symptom_notes}
                  onChange={(e) => updateField('symptom_notes', e.target.value)}
                />
              </label>
              {INTAKE_SYMPTOM_GROUPS.map((group) => (
                <div key={group.id} className="symptom-group">
                  <h3 className="symptom-group-title">{group.label}</h3>
                  <div className="symptom-checkboxes">
                    {group.symptoms.map((item) => (
                      <label key={item.id} className="check-line">
                        <input
                          type="checkbox"
                          checked={Boolean(symptoms.checked[item.id])}
                          onChange={() => toggleSymptom(item.id)}
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                  <label className="field">
                    <span>Notes for {group.label}</span>
                    <textarea
                      className="text-input"
                      rows={2}
                      value={symptoms.groupNotes[group.id] ?? ''}
                      onChange={(e) => setGroupNote(group.id, e.target.value)}
                    />
                  </label>
                </div>
              ))}
              <label className="field">
                <span>Other symptoms</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={symptoms.otherSymptoms}
                  onChange={(e) => setOtherSymptoms(e.target.value)}
                  placeholder="Additional symptoms not listed above"
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>4. Functional impact</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Overall functional impact</span>
                <textarea
                  className="text-input"
                  rows={4}
                  value={fields.functional_impact}
                  onChange={(e) => updateField('functional_impact', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Work / school</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.work_school_impact}
                  onChange={(e) => updateField('work_school_impact', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Relationships</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.relationship_impact}
                  onChange={(e) => updateField('relationship_impact', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Activities of daily living</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.daily_living_impact}
                  onChange={(e) => updateField('daily_living_impact', e.target.value)}
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>5. Strengths / coping / protective factors</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Strengths & protective factors</span>
                <textarea
                  className="text-input"
                  rows={4}
                  value={fields.strengths_protective_factors}
                  onChange={(e) => updateField('strengths_protective_factors', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Coping skills</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.coping_skills}
                  onChange={(e) => updateField('coping_skills', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Barriers</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.barriers}
                  onChange={(e) => updateField('barriers', e.target.value)}
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>6. Risk / safety</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Risk concerns</span>
                <textarea
                  className="text-input"
                  rows={5}
                  value={fields.risk_concerns}
                  onChange={(e) => updateField('risk_concerns', e.target.value)}
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>7. Treatment history</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Prior treatment</span>
                <textarea
                  className="text-input"
                  rows={4}
                  value={fields.prior_treatment}
                  onChange={(e) => updateField('prior_treatment', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Diagnosis or clinical focus (as documented)</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.diagnosis_or_clinical_focus}
                  onChange={(e) => updateField('diagnosis_or_clinical_focus', e.target.value)}
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>8. Medical / medication / substance use</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Current medications</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.current_medications}
                  onChange={(e) => updateField('current_medications', e.target.value)}
                />
              </label>
              <div className="field-row two-col">
                <label className="field">
                  <span>Sleep</span>
                  <textarea
                    className="text-input"
                    rows={3}
                    value={fields.sleep}
                    onChange={(e) => updateField('sleep', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Appetite</span>
                  <textarea
                    className="text-input"
                    rows={3}
                    value={fields.appetite}
                    onChange={(e) => updateField('appetite', e.target.value)}
                  />
                </label>
              </div>
              <label className="field">
                <span>Substance use</span>
                <textarea
                  className="text-input"
                  rows={3}
                  value={fields.substance_use}
                  onChange={(e) => updateField('substance_use', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Medical concerns</span>
                <textarea
                  className="text-input"
                  rows={4}
                  value={fields.medical_concerns}
                  onChange={(e) => updateField('medical_concerns', e.target.value)}
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>9. Trauma / stressors</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Trauma history summary</span>
                <textarea
                  className="text-input"
                  rows={5}
                  value={fields.trauma_history_summary}
                  onChange={(e) => updateField('trauma_history_summary', e.target.value)}
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>10. Cultural / identity considerations</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Cultural & identity considerations</span>
                <textarea
                  className="text-input"
                  rows={5}
                  value={fields.cultural_identity_considerations}
                  onChange={(e) =>
                    updateField('cultural_identity_considerations', e.target.value)
                  }
                />
              </label>
            </div>
          </details>

          <details className="intake-details card">
            <summary>11. Clinician summary</summary>
            <div className="intake-details-body">
              <label className="field">
                <span>Clinician summary</span>
                <textarea
                  className="text-input"
                  rows={6}
                  value={fields.clinician_summary}
                  onChange={(e) => updateField('clinician_summary', e.target.value)}
                />
              </label>
            </div>
          </details>
        </div>
      )}

      {selectedClientId && deletedRows.length > 0 ? (
        <article className="card intake-archived">
          <h2>Archived intakes</h2>
          <p className="muted small">
            Restoring replaces no active intake; if a current intake exists, archive it first.
          </p>
          <ul className="simple-list compact">
            {deletedRows.map((r) => (
              <li key={r.id} className="list-row">
                <span>
                  <code>{r.id.slice(0, 8)}</code>… · Updated {formatSavedAt(r.updated_at)}
                </span>
                <button type="button" className="soft-btn" onClick={() => void handleRestore(r.id)}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </article>
      ) : null}
    </section>
  )
}
