import { startTransition, useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { logIntakeTreatmentDraftAudit } from './intakeDraftAudit'
import type {
  DraftGoalSuggestion,
  DraftInterventionSuggestion,
  DraftObjectiveSuggestion,
  TreatmentPlanDraftBundle,
} from './intakeToTreatmentDraft'

type PlanGoalOption = { id: string; title: string }

type GoalRow = DraftGoalSuggestion & { title: string }
type ObjectiveRow = DraftObjectiveSuggestion & { title: string }
type InterventionRow = DraftInterventionSuggestion & { title: string }

type Props = {
  open: boolean
  onClose: () => void
  clientId: string
  intakeFormId: string | null
  treatmentPlanId: string
  bundle: TreatmentPlanDraftBundle | null
  planGoals: PlanGoalOption[]
  onPlanChanged: () => Promise<void>
  setStatus: (s: string) => void
  onAuditRefresh: () => void
}

export function IntakeDraftReviewModal({
  open,
  onClose,
  clientId,
  intakeFormId,
  treatmentPlanId,
  bundle,
  planGoals,
  onPlanChanged,
  setStatus,
  onAuditRefresh,
}: Props) {
  const [goals, setGoals] = useState<GoalRow[]>([])
  const [objectives, setObjectives] = useState<ObjectiveRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [draftGoalSidToRealId, setDraftGoalSidToRealId] = useState<Record<string, string>>({})
  const [objGoalPick, setObjGoalPick] = useState<Record<string, string>>({})
  const [invGoalPick, setInvGoalPick] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const defaultGoalId = useCallback(() => planGoals[0]?.id ?? '', [planGoals])

  useEffect(() => {
    if (!open || !bundle) return
    startTransition(() => {
      setGoals(bundle.goals.map((g) => ({ ...g })))
      setObjectives(bundle.objectives.map((o) => ({ ...o })))
      setInterventions(bundle.interventions.map((i) => ({ ...i })))
      setDraftGoalSidToRealId({})
      const oPick: Record<string, string> = {}
      for (const o of bundle.objectives) {
        oPick[o.sid] = planGoals[0]?.id ?? ''
      }
      setObjGoalPick(oPick)
      const iPick: Record<string, string> = {}
      for (const i of bundle.interventions) {
        iPick[i.sid] = planGoals[0]?.id ?? ''
      }
      setInvGoalPick(iPick)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- goal pick defaults refresh in the following effect when plan goals load
  }, [open, bundle])

  useEffect(() => {
    if (!open) return
    startTransition(() => {
      setObjGoalPick((prev) => {
        const next = { ...prev }
        let changed = false
        for (const o of objectives) {
          const mapped = draftGoalSidToRealId[o.parentDraftGoalSid]
          if (mapped && (!next[o.sid] || next[o.sid] === '')) {
            next[o.sid] = mapped
            changed = true
          }
          if (!next[o.sid] && planGoals[0]?.id) {
            next[o.sid] = planGoals[0].id
            changed = true
          }
        }
        return changed ? next : prev
      })
      setInvGoalPick((prev) => {
        const next = { ...prev }
        let changed = false
        for (const i of interventions) {
          const mapped = draftGoalSidToRealId[i.parentDraftGoalSid]
          if (mapped && (!next[i.sid] || next[i.sid] === '')) {
            next[i.sid] = mapped
            changed = true
          }
          if (!next[i.sid] && planGoals[0]?.id) {
            next[i.sid] = planGoals[0].id
            changed = true
          }
        }
        return changed ? next : prev
      })
    })
  }, [draftGoalSidToRealId, interventions, objectives, open, planGoals])

  const dismissGoal = async (row: GoalRow) => {
    setGoals((g) => g.filter((x) => x.sid !== row.sid))
    try {
      await logIntakeTreatmentDraftAudit(
        clientId,
        intakeFormId,
        treatmentPlanId,
        'dismissed',
        'goal',
        row.title.slice(0, 200),
        onAuditRefresh,
      )
    } catch (e) {
      setStatus(`Audit log failed: ${String(e)}`)
    }
  }

  const acceptGoal = async (row: GoalRow) => {
    const title = row.title.trim()
    if (!title) {
      setStatus('Goal text is empty.')
      return
    }
    setBusy(true)
    try {
      const created = await invoke<{ id: string }>('create_treatment_plan_goal', {
        payload: { treatment_plan_id: treatmentPlanId, title },
      })
      setDraftGoalSidToRealId((m) => ({ ...m, [row.sid]: created.id }))
      setGoals((g) => g.filter((x) => x.sid !== row.sid))
      await onPlanChanged()
      await logIntakeTreatmentDraftAudit(
        clientId,
        intakeFormId,
        treatmentPlanId,
        'accepted',
        'goal',
        title.slice(0, 200),
        onAuditRefresh,
      )
      setStatus('Added goal from intake draft.')
    } catch (e) {
      setStatus(`Add goal failed: ${String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const dismissObjective = async (row: ObjectiveRow) => {
    setObjectives((list) => list.filter((x) => x.sid !== row.sid))
    try {
      await logIntakeTreatmentDraftAudit(
        clientId,
        intakeFormId,
        treatmentPlanId,
        'dismissed',
        'objective',
        row.title.slice(0, 200),
        onAuditRefresh,
      )
    } catch (e) {
      setStatus(`Audit log failed: ${String(e)}`)
    }
  }

  const acceptObjective = async (row: ObjectiveRow) => {
    const title = row.title.trim()
    if (!title) {
      setStatus('Objective text is empty.')
      return
    }
    let goalId = objGoalPick[row.sid]?.trim() || ''
    if (!goalId) goalId = draftGoalSidToRealId[row.parentDraftGoalSid] ?? ''
    if (!goalId) goalId = defaultGoalId()
    if (!goalId) {
      setStatus('Add or select a plan goal before attaching this objective.')
      return
    }
    setBusy(true)
    try {
      await invoke('create_treatment_plan_objective', {
        payload: { goal_id: goalId, title },
      })
      setObjectives((list) => list.filter((x) => x.sid !== row.sid))
      await onPlanChanged()
      await logIntakeTreatmentDraftAudit(
        clientId,
        intakeFormId,
        treatmentPlanId,
        'accepted',
        'objective',
        title.slice(0, 200),
        onAuditRefresh,
      )
      setStatus('Added objective from intake draft.')
    } catch (e) {
      setStatus(`Add objective failed: ${String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const dismissIntervention = async (row: InterventionRow) => {
    setInterventions((list) => list.filter((x) => x.sid !== row.sid))
    try {
      await logIntakeTreatmentDraftAudit(
        clientId,
        intakeFormId,
        treatmentPlanId,
        'dismissed',
        'intervention',
        row.title.slice(0, 200),
        onAuditRefresh,
      )
    } catch (e) {
      setStatus(`Audit log failed: ${String(e)}`)
    }
  }

  const acceptIntervention = async (row: InterventionRow) => {
    const title = row.title.trim()
    if (!title) {
      setStatus('Intervention text is empty.')
      return
    }
    let goalId = invGoalPick[row.sid]?.trim() || ''
    if (!goalId) goalId = draftGoalSidToRealId[row.parentDraftGoalSid] ?? ''
    if (!goalId) goalId = defaultGoalId()
    if (!goalId) {
      setStatus('Add or select a plan goal before attaching this intervention.')
      return
    }
    setBusy(true)
    try {
      await invoke('create_treatment_plan_intervention', {
        payload: {
          goal_id: goalId,
          objective_id: null,
          title,
        },
      })
      setInterventions((list) => list.filter((x) => x.sid !== row.sid))
      await onPlanChanged()
      await logIntakeTreatmentDraftAudit(
        clientId,
        intakeFormId,
        treatmentPlanId,
        'accepted',
        'intervention',
        title.slice(0, 200),
        onAuditRefresh,
      )
      setStatus('Added intervention from intake draft.')
    } catch (e) {
      setStatus(`Add intervention failed: ${String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  if (!open || !bundle) return null

  const remaining = goals.length + objectives.length + interventions.length

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-card intake-draft-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="intake-draft-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="intake-draft-title">Review intake-based draft</h2>
        <p className="intake-draft-disclaimer">
          Draft suggestions for clinician review. They are built only from the selected
          client&apos;s intake fields and checklist; they do not diagnose and do not add
          concerns beyond what intake documents. Edit text before adding; nothing is saved
          until you choose Add.
        </p>
        {remaining === 0 ? (
          <p className="field-help">All suggestions were added or dismissed. You can close this window.</p>
        ) : (
          <p className="field-help muted small">
            {remaining} suggestion{remaining === 1 ? '' : 's'} remaining.
          </p>
        )}

        <section className="intake-draft-section">
          <h3>Goals</h3>
          {goals.length === 0 ? (
            <p className="field-help">No goal suggestions left in this batch.</p>
          ) : (
            <ul className="intake-draft-list">
              {goals.map((row) => (
                <li key={row.sid} className="intake-draft-row">
                  <label className="field">
                    <span>Suggested goal</span>
                    <textarea
                      className="text-input"
                      rows={3}
                      value={row.title}
                      disabled={busy}
                      onChange={(e) =>
                        setGoals((list) =>
                          list.map((g) =>
                            g.sid === row.sid ? { ...g, title: e.target.value } : g,
                          ),
                        )
                      }
                    />
                  </label>
                  <div className="button-row">
                    <button
                      type="button"
                      className="soft-btn"
                      disabled={busy}
                      onClick={() => void acceptGoal(row)}
                    >
                      Add to plan
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      disabled={busy}
                      onClick={() => void dismissGoal(row)}
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="intake-draft-section">
          <h3>Objectives</h3>
          {objectives.length === 0 ? (
            <p className="field-help">No objective suggestions left in this batch.</p>
          ) : (
            <ul className="intake-draft-list">
              {objectives.map((row) => (
                <li key={row.sid} className="intake-draft-row">
                  <label className="field">
                    <span>Attach to plan goal</span>
                    <select
                      className="text-input"
                      disabled={busy || planGoals.length === 0}
                      value={objGoalPick[row.sid] ?? ''}
                      onChange={(e) =>
                        setObjGoalPick((p) => ({ ...p, [row.sid]: e.target.value }))
                      }
                    >
                      {planGoals.length === 0 ? (
                        <option value="">Add a goal to the plan first…</option>
                      ) : (
                        planGoals.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.title.slice(0, 80) || '(untitled)'}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <label className="field">
                    <span>Suggested objective</span>
                    <textarea
                      className="text-input"
                      rows={3}
                      value={row.title}
                      disabled={busy}
                      onChange={(e) =>
                        setObjectives((list) =>
                          list.map((o) =>
                            o.sid === row.sid ? { ...o, title: e.target.value } : o,
                          ),
                        )
                      }
                    />
                  </label>
                  <div className="button-row">
                    <button
                      type="button"
                      className="soft-btn"
                      disabled={busy}
                      onClick={() => void acceptObjective(row)}
                    >
                      Add to plan
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      disabled={busy}
                      onClick={() => void dismissObjective(row)}
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="intake-draft-section">
          <h3>Interventions</h3>
          <p className="field-help small">
            Suggested as goal-level interventions (not tied to a specific objective). You can
            reorganize after adding.
          </p>
          {interventions.length === 0 ? (
            <p className="field-help">No intervention suggestions left in this batch.</p>
          ) : (
            <ul className="intake-draft-list">
              {interventions.map((row) => (
                <li key={row.sid} className="intake-draft-row">
                  <label className="field">
                    <span>Attach to plan goal</span>
                    <select
                      className="text-input"
                      disabled={busy || planGoals.length === 0}
                      value={invGoalPick[row.sid] ?? ''}
                      onChange={(e) =>
                        setInvGoalPick((p) => ({ ...p, [row.sid]: e.target.value }))
                      }
                    >
                      {planGoals.length === 0 ? (
                        <option value="">Add a goal to the plan first…</option>
                      ) : (
                        planGoals.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.title.slice(0, 80) || '(untitled)'}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <label className="field">
                    <span>Suggested intervention</span>
                    <textarea
                      className="text-input"
                      rows={3}
                      value={row.title}
                      disabled={busy}
                      onChange={(e) =>
                        setInterventions((list) =>
                          list.map((i) =>
                            i.sid === row.sid ? { ...i, title: e.target.value } : i,
                          ),
                        )
                      }
                    />
                  </label>
                  <div className="button-row">
                    <button
                      type="button"
                      className="soft-btn"
                      disabled={busy}
                      onClick={() => void acceptIntervention(row)}
                    >
                      Add to plan
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      disabled={busy}
                      onClick={() => void dismissIntervention(row)}
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="button-row">
          <button type="button" className="soft-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
