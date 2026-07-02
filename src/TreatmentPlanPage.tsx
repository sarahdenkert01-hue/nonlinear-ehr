import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { invoke } from '@tauri-apps/api/core'
import { logIntakeTreatmentDraftAudit } from './intakeDraftAudit'
import { IntakeDraftReviewModal } from './IntakeDraftReviewModal'
import type { IntakeFormDto } from './IntakePage'
import {
  generateTreatmentPlanDraftFromIntake,
  hasDraftableIntakeContent,
  type TreatmentPlanDraftBundle,
} from './intakeToTreatmentDraft'
import { StarterBankModal, type StarterBankInsertContext } from './StarterBankModal'

export type TPClient = {
  id: string
  full_name: string
}

type TreatmentPlanSummary = {
  id: string
  client_id: string
  title: string
  description: string
  status: string
  target_date: number | null
  next_review_date: number | null
  last_reviewed_at: number | null
  created_at: number
  updated_at: number
}

type TreatmentPlanInterventionDto = {
  id: string
  goal_id: string
  objective_id: string | null
  title: string
  status: string
  target_date: number | null
  sort_order: number
}

type TreatmentPlanObjectiveDto = {
  id: string
  goal_id: string
  title: string
  status: string
  target_date: number | null
  sort_order: number
  progress_status: string
  progress_notes: string
  last_reviewed_at: number | null
  interventions: TreatmentPlanInterventionDto[]
}

type TreatmentPlanGoalDto = {
  id: string
  treatment_plan_id: string
  title: string
  status: string
  target_date: number | null
  sort_order: number
  progress_status: string
  progress_notes: string
  last_reviewed_at: number | null
  objectives: TreatmentPlanObjectiveDto[]
  interventions: TreatmentPlanInterventionDto[]
}

type TreatmentPlanFull = {
  plan: TreatmentPlanSummary
  goals: TreatmentPlanGoalDto[]
}

type StarterBankModalState = {
  mode: 'goal' | 'objective' | 'intervention'
  goalId?: string
  objectiveId?: string | null
  contextHint?: string
} | null

const ENTITY_STATUSES = ['active', 'completed', 'discontinued'] as const
const PLAN_STATUSES = ['active', 'draft', 'completed', 'discontinued'] as const
const PROGRESS_STATUSES = [
  'not_started',
  'in_progress',
  'improving',
  'maintained',
  'completed',
  'discontinued',
] as const

function unixToDateInput(ts: number | null): string {
  if (ts == null || ts <= 0) return ''
  const d = new Date(ts * 1000)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function dateInputToUnix(ymd: string): number | null {
  const t = ymd.trim()
  if (!t) return null
  const ms = new Date(`${t}T12:00:00`).getTime()
  if (Number.isNaN(ms)) return null
  return Math.floor(ms / 1000)
}

function unixToYmdLocal(ts: number): string {
  const d = new Date(ts * 1000)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function todayYmdLocal(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Subtle UI hint: next review date relative to today (local calendar). */
function nextReviewHint(next: number | null): 'none' | 'due' | 'overdue' {
  if (next == null || next <= 0) return 'none'
  const n = unixToYmdLocal(next)
  const t = todayYmdLocal()
  if (n < t) return 'overdue'
  if (n === t) return 'due'
  return 'none'
}

type Props = {
  clients: TPClient[]
  selectedClientId: string
  setSelectedClientId: (id: string) => void
  setStatus: (s: string) => void
  onAuditRefresh: () => void
  jumpToPlanId?: string | null
  onJumpToPlanIdConsumed?: () => void
}

export function TreatmentPlanPage({
  clients,
  selectedClientId,
  setSelectedClientId,
  setStatus,
  onAuditRefresh,
  jumpToPlanId = null,
  onJumpToPlanIdConsumed,
}: Props) {
  const [plans, setPlans] = useState<TreatmentPlanSummary[]>([])
  const [deletedPlans, setDeletedPlans] = useState<TreatmentPlanSummary[]>([])
  const [selectedPlanId, setSelectedPlanId] = useState<string>('')
  const [full, setFull] = useState<TreatmentPlanFull | null>(null)
  const [loading, setLoading] = useState(false)
  const [exportText, setExportText] = useState<string | null>(null)
  const [starterBank, setStarterBank] = useState<StarterBankModalState>(null)
  const [intakeDraftOpen, setIntakeDraftOpen] = useState(false)
  const [intakeDraftBundle, setIntakeDraftBundle] = useState<TreatmentPlanDraftBundle | null>(null)
  const [intakeDraftIntakeId, setIntakeDraftIntakeId] = useState<string | null>(null)
  const [intakeDraftPending, setIntakeDraftPending] = useState<{
    bundle: TreatmentPlanDraftBundle
    intakeId: string
  } | null>(null)
  const [reviewMode, setReviewMode] = useState(false)
  const [collapsedGoalIds, setCollapsedGoalIds] = useState<string[]>([])
  const [collapsedObjectiveIds, setCollapsedObjectiveIds] = useState<string[]>([])
  const [isPlanEditing, setIsPlanEditing] = useState(false)
  const [editingGoalIds, setEditingGoalIds] = useState<string[]>([])
  const [editingObjectiveIds, setEditingObjectiveIds] = useState<string[]>([])
  const [editingInterventionIds, setEditingInterventionIds] = useState<string[]>([])
  const planSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const initializedDisclosurePlanIdRef = useRef<string | null>(null)

  const loadPlans = useCallback(async () => {
    if (!selectedClientId) {
      setPlans([])
      setDeletedPlans([])
      setSelectedPlanId('')
      setFull(null)
      return
    }
    setLoading(true)
    try {
      const [active, deleted] = await Promise.all([
        invoke<TreatmentPlanSummary[]>('list_treatment_plans', {
          clientId: selectedClientId,
        }),
        invoke<TreatmentPlanSummary[]>('list_deleted_treatment_plans', {
          clientId: selectedClientId,
        }),
      ])
      setPlans(active)
      setDeletedPlans(deleted)
      setSelectedPlanId((prev) => {
        if (active.length === 0) {
          return ''
        }
        if (prev && active.some((p) => p.id === prev)) {
          return prev
        }
        return active[0].id
      })
      if (active.length === 0) {
        setFull(null)
      }
    } catch (e) {
      setStatus(`Failed to load treatment plans: ${String(e)}`)
    } finally {
      setLoading(false)
    }
  }, [selectedClientId, setStatus])

  useEffect(() => {
    if (!jumpToPlanId) return
    const all = [...plans, ...deletedPlans]
    if (all.length === 0) return
    const found = all.some((p) => p.id === jumpToPlanId)
    if (!found) {
      onJumpToPlanIdConsumed?.()
      return
    }
    startTransition(() => {
      setSelectedPlanId(jumpToPlanId)
    })
    onJumpToPlanIdConsumed?.()
  }, [jumpToPlanId, plans, deletedPlans, onJumpToPlanIdConsumed])

  const loadFull = useCallback(async () => {
    if (!selectedPlanId) {
      setFull(null)
      return
    }
    setLoading(true)
    try {
      const data = await invoke<TreatmentPlanFull>('get_treatment_plan_full', {
        planId: selectedPlanId,
      })
      setFull(data)
    } catch (e) {
      console.error('loadFull failed', e)
      setStatus(`Failed to load plan: ${String(e)}`)
      setFull(null)
    } finally {
      setLoading(false)
    }
  }, [selectedPlanId, setStatus])

  useEffect(() => {
    startTransition(() => {
      void loadPlans()
    })
  }, [loadPlans])

  useEffect(() => {
    startTransition(() => {
      void loadFull()
    })
  }, [loadFull])

  useEffect(() => {
    return () => {
      if (planSaveTimer.current) {
        clearTimeout(planSaveTimer.current)
      }
    }
  }, [])

  useEffect(() => {
    if (planSaveTimer.current) {
      clearTimeout(planSaveTimer.current)
      planSaveTimer.current = null
    }
  }, [selectedPlanId])

  useEffect(() => {
    startTransition(() => {
      setIntakeDraftPending(null)
      setReviewMode(false)
      setCollapsedGoalIds([])
      setCollapsedObjectiveIds([])
      setIsPlanEditing(false)
      setEditingGoalIds([])
      setEditingObjectiveIds([])
      setEditingInterventionIds([])
    })
  }, [selectedPlanId, selectedClientId])

  useEffect(() => {
    startTransition(() => {
      setStarterBank(null)
    })
  }, [selectedPlanId])

  useEffect(() => {
    if (!full) return
    if (initializedDisclosurePlanIdRef.current === full.plan.id) return
    initializedDisclosurePlanIdRef.current = full.plan.id
    startTransition(() => {
      setCollapsedGoalIds(full.goals.map((g) => g.id))
      setCollapsedObjectiveIds(full.goals.flatMap((g) => g.objectives.map((o) => o.id)))
      setIsPlanEditing(false)
      setEditingGoalIds([])
      setEditingObjectiveIds([])
      setEditingInterventionIds([])
    })
  }, [full])

  const flushPlanSave = async (next: TreatmentPlanSummary) => {
    if (!next.id) return
    try {
      await invoke<TreatmentPlanSummary>('update_treatment_plan', {
        payload: {
          id: next.id,
          title: next.title,
          description: next.description,
          status: next.status,
          target_date: next.target_date,
          next_review_date: next.next_review_date ?? null,
        },
      })
      await loadPlans()
      onAuditRefresh()
    } catch (e) {
      console.error('flushPlanSave failed', e)
      setStatus(`Failed to save plan: ${String(e)}`)
    }
  }

  const refreshPlansAndSelected = async () => {
    await loadPlans()
    await loadFull()
    setStatus('Refreshed treatment plans.')
  }

  const schedulePlanSave = (nextPlan: TreatmentPlanSummary) => {
    if (planSaveTimer.current) clearTimeout(planSaveTimer.current)
    planSaveTimer.current = setTimeout(() => {
      void flushPlanSave(nextPlan)
    }, 1200)
  }

  const updatePlanField = <K extends keyof TreatmentPlanSummary>(
    key: K,
    value: TreatmentPlanSummary[K],
  ) => {
    if (!full) return
    const nextPlan = { ...full.plan, [key]: value }
    const nextFull = { ...full, plan: nextPlan }
    setFull(nextFull)
    schedulePlanSave(nextPlan)
  }

  const createPlan = async () => {
    if (!selectedClientId) {
      setStatus('Select a client first.')
      return
    }
    try {
      const created = await invoke<TreatmentPlanSummary>('create_treatment_plan', {
        payload: { client_id: selectedClientId },
      })
      setSelectedPlanId(created.id)
      setStatus('Created treatment plan.')
      await loadPlans()
      onAuditRefresh()
    } catch (e) {
      console.error('createPlan failed', e)
      setStatus(`Failed to create plan: ${String(e)}`)
    }
  }

  const deleteEntirePlan = async () => {
    if (!full) return
    const ok = window.confirm(
      `Delete the entire treatment plan "${full.plan.title}" and all goals, objectives, and interventions? This can be restored from archived plans if needed.`,
    )
    if (!ok) return
    try {
      await invoke('soft_delete_treatment_plan', { planId: full.plan.id })
      setStatus('Treatment plan archived.')
      setSelectedPlanId('')
      setFull(null)
      await loadPlans()
      onAuditRefresh()
    } catch (e) {
      console.error('deleteEntirePlan failed', e)
      setStatus(`Failed to delete plan: ${String(e)}`)
    }
  }

  const restorePlan = async (planId: string) => {
    try {
      await invoke('restore_treatment_plan', { planId })
      setStatus('Restored treatment plan.')
      setSelectedPlanId(planId)
      await loadPlans()
      onAuditRefresh()
    } catch (e) {
      console.error('restorePlan failed', e)
      setStatus(`Failed to restore plan: ${String(e)}`)
    }
  }

  const addGoal = async () => {
    if (!full) return
    try {
      await invoke('create_treatment_plan_goal', {
        payload: { treatment_plan_id: full.plan.id, title: 'New goal' },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to add goal: ${String(e)}`)
    }
  }

  const saveGoalPatch = async (goalId: string, patch: Partial<TreatmentPlanGoalDto>) => {
    const g = full?.goals.find((x) => x.id === goalId)
    if (!g) return
    try {
      await invoke('update_treatment_plan_goal', {
        payload: {
          id: goalId,
          title: patch.title ?? g.title,
          status: patch.status ?? g.status,
          target_date:
            patch.target_date !== undefined ? patch.target_date : g.target_date,
        },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to save goal: ${String(e)}`)
    }
  }

  const deleteGoal = async (goalId: string, title: string) => {
    if (!window.confirm(`Delete goal "${title}" and everything under it?`)) return
    try {
      await invoke('soft_delete_treatment_plan_goal', { goalId })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to delete goal: ${String(e)}`)
    }
  }

  const addObjective = async (goalId: string) => {
    try {
      await invoke('create_treatment_plan_objective', {
        payload: { goal_id: goalId, title: 'New objective' },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to add objective: ${String(e)}`)
    }
  }

  const saveObjectivePatch = async (
    objectiveId: string,
    patch: Partial<TreatmentPlanObjectiveDto>,
  ) => {
    const obj = full?.goals.flatMap((g) => g.objectives).find((o) => o.id === objectiveId)
    if (!obj) return
    try {
      await invoke('update_treatment_plan_objective', {
        payload: {
          id: objectiveId,
          title: patch.title ?? obj.title,
          status: patch.status ?? obj.status,
          target_date:
            patch.target_date !== undefined ? patch.target_date : obj.target_date,
        },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to save objective: ${String(e)}`)
    }
  }

  const deleteObjective = async (objectiveId: string, title: string) => {
    if (!window.confirm(`Delete objective "${title}" and its interventions?`)) return
    try {
      await invoke('soft_delete_treatment_plan_objective', { objectiveId })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to delete objective: ${String(e)}`)
    }
  }

  const addInterventionUnderObjective = async (goalId: string, objectiveId: string) => {
    try {
      await invoke('create_treatment_plan_intervention', {
        payload: {
          goal_id: goalId,
          objective_id: objectiveId,
          title: 'New intervention',
        },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to add intervention: ${String(e)}`)
    }
  }

  const addInterventionUnderGoal = async (goalId: string) => {
    try {
      await invoke('create_treatment_plan_intervention', {
        payload: {
          goal_id: goalId,
          objective_id: null,
          title: 'New intervention',
        },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to add intervention: ${String(e)}`)
    }
  }

  const saveInterventionPatch = async (
    interventionId: string,
    patch: Partial<TreatmentPlanInterventionDto>,
  ) => {
    const inv = full?.goals
      .flatMap((g) => [
        ...g.interventions,
        ...g.objectives.flatMap((o) => o.interventions),
      ])
      .find((i) => i.id === interventionId)
    if (!inv) return
    try {
      await invoke('update_treatment_plan_intervention', {
        payload: {
          id: interventionId,
          title: patch.title ?? inv.title,
          status: patch.status ?? inv.status,
          target_date:
            patch.target_date !== undefined ? patch.target_date : inv.target_date,
        },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to save intervention: ${String(e)}`)
    }
  }

  const deleteIntervention = async (interventionId: string, title: string) => {
    if (!window.confirm(`Delete intervention "${title}"?`)) return
    try {
      await invoke('soft_delete_treatment_plan_intervention', { interventionId })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to delete intervention: ${String(e)}`)
    }
  }

  const reorderGoal = async (goalId: string, direction: 'up' | 'down') => {
    try {
      await invoke('reorder_treatment_plan_goal', { goalId, direction })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to reorder: ${String(e)}`)
    }
  }

  const reorderObjective = async (objectiveId: string, direction: 'up' | 'down') => {
    try {
      await invoke('reorder_treatment_plan_objective', { objectiveId, direction })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to reorder: ${String(e)}`)
    }
  }

  const reorderIntervention = async (interventionId: string, direction: 'up' | 'down') => {
    try {
      await invoke('reorder_treatment_plan_intervention', { interventionId, direction })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to reorder: ${String(e)}`)
    }
  }

  const runExport = async () => {
    if (!selectedPlanId) return
    try {
      const text = await invoke<string>('export_treatment_plan_text', {
        planId: selectedPlanId,
      })
      setExportText(text)
      onAuditRefresh()
    } catch (e) {
      setStatus(`Export failed: ${String(e)}`)
    }
  }

  const copyExport = async () => {
    if (!exportText) return
    try {
      await navigator.clipboard.writeText(exportText)
      setStatus('Copied treatment plan export to clipboard.')
    } catch {
      setStatus('Clipboard copy failed; select text manually.')
    }
  }

  const printExport = () => {
    if (!exportText) return
    const w = window.open('', '_blank')
    if (!w) {
      setStatus('Pop-up blocked; use Copy instead.')
      return
    }
    w.document.write(
      `<pre style="font-family:system-ui,sans-serif;white-space:pre-wrap;padding:16px">${exportText.replace(/</g, '&lt;')}</pre>`,
    )
    w.document.close()
    w.focus()
    w.print()
  }

  const confirmOpenIntakeDraftReview = async () => {
    if (!intakeDraftPending || !full || !selectedClientId) return
    const { bundle, intakeId } = intakeDraftPending
    setIntakeDraftPending(null)
    setIntakeDraftIntakeId(intakeId)
    setIntakeDraftBundle(bundle)
    setIntakeDraftOpen(true)
    try {
      await logIntakeTreatmentDraftAudit(
        selectedClientId,
        intakeId,
        full.plan.id,
        'generated',
        'summary',
        `goals=${bundle.goals.length} objectives=${bundle.objectives.length} interventions=${bundle.interventions.length}`,
        onAuditRefresh,
      )
    } catch (e) {
      setStatus(`Audit log failed: ${String(e)}`)
    }
  }

  const saveGoalProgress = async (
    goalId: string,
    opts: {
      progress_status?: string
      progress_notes?: string
      mark_reviewed_today?: boolean
    },
  ) => {
    const g = full?.goals.find((x) => x.id === goalId)
    if (!g || !full) return
    try {
      await invoke('update_treatment_plan_goal_progress', {
        payload: {
          id: goalId,
          progress_status: opts.progress_status ?? g.progress_status,
          progress_notes: opts.progress_notes ?? g.progress_notes,
          mark_reviewed_today: Boolean(opts.mark_reviewed_today),
          last_reviewed_at: g.last_reviewed_at,
        },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to save goal progress: ${String(e)}`)
    }
  }

  const saveObjectiveProgress = async (
    objectiveId: string,
    opts: {
      progress_status?: string
      progress_notes?: string
      mark_reviewed_today?: boolean
    },
  ) => {
    const obj = full?.goals.flatMap((gg) => gg.objectives).find((o) => o.id === objectiveId)
    if (!obj || !full) return
    try {
      await invoke('update_treatment_plan_objective_progress', {
        payload: {
          id: objectiveId,
          progress_status: opts.progress_status ?? obj.progress_status,
          progress_notes: opts.progress_notes ?? obj.progress_notes,
          mark_reviewed_today: Boolean(opts.mark_reviewed_today),
          last_reviewed_at: obj.last_reviewed_at,
        },
      })
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Failed to save objective progress: ${String(e)}`)
    }
  }

  const recordPlanReviewSession = async () => {
    if (!full) return
    try {
      await invoke('record_treatment_plan_review', {
        payload: {
          plan_id: full.plan.id,
          next_review_date: full.plan.next_review_date,
        },
      })
      setStatus('Recorded plan review.')
      await loadFull()
      await loadPlans()
      onAuditRefresh()
    } catch (e) {
      setStatus(`Record plan review failed: ${String(e)}`)
    }
  }

  const openGenerateFromIntake = async () => {
    if (!selectedClientId) {
      setStatus('Select a client first.')
      return
    }
    if (!full) {
      if (plans.length === 0) {
        const ok = window.confirm(
          'No active treatment plan exists for this client. Create one now before generating from intake?',
        )
        if (ok) {
          await createPlan()
          setStatus('Plan created. Open it, then click Generate from Intake again.')
        }
        return
      }
      setStatus('Open an active treatment plan first.')
      return
    }
    try {
      const intake = await invoke<IntakeFormDto | null>('get_latest_intake_form', {
        clientId: selectedClientId,
      })
      if (!intake) {
        setStatus('No active intake on file for this client. Complete an intake first.')
        return
      }
      const snapshot = {
        presenting_concerns: intake.presenting_concerns,
        client_stated_goals: intake.client_stated_goals,
        symptoms_checked_json: intake.symptoms_checked_json,
        functional_impact: intake.functional_impact,
        strengths_protective_factors: intake.strengths_protective_factors,
        barriers: intake.barriers,
        diagnosis_or_clinical_focus: intake.diagnosis_or_clinical_focus,
        clinician_summary: intake.clinician_summary,
      }
      if (!hasDraftableIntakeContent(snapshot)) {
        setStatus('Intake has no usable text or checklist items to draft from.')
        return
      }
      const bundle = generateTreatmentPlanDraftFromIntake(snapshot)
      if (
        bundle.goals.length === 0 &&
        bundle.objectives.length === 0 &&
        bundle.interventions.length === 0
      ) {
        setStatus('Could not build draft suggestions from this intake.')
        return
      }
      setIntakeDraftPending({ bundle, intakeId: intake.id })
      setStatus(
        'Draft suggestions are ready. Open review when you want to add them to this plan (audit logs when you open).',
      )
    } catch (e) {
      setStatus(`Generate from intake failed: ${String(e)}`)
    }
  }

  const toggleGoalCollapsed = (goalId: string) => {
    setCollapsedGoalIds((prev) =>
      prev.includes(goalId) ? prev.filter((id) => id !== goalId) : [...prev, goalId],
    )
  }

  const toggleObjectiveCollapsed = (objectiveId: string) => {
    setCollapsedObjectiveIds((prev) =>
      prev.includes(objectiveId)
        ? prev.filter((id) => id !== objectiveId)
        : [...prev, objectiveId],
    )
  }

  const toggleEditingId = (
    id: string,
    setIds: (updater: (prev: string[]) => string[]) => void,
  ) => {
    setIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const markAllReviewedToday = async () => {
    if (!full) return
    try {
      await Promise.all([
        ...full.goals.map((g) =>
          invoke('update_treatment_plan_goal_progress', {
            payload: {
              id: g.id,
              progress_status: g.progress_status,
              progress_notes: g.progress_notes,
              mark_reviewed_today: true,
              last_reviewed_at: g.last_reviewed_at,
            },
          }),
        ),
        ...full.goals.flatMap((g) =>
          g.objectives.map((o) =>
            invoke('update_treatment_plan_objective_progress', {
              payload: {
                id: o.id,
                progress_status: o.progress_status,
                progress_notes: o.progress_notes,
                mark_reviewed_today: true,
                last_reviewed_at: o.last_reviewed_at,
              },
            }),
          ),
        ),
      ])
      await loadFull()
      await loadPlans()
      onAuditRefresh()
      setStatus('Marked visible goals/objectives reviewed today.')
    } catch (e) {
      setStatus(`Failed to mark reviewed today: ${String(e)}`)
    }
  }

  const insertFromStarterBank = async (
    title: string,
    starterBankDetail: string,
    treatmentPlanId: string,
    bankContext: StarterBankInsertContext,
  ) => {
    if (!treatmentPlanId.trim()) {
      const msg = 'Starter bank insert failed: no active plan id.'
      setStatus(msg)
      console.error('insertFromStarterBank: empty treatmentPlanId')
      throw new Error(msg)
    }
    try {
      if (bankContext.mode === 'goal') {
        await invoke('create_treatment_plan_goal', {
          payload: {
            treatment_plan_id: treatmentPlanId,
            title,
            from_starter_bank: true,
            starter_bank_detail: starterBankDetail,
          },
        })
      } else if (bankContext.mode === 'objective' && bankContext.goalId) {
        await invoke('create_treatment_plan_objective', {
          payload: {
            goal_id: bankContext.goalId,
            title,
            from_starter_bank: true,
            starter_bank_detail: starterBankDetail,
          },
        })
      } else if (bankContext.mode === 'intervention' && bankContext.goalId) {
        await invoke('create_treatment_plan_intervention', {
          payload: {
            goal_id: bankContext.goalId,
            objective_id: bankContext.objectiveId ?? null,
            title,
            from_starter_bank: true,
            starter_bank_detail: starterBankDetail,
          },
        })
      } else {
        const msg =
          'Starter bank could not insert: missing goal context. Close this dialog and open the bank from the goal or objective you want to attach to.'
        setStatus(msg)
        console.error('insertFromStarterBank: no matching branch', bankContext)
        throw new Error(msg)
      }
      setStatus('Inserted from starter bank.')
      await loadFull()
      onAuditRefresh()
    } catch (e) {
      console.error('insertFromStarterBank failed', e)
      setStatus(`Starter bank insert failed: ${String(e)}`)
      throw e
    }
  }

  return (
    <section className="page treatment-plan-page">
      <div className="page-title-row">
        <img src="/icons/treatment-plan.png" alt="" className="page-title-icon" />
        <h1>Treatment Plan</h1>
      </div>
      <p className="page-intro">
        Build goals, objectives, and interventions locally. Changes to the plan header
        autosave after a short pause; nested items save when you leave a field.
      </p>

      {intakeDraftPending && full ? (
        <article className="card tp-intake-pending">
          <h2>Intake draft ready</h2>
          <p className="field-help">
            {intakeDraftPending.bundle.goals.length} goal suggestion
            {intakeDraftPending.bundle.goals.length === 1 ? '' : 's'},{' '}
            {intakeDraftPending.bundle.objectives.length} objective
            {intakeDraftPending.bundle.objectives.length === 1 ? '' : 's'},{' '}
            {intakeDraftPending.bundle.interventions.length} intervention
            {intakeDraftPending.bundle.interventions.length === 1 ? '' : 's'}. Nothing is added
            until you open review; the audit log records when you open it.
          </p>
          <div className="button-row">
            <button type="button" className="soft-btn" onClick={() => void confirmOpenIntakeDraftReview()}>
              Open review
            </button>
            <button type="button" className="soft-btn" onClick={() => setIntakeDraftPending(null)}>
              Discard draft
            </button>
          </div>
        </article>
      ) : null}

      {full ? (
        <div className="tp-builder">
          <article className="card tp-workspace-header">
            <div className="tp-workspace-top">
              <div className="tp-workspace-left">
                <label className="field tp-compact-field">
                  <span>Client</span>
                  <select
                    className="text-input"
                    value={selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
                  >
                    <option value="">Choose a Client…</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field tp-compact-field">
                  <span>Plan</span>
                  <select
                    className="text-input"
                    value={selectedPlanId}
                    onChange={(e) => setSelectedPlanId(e.target.value)}
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title || 'Untitled'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="tp-workspace-actions">
                <button type="button" className="soft-btn" onClick={() => void createPlan()}>
                  New plan
                </button>
                <button type="button" className="soft-btn" onClick={() => void refreshPlansAndSelected()}>
                  Refresh
                </button>
                <button type="button" className="soft-btn" onClick={() => void runExport()}>
                  Export
                </button>
                <button
                  type="button"
                  className={`soft-btn${isPlanEditing ? ' active' : ''}`}
                  onClick={() => setIsPlanEditing((v) => !v)}
                >
                  {isPlanEditing ? 'Done' : 'Edit'}
                </button>
                <button
                  type="button"
                  className="soft-btn danger-outline tp-destructive-action"
                  onClick={() => void deleteEntirePlan()}
                >
                  Delete
                </button>
              </div>
            </div>
            <div className="tp-meta-grid tp-workspace-meta">
              <p>
                <strong>Client:</strong> {clients.find((c) => c.id === selectedClientId)?.full_name ?? 'None'}
              </p>
              <p>
                <strong>Plan title:</strong> {full.plan.title || 'Untitled treatment plan'}
              </p>
              <p>
                <strong>Status:</strong> {full.plan.status}
              </p>
              <p>
                <strong>Progress:</strong> {full.goals.length === 0 ? 'No goals yet' : `${full.goals.filter((g) => g.progress_status === 'completed').length}/${full.goals.length} goals completed`}
              </p>
              <p>
                <strong>Next review:</strong>{' '}
                {full.plan.next_review_date ? unixToDateInput(full.plan.next_review_date) : 'Not set'}
              </p>
            </div>
            {loading && !full ? <p className="field-help">Loading…</p> : null}
            {deletedPlans.length > 0 ? (
              <div className="tp-archived">
                <h3 className="tp-subheading">Archived plans</h3>
                <ul className="simple-list compact">
                  {deletedPlans.map((p) => (
                    <li key={p.id} className="list-row">
                      <span>{p.title || 'Untitled'}</span>
                      <button
                        type="button"
                        className="soft-btn"
                        onClick={() => void restorePlan(p.id)}
                      >
                        Restore
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </article>

          {isPlanEditing ? (
            <article className="card tp-plan-card">
            <div className="tp-plan-header">
              <h2>Plan Overview</h2>
              <div className="button-row">
                <button type="button" className="soft-btn" onClick={() => setIsPlanEditing(false)}>
                  Close editor
                </button>
              </div>
            </div>
            <>
                <label className="field">
                  <span>Title</span>
                  <input
                    className="text-input"
                    value={full.plan.title}
                    onChange={(e) => updatePlanField('title', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Description / context</span>
                  <textarea
                    className="text-area small"
                    rows={3}
                    value={full.plan.description}
                    onChange={(e) => updatePlanField('description', e.target.value)}
                  />
                </label>
                <div className="field-row">
                  <label className="field">
                    <span>Status</span>
                    <select
                      className="text-input"
                      value={full.plan.status}
                      onChange={(e) => updatePlanField('status', e.target.value)}
                    >
                      {PLAN_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Target date</span>
                    <input
                      type="date"
                      className="text-input"
                      value={unixToDateInput(full.plan.target_date)}
                      onChange={(e) =>
                        updatePlanField('target_date', dateInputToUnix(e.target.value))
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Next review date</span>
                    <input
                      type="date"
                      className="text-input"
                      value={unixToDateInput(full.plan.next_review_date)}
                      onChange={(e) =>
                        updatePlanField('next_review_date', dateInputToUnix(e.target.value))
                      }
                    />
                  </label>
                </div>
            </>
            {nextReviewHint(full.plan.next_review_date) === 'overdue' ? (
              <p className="tp-review-hint overdue" role="status">
                Next review date has passed — consider scheduling a plan review.
              </p>
            ) : nextReviewHint(full.plan.next_review_date) === 'due' ? (
              <p className="tp-review-hint due" role="status">
                Next review is due today.
              </p>
            ) : null}
            {full.plan.last_reviewed_at ? (
              <p className="muted small">
                Last plan review session:{' '}
                {new Date(full.plan.last_reviewed_at * 1000).toLocaleString()}
              </p>
            ) : null}
            <div className="button-row tp-plan-review-actions">
              <button
                type="button"
                className={`soft-btn${reviewMode ? ' active' : ''}`}
                onClick={() => setReviewMode((v) => !v)}
              >
                {reviewMode ? 'Exit review mode' : 'Review plan mode'}
              </button>
              <button
                type="button"
                className="soft-btn"
                onClick={() => void recordPlanReviewSession()}
              >
                Record plan review today
              </button>
            </div>
          </article>
          ) : null}

          {!reviewMode ? (
          <div className="tp-goals-stack">
            <div className="tp-goals-toolbar">
              <h2 className="tp-section-title">Goals</h2>
              <div className="button-row">
                <button type="button" className="soft-btn tp-primary-btn" onClick={() => void addGoal()}>
                  Add goal
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() =>
                    setStarterBank({
                      mode: 'goal',
                      contextHint: 'Adds a new goal to this plan.',
                    })
                  }
                >
                  From bank
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => void openGenerateFromIntake()}
                >
                  From intake
                </button>
              </div>
            </div>
            {full.goals.length === 0 ? (
              <p className="field-help tp-empty-inline">
                No goals yet. Add a goal or pull one from the starter bank.
              </p>
            ) : null}
            {full.goals.map((g) => {
              const isGoalCollapsed = collapsedGoalIds.includes(g.id)
              const isGoalEditing = editingGoalIds.includes(g.id)
              const goalInterventionCount = g.interventions.length
              const objectiveInterventionCount = g.objectives.reduce(
                (count, objective) => count + objective.interventions.length,
                0,
              )
              return (
              <article key={g.id} className="card tp-goal-card">
                <div className="tp-card-toolbar">
                  <div>
                    <h3 className="tp-goal-title">{g.title || 'Untitled goal'}</h3>
                    <p className="tp-goal-meta-line">
                      {g.status} · {g.progress_status.replace(/_/g, ' ')} · {g.objectives.length} objectives · {goalInterventionCount + objectiveInterventionCount} interventions
                    </p>
                  </div>
                  <div className="button-row inline">
                    <button
                      type="button"
                      className={`soft-btn${isGoalEditing ? ' active' : ''}`}
                      onClick={() => toggleEditingId(g.id, setEditingGoalIds)}
                    >
                      {isGoalEditing ? 'Done' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() => toggleGoalCollapsed(g.id)}
                    >
                      {isGoalCollapsed ? 'Expand' : 'Collapse'}
                    </button>
                    {isGoalEditing ? (
                      <>
                    <button
                      type="button"
                      className="soft-btn iconish"
                      title="Move up"
                      onClick={() => void reorderGoal(g.id, 'up')}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="soft-btn iconish"
                      title="Move down"
                      onClick={() => void reorderGoal(g.id, 'down')}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="soft-btn tp-destructive-action"
                      onClick={() => void deleteGoal(g.id, g.title)}
                    >
                      Delete
                    </button>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="tp-meta-grid">
                  <p>
                    <strong>Status:</strong> {g.status}
                  </p>
                  <p>
                    <strong>Progress:</strong> {g.progress_status.replace(/_/g, ' ')}
                  </p>
                  <p>
                    <strong>Target:</strong> {g.target_date ? unixToDateInput(g.target_date) : 'Not set'}
                  </p>
                  <p>
                    <strong>Last reviewed:</strong>{' '}
                    {g.last_reviewed_at
                      ? new Date(g.last_reviewed_at * 1000).toLocaleDateString()
                      : 'Not reviewed yet'}
                  </p>
                  <p>
                    <strong>Objectives:</strong> {g.objectives.length}
                  </p>
                  <p>
                    <strong>Interventions:</strong> {goalInterventionCount + objectiveInterventionCount}
                  </p>
                </div>
                {!isGoalCollapsed ? (
                  <>
                    {isGoalEditing ? (
                      <>
                        <label className="field">
                          <span>Goal title</span>
                          <textarea
                            className="text-area small"
                            rows={2}
                            defaultValue={g.title}
                            key={`g-title-${g.id}-${g.sort_order}`}
                            onBlur={(e) => {
                              if (e.target.value !== g.title) void saveGoalPatch(g.id, { title: e.target.value })
                            }}
                          />
                        </label>
                        <div className="field-row">
                          <label className="field">
                            <span>Status</span>
                            <select
                              className="text-input"
                              defaultValue={g.status}
                              key={`g-st-${g.id}`}
                              onChange={(e) => void saveGoalPatch(g.id, { status: e.target.value })}
                            >
                              {ENTITY_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="field">
                            <span>Target</span>
                            <input
                              type="date"
                              className="text-input"
                              defaultValue={unixToDateInput(g.target_date)}
                              key={`g-td-${g.id}`}
                              onBlur={(e) =>
                                void saveGoalPatch(g.id, {
                                  target_date: dateInputToUnix(e.target.value),
                                })
                              }
                            />
                          </label>
                        </div>
                      </>
                    ) : (
                      <p className="field-help">Open Edit to update goal text, status, or target date.</p>
                    )}

                <div className="tp-nested">
                  <h3 className="tp-subheading">Interventions</h3>
                  <p className="field-help">Goal-level interventions appear here.</p>
                  <div className="button-row">
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() => void addInterventionUnderGoal(g.id)}
                    >
                      Add intervention
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() =>
                        setStarterBank({
                          mode: 'intervention',
                          goalId: g.id,
                          objectiveId: null,
                          contextHint: `Under goal: ${g.title.slice(0, 80)}${g.title.length > 80 ? '…' : ''}`,
                        })
                      }
                    >
                      Intervention from bank
                    </button>
                  </div>
                  {g.interventions.length === 0 ? (
                    <p className="field-help tp-empty-inline">No interventions yet.</p>
                  ) : null}
                  {g.interventions.map((inv) => (
                    <div key={inv.id} className="card tp-intervention-card">
                      <div className="tp-card-toolbar">
                        <span className="tp-badge subtle">Goal-level intervention</span>
                        <div className="button-row inline">
                          <button
                            type="button"
                            className={`soft-btn${editingInterventionIds.includes(inv.id) ? ' active' : ''}`}
                            onClick={() => toggleEditingId(inv.id, setEditingInterventionIds)}
                          >
                            {editingInterventionIds.includes(inv.id) ? 'Done' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="soft-btn iconish"
                            onClick={() => void reorderIntervention(inv.id, 'up')}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="soft-btn iconish"
                            onClick={() => void reorderIntervention(inv.id, 'down')}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="soft-btn tp-destructive-action"
                            onClick={() => void deleteIntervention(inv.id, inv.title)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      {editingInterventionIds.includes(inv.id) ? (
                        <>
                          <textarea
                            className="text-area small"
                            rows={2}
                            defaultValue={inv.title}
                            key={`inv-${inv.id}`}
                            onBlur={(e) => {
                              if (e.target.value !== inv.title) {
                                void saveInterventionPatch(inv.id, { title: e.target.value })
                              }
                            }}
                          />
                          <div className="field-row tight">
                            <select
                              className="text-input"
                              defaultValue={inv.status}
                              key={`inv-st-${inv.id}`}
                              onChange={(e) =>
                                void saveInterventionPatch(inv.id, { status: e.target.value })
                              }
                            >
                              {ENTITY_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                            <input
                              type="date"
                              className="text-input"
                              defaultValue={unixToDateInput(inv.target_date)}
                              key={`inv-td-${inv.id}`}
                              onBlur={(e) =>
                                void saveInterventionPatch(inv.id, {
                                  target_date: dateInputToUnix(e.target.value),
                                })
                              }
                            />
                          </div>
                        </>
                      ) : (
                        <p className="field-help">
                          {inv.title || 'Untitled intervention'} · {inv.status}
                          {inv.target_date ? ` · ${unixToDateInput(inv.target_date)}` : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="tp-nested">
                  <h3 className="tp-subheading">Objectives</h3>
                  <p className="field-help">Track measurable steps and objective-specific interventions.</p>
                  <div className="button-row">
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() => void addObjective(g.id)}
                    >
                      Add objective
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() =>
                        setStarterBank({
                          mode: 'objective',
                          goalId: g.id,
                          contextHint: `Under goal: ${g.title.slice(0, 80)}${g.title.length > 80 ? '…' : ''}`,
                        })
                      }
                    >
                      Objective from bank
                    </button>
                  </div>
                  {g.objectives.length === 0 ? (
                    <p className="field-help tp-empty-inline">No objectives under this goal yet.</p>
                  ) : null}
                  {g.objectives.map((o) => (
                    <article key={o.id} className="card tp-objective-card">
                      <div className="tp-card-toolbar">
                        <span className="tp-badge">Objective</span>
                        <div className="button-row inline">
                          <button
                            type="button"
                            className={`soft-btn${editingObjectiveIds.includes(o.id) ? ' active' : ''}`}
                            onClick={() => toggleEditingId(o.id, setEditingObjectiveIds)}
                          >
                            {editingObjectiveIds.includes(o.id) ? 'Done' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="soft-btn"
                            onClick={() => toggleObjectiveCollapsed(o.id)}
                          >
                            {collapsedObjectiveIds.includes(o.id) ? 'Expand' : 'Collapse'}
                          </button>
                          <button
                            type="button"
                            className="soft-btn iconish"
                            onClick={() => void reorderObjective(o.id, 'up')}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="soft-btn iconish"
                            onClick={() => void reorderObjective(o.id, 'down')}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="soft-btn tp-destructive-action"
                            onClick={() => void deleteObjective(o.id, o.title)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      <div className="tp-meta-grid">
                        <p>
                          <strong>Status:</strong> {o.status}
                        </p>
                        <p>
                          <strong>Progress:</strong> {o.progress_status.replace(/_/g, ' ')}
                        </p>
                        <p>
                          <strong>Target:</strong>{' '}
                          {o.target_date ? unixToDateInput(o.target_date) : 'Not set'}
                        </p>
                        <p>
                          <strong>Last reviewed:</strong>{' '}
                          {o.last_reviewed_at
                            ? new Date(o.last_reviewed_at * 1000).toLocaleDateString()
                            : 'Not reviewed yet'}
                        </p>
                      </div>
                      {!collapsedObjectiveIds.includes(o.id) ? (
                        <>
                          {editingObjectiveIds.includes(o.id) ? (
                            <>
                              <textarea
                                className="text-area small"
                                rows={2}
                                defaultValue={o.title}
                                key={`o-title-${o.id}`}
                                onBlur={(e) => {
                                  if (e.target.value !== o.title) {
                                    void saveObjectivePatch(o.id, { title: e.target.value })
                                  }
                                }}
                              />
                              <div className="field-row tight">
                                <select
                                  className="text-input"
                                  defaultValue={o.status}
                                  key={`o-st-${o.id}`}
                                  onChange={(e) =>
                                    void saveObjectivePatch(o.id, { status: e.target.value })
                                  }
                                >
                                  {ENTITY_STATUSES.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="date"
                                  className="text-input"
                                  defaultValue={unixToDateInput(o.target_date)}
                                  key={`o-td-${o.id}`}
                                  onBlur={(e) =>
                                    void saveObjectivePatch(o.id, {
                                      target_date: dateInputToUnix(e.target.value),
                                    })
                                  }
                                />
                              </div>
                              <label className="field">
                                <span>Progress status</span>
                                <select
                                  className="text-input"
                                  value={o.progress_status}
                                  onChange={(e) =>
                                    void saveObjectiveProgress(o.id, { progress_status: e.target.value })
                                  }
                                >
                                  {PROGRESS_STATUSES.map((s) => (
                                    <option key={s} value={s}>
                                      {s.replace(/_/g, ' ')}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="field">
                                <span>Progress notes</span>
                                <textarea
                                  className="text-area small"
                                  rows={2}
                                  defaultValue={o.progress_notes ?? ''}
                                  key={`o-pn-${o.id}-${o.progress_notes ?? ''}`}
                                  onBlur={(e) => {
                                    if (e.target.value !== (o.progress_notes ?? '')) {
                                      void saveObjectiveProgress(o.id, { progress_notes: e.target.value })
                                    }
                                  }}
                                />
                              </label>
                            </>
                          ) : (
                            <p className="field-help">{o.title || 'Untitled objective'}</p>
                          )}
                      <div className="tp-nested">
                        <h4 className="tp-subheading">Interventions</h4>
                        <p className="field-help">Objective interventions are scoped to this objective.</p>
                        <div className="button-row">
                          <button
                            type="button"
                            className="soft-btn"
                            onClick={() => void addInterventionUnderObjective(g.id, o.id)}
                          >
                            Add intervention
                          </button>
                          <button
                            type="button"
                            className="soft-btn"
                            onClick={() =>
                              setStarterBank({
                                mode: 'intervention',
                                goalId: g.id,
                                objectiveId: o.id,
                                contextHint: `Under objective: ${o.title.slice(0, 72)}${o.title.length > 72 ? '…' : ''}`,
                              })
                            }
                          >
                            Intervention from bank
                          </button>
                        </div>
                        {o.interventions.length === 0 ? (
                          <p className="field-help tp-empty-inline">No interventions yet.</p>
                        ) : null}
                        {o.interventions.map((inv) => (
                          <div key={inv.id} className="card tp-intervention-card">
                            <div className="tp-card-toolbar">
                              <span className="tp-badge subtle">Objective intervention</span>
                              <div className="button-row inline">
                                <button
                                  type="button"
                                  className={`soft-btn${editingInterventionIds.includes(inv.id) ? ' active' : ''}`}
                                  onClick={() => toggleEditingId(inv.id, setEditingInterventionIds)}
                                >
                                  {editingInterventionIds.includes(inv.id) ? 'Done' : 'Edit'}
                                </button>
                                <button
                                  type="button"
                                  className="soft-btn iconish"
                                  onClick={() => void reorderIntervention(inv.id, 'up')}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className="soft-btn iconish"
                                  onClick={() => void reorderIntervention(inv.id, 'down')}
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  className="soft-btn tp-destructive-action"
                                  onClick={() =>
                                    void deleteIntervention(inv.id, inv.title)
                                  }
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                            {editingInterventionIds.includes(inv.id) ? (
                              <>
                                <textarea
                                  className="text-area small"
                                  rows={2}
                                  defaultValue={inv.title}
                                  key={`oinv-${inv.id}`}
                                  onBlur={(e) => {
                                    if (e.target.value !== inv.title) {
                                      void saveInterventionPatch(inv.id, {
                                        title: e.target.value,
                                      })
                                    }
                                  }}
                                />
                                <div className="field-row tight">
                                  <select
                                    className="text-input"
                                    defaultValue={inv.status}
                                    key={`oinv-st-${inv.id}`}
                                    onChange={(e) =>
                                      void saveInterventionPatch(inv.id, {
                                        status: e.target.value,
                                      })
                                    }
                                  >
                                    {ENTITY_STATUSES.map((s) => (
                                      <option key={s} value={s}>
                                        {s}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="date"
                                    className="text-input"
                                    defaultValue={unixToDateInput(inv.target_date)}
                                    key={`oinv-td-${inv.id}`}
                                    onBlur={(e) =>
                                      void saveInterventionPatch(inv.id, {
                                        target_date: dateInputToUnix(e.target.value),
                                      })
                                    }
                                  />
                                </div>
                              </>
                            ) : (
                              <p className="field-help">
                                {inv.title || 'Untitled intervention'} · {inv.status}
                                {inv.target_date ? ` · ${unixToDateInput(inv.target_date)}` : ''}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                        </>
                      ) : null}
                    </article>
                  ))}
                </div>
                  </>
                ) : null}
              </article>
            )})}
          </div>
          ) : (
            <article className="card tp-review-panel">
              <h2>Progress Review</h2>
              <p className="field-help">
                Update progress status and brief notes. Use &quot;Mark reviewed today&quot; to
                stamp the current time on a goal or objective. Plan-level review is separate
                (button on the plan card).
              </p>
              <div className="button-row">
                <button type="button" className="soft-btn" onClick={() => void markAllReviewedToday()}>
                  Mark all reviewed today
                </button>
              </div>
              {full.goals.length === 0 ? (
                <p className="field-help tp-empty-inline">
                  No goals yet. Add goals before running progress review.
                </p>
              ) : null}
              {full.goals.map((g) => (
                <div key={g.id} className="tp-review-goal">
                  <h3 className="tp-subheading">{g.title || 'Untitled goal'}</h3>
                  <div className="field-row">
                    <label className="field">
                      <span>Progress status</span>
                      <select
                        className="text-input"
                        value={g.progress_status}
                        onChange={(e) =>
                          void saveGoalProgress(g.id, { progress_status: e.target.value })
                        }
                      >
                        {PROGRESS_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() => void saveGoalProgress(g.id, { mark_reviewed_today: true })}
                    >
                      Mark reviewed today
                    </button>
                  </div>
                  <label className="field">
                    <span>Progress notes</span>
                    <textarea
                      className="text-input"
                      rows={2}
                      defaultValue={g.progress_notes ?? ''}
                      key={`gpn-${g.id}-${g.progress_status}-${g.progress_notes}-${g.last_reviewed_at ?? 'x'}`}
                      onBlur={(e) => {
                        if (e.target.value !== (g.progress_notes ?? '')) {
                          void saveGoalProgress(g.id, { progress_notes: e.target.value })
                        }
                      }}
                    />
                  </label>
                  {g.last_reviewed_at ? (
                    <p className="muted small">
                      Last reviewed {new Date(g.last_reviewed_at * 1000).toLocaleString()}
                    </p>
                  ) : null}
                  {g.objectives.map((o) => (
                    <div key={o.id} className="tp-review-objective">
                      <p className="tp-review-obj-title">{o.title}</p>
                      <div className="field-row">
                        <label className="field">
                          <span>Progress status</span>
                          <select
                            className="text-input"
                            value={o.progress_status}
                            onChange={(e) =>
                              void saveObjectiveProgress(o.id, {
                                progress_status: e.target.value,
                              })
                            }
                          >
                            {PROGRESS_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s.replace(/_/g, ' ')}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="soft-btn"
                          onClick={() =>
                            void saveObjectiveProgress(o.id, { mark_reviewed_today: true })
                          }
                        >
                          Mark reviewed today
                        </button>
                      </div>
                      <label className="field">
                        <span>Progress notes</span>
                        <textarea
                          className="text-input"
                          rows={2}
                          defaultValue={o.progress_notes ?? ''}
                          key={`opn-${o.id}-${o.progress_status}-${o.progress_notes}-${o.last_reviewed_at ?? 'x'}`}
                          onBlur={(e) => {
                            if (e.target.value !== (o.progress_notes ?? '')) {
                              void saveObjectiveProgress(o.id, { progress_notes: e.target.value })
                            }
                          }}
                        />
                      </label>
                      {o.last_reviewed_at ? (
                        <p className="muted small">
                          Last reviewed {new Date(o.last_reviewed_at * 1000).toLocaleString()}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ))}
            </article>
          )}
        </div>
      ) : selectedClientId && plans.length === 0 ? (
        <p className="field-help">Create a treatment plan to start building goals.</p>
      ) : null}

      {exportText ? (
        <div className="card tp-export-modal" role="dialog">
          <h2>Exported treatment plan</h2>
          <pre className="tp-export-pre">{exportText}</pre>
          <div className="button-row">
            <button type="button" className="soft-btn" onClick={() => void copyExport()}>
              Copy
            </button>
            <button type="button" className="soft-btn" onClick={printExport}>
              Print
            </button>
            <button type="button" className="soft-btn" onClick={() => setExportText(null)}>
              Close
            </button>
          </div>
        </div>
      ) : null}

      {starterBank && full ? (
        <StarterBankModal
          open
          mode={starterBank.mode}
          contextHint={starterBank.contextHint}
          bankContext={starterBank}
          treatmentPlanId={full.plan.id}
          onClose={() => setStarterBank(null)}
          onInsert={insertFromStarterBank}
        />
      ) : null}

      {intakeDraftOpen && intakeDraftBundle && full ? (
        <IntakeDraftReviewModal
          open={intakeDraftOpen}
          onClose={() => {
            setIntakeDraftOpen(false)
            setIntakeDraftBundle(null)
            setIntakeDraftIntakeId(null)
          }}
          clientId={selectedClientId}
          intakeFormId={intakeDraftIntakeId}
          treatmentPlanId={full.plan.id}
          bundle={intakeDraftBundle}
          planGoals={full.goals.map((g) => ({ id: g.id, title: g.title }))}
          onPlanChanged={async () => {
            await loadFull()
          }}
          setStatus={setStatus}
          onAuditRefresh={onAuditRefresh}
        />
      ) : null}
    </section>
  )
}
