import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  CLINICAL_COMPASS_TOPICS,
  type CompassCategory,
  type CompassTopic,
} from './clinicalCompassKnowledge'

type CompassClient = {
  id: string
  full_name: string
}

type IntakeSummary = {
  presenting_concerns: string
  client_stated_goals: string
  symptoms_checked_json: string
  functional_impact: string
  clinician_summary: string
}

type RecentNote = {
  extracted_data_json: string
  next_session_focus: string
}

type NoteForWorkflow = {
  id: string
  client_id: string
  brain_dump: string
  generated_soap_text: string
  note_format: string
  extracted_data_json: string
  note_style: string
  custom_style_instructions: string
  progress_summary: string
  next_session_focus: string
  subjective: string
  objective: string
  assessment: string
  plan: string
  linked_goal_ids_json?: string
  linked_objective_ids_json?: string
  treatment_plan_addressed?: string
  signed_at: number | null
}

type PlanSummary = {
  id: string
  title: string
}

type PlanGoal = {
  title: string
}

type PlanFull = {
  goals: PlanGoal[]
}

type ExtractedClinicalData = {
  symptoms?: string[]
  stressors?: string[]
  interventions_used?: string[]
}

type Props = {
  clients: CompassClient[]
  selectedClientId: string
  setSelectedClientId: (id: string) => void
  setStatus: (s: string) => void
  onAuditRefresh: () => void
  onNoteRefresh: () => Promise<void>
  focusTopicId?: string | null
  onFocusTopicIdConsumed?: () => void
}

const CATEGORIES: CompassCategory[] = [
  'Anxiety / Panic',
  'Trauma / Nervous System',
  'ADHD / Executive Functioning',
  'Autism / Neurodivergent Support',
  'Depression',
  'Emotional Regulation',
  'Documentation Language',
  'Treatment Planning',
  'Risk / Safety Considerations',
]

function parseSymptomsChecked(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as {
      checked?: Record<string, boolean>
    }
    if (!parsed?.checked) return []
    return Object.entries(parsed.checked)
      .filter(([, checked]) => Boolean(checked))
      .map(([key]) => key.toLowerCase())
  } catch {
    return []
  }
}

function keywordScore(topic: CompassTopic, source: string): number {
  const hay = source.toLowerCase()
  let score = 0
  const tokens = [
    topic.category,
    topic.title,
    ...topic.commonTherapyTargets,
    ...topic.possibleInterventions,
    ...topic.therapistPrompts,
    ...topic.treatmentPlanIdeas,
  ]
  for (const token of tokens) {
    const normalized = token.toLowerCase()
    const words = normalized.split(/[^a-z0-9]+/).filter((w) => w.length >= 4)
    for (const w of words) {
      if (hay.includes(w)) score += 1
    }
  }
  return score
}

export function ClinicalCompassPage({
  clients,
  selectedClientId,
  setSelectedClientId,
  setStatus,
  onAuditRefresh,
  onNoteRefresh,
  focusTopicId = null,
  onFocusTopicIdConsumed,
}: Props) {
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<CompassCategory | 'All'>('All')
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null)
  const [suggestedTopicIds, setSuggestedTopicIds] = useState<string[]>([])
  const [isContextBusy, setIsContextBusy] = useState(false)
  const [workflowModal, setWorkflowModal] = useState<{
    mode: 'note_phrase' | 'plan_idea' | 'focus_prompt'
    topicTitle: string
    text: string
  } | null>(null)
  const [workflowDraft, setWorkflowDraft] = useState('')
  const [isApplyingWorkflow, setIsApplyingWorkflow] = useState(false)

  useEffect(() => {
    if (!focusTopicId) return
    const topic = CLINICAL_COMPASS_TOPICS.find((t) => t.id === focusTopicId)
    if (!topic) {
      onFocusTopicIdConsumed?.()
      return
    }
    startTransition(() => {
      setCategoryFilter('All')
      setQuery('')
      setSelectedTopicId(topic.id)
    })
    onFocusTopicIdConsumed?.()
  }, [focusTopicId, onFocusTopicIdConsumed])

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase()
    return CLINICAL_COMPASS_TOPICS.filter((topic) => {
      if (categoryFilter !== 'All' && topic.category !== categoryFilter) return false
      if (!q) return true
      const blob = [
        topic.category,
        topic.title,
        topic.overview,
        ...topic.commonTherapyTargets,
        ...topic.possibleInterventions,
        ...topic.therapistPrompts,
        ...topic.documentationPhrases,
        ...topic.treatmentPlanIdeas,
      ]
        .join(' ')
        .toLowerCase()
      return blob.includes(q)
    })
  }, [categoryFilter, query])

  const effectiveSelectedTopicId =
    selectedTopicId && filteredTopics.some((topic) => topic.id === selectedTopicId)
      ? selectedTopicId
      : filteredTopics[0]?.id ?? null

  const selectedTopic =
    CLINICAL_COMPASS_TOPICS.find((topic) => topic.id === effectiveSelectedTopicId) ?? null

  const suggestFromCurrentClientContext = useCallback(async () => {
    if (!selectedClientId) {
      setStatus('Select a client first to use context-aware suggestions.')
      return
    }
    setIsContextBusy(true)
    try {
      const [intake, notes, plans] = await Promise.all([
        invoke<IntakeSummary | null>('get_latest_intake_form', {
          clientId: selectedClientId,
        }),
        invoke<RecentNote[]>('list_recent_session_notes', {
          clientId: selectedClientId,
          limit: 8,
        }),
        invoke<PlanSummary[]>('list_treatment_plans', { clientId: selectedClientId }),
      ])
      const fullPlans = await Promise.all(
        plans.slice(0, 3).map((plan) =>
          invoke<PlanFull>('get_treatment_plan_full', { planId: plan.id }),
        ),
      )

      const extractedMarkers: string[] = []
      const nextFocus: string[] = []
      for (const note of notes) {
        if (note.next_session_focus?.trim()) nextFocus.push(note.next_session_focus.trim())
        try {
          const parsed = JSON.parse(note.extracted_data_json) as ExtractedClinicalData
          extractedMarkers.push(...(parsed.symptoms ?? []))
          extractedMarkers.push(...(parsed.stressors ?? []))
          extractedMarkers.push(...(parsed.interventions_used ?? []))
        } catch {
          // Ignore malformed historical rows.
        }
      }

      const goalTitles = fullPlans.flatMap((plan) => plan.goals.map((g) => g.title))
      const symptomKeys = parseSymptomsChecked(intake?.symptoms_checked_json ?? '')

      const contextBlob = [
        intake?.presenting_concerns ?? '',
        intake?.client_stated_goals ?? '',
        intake?.functional_impact ?? '',
        intake?.clinician_summary ?? '',
        ...symptomKeys,
        ...extractedMarkers,
        ...goalTitles,
        ...nextFocus,
      ]
        .join(' ')
        .toLowerCase()

      const ranked = CLINICAL_COMPASS_TOPICS.map((topic) => ({
        topicId: topic.id,
        score: keywordScore(topic, contextBlob),
      }))
        .filter((row) => row.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map((row) => row.topicId)

      setSuggestedTopicIds(ranked)
      if (ranked[0]) setSelectedTopicId(ranked[0])
      setStatus(
        ranked.length > 0
          ? `Suggested ${ranked.length} Clinical Compass topics from current client context.`
          : 'No strong topic matches found from current context; browse categories manually.',
      )
    } catch (error) {
      console.error('suggestFromCurrentClientContext failed', error)
      setStatus(`Failed to evaluate client context: ${String(error)}`)
    } finally {
      setIsContextBusy(false)
    }
  }, [selectedClientId, setStatus])

  const openWorkflowModal = (
    mode: 'note_phrase' | 'plan_idea' | 'focus_prompt',
    topicTitle: string,
    text: string,
  ) => {
    setWorkflowModal({ mode, topicTitle, text })
    setWorkflowDraft(text)
  }

  const applyWorkflowAction = async () => {
    if (!workflowModal) return
    if (!selectedClientId) {
      setStatus('Select a client first.')
      return
    }
    const edited = workflowDraft.trim()
    if (!edited) {
      setStatus('Add text before inserting.')
      return
    }
    setIsApplyingWorkflow(true)
    try {
      if (workflowModal.mode === 'note_phrase') {
        const note = await invoke<NoteForWorkflow | null>('get_latest_session_note', {
          clientId: selectedClientId,
        })
        if (!note) {
          setStatus('No current note for this client. Open Notes and create/save one first.')
          return
        }
        if (note.signed_at) {
          setStatus('Current note is signed and locked. Unlock it before inserting.')
          return
        }
        const joined = [note.generated_soap_text.trim(), edited].filter(Boolean).join('\n\n')
        await invoke('save_session_note', {
          payload: {
            client_id: note.client_id,
            brain_dump: note.brain_dump,
            generated_soap_text: joined,
            note_format: note.note_format,
            extracted_data_json: note.extracted_data_json,
            note_style: note.note_style,
            custom_style_instructions: note.custom_style_instructions,
            progress_summary: note.progress_summary,
            next_session_focus: note.next_session_focus,
            subjective: note.subjective,
            objective: note.objective,
            assessment: note.assessment,
            plan: note.plan,
            linked_goal_ids_json: note.linked_goal_ids_json ?? '[]',
            linked_objective_ids_json: note.linked_objective_ids_json ?? '[]',
            treatment_plan_addressed: note.treatment_plan_addressed ?? '',
          },
        })
        await invoke('log_compass_workflow_action', {
          payload: {
            action: 'compass_phrase_inserted',
            entity_type: 'note',
            entity_id: note.id,
            details: `Inserted Clinical Compass phrase from topic: ${workflowModal.topicTitle}`,
          },
        })
        await onNoteRefresh()
        onAuditRefresh()
        setStatus('Inserted phrase into current note draft.')
      } else if (workflowModal.mode === 'plan_idea') {
        const plans = await invoke<PlanSummary[]>('list_treatment_plans', {
          clientId: selectedClientId,
        })
        const plan = plans[0]
        if (!plan) {
          setStatus('No active treatment plan for this client. Create one first.')
          return
        }
        const created = await invoke<{ id: string }>('create_treatment_plan_goal', {
          payload: { treatment_plan_id: plan.id, title: edited },
        })
        await invoke('log_compass_workflow_action', {
          payload: {
            action: 'compass_treatment_idea_inserted',
            entity_type: 'treatment_plan_goal',
            entity_id: created.id,
            details: `Inserted Clinical Compass treatment idea into plan "${plan.title}" from topic: ${workflowModal.topicTitle}`,
          },
        })
        onAuditRefresh()
        setStatus('Added treatment plan idea as a goal on current plan.')
      } else {
        const note = await invoke<NoteForWorkflow | null>('get_latest_session_note', {
          clientId: selectedClientId,
        })
        if (!note) {
          setStatus('No current note for this client. Open Notes and create/save one first.')
          return
        }
        if (note.signed_at) {
          setStatus('Current note is signed and locked. Unlock it before updating focus.')
          return
        }
        const nextFocus = [note.next_session_focus.trim(), edited].filter(Boolean).join('\n')
        await invoke('save_session_note', {
          payload: {
            client_id: note.client_id,
            brain_dump: note.brain_dump,
            generated_soap_text: note.generated_soap_text,
            note_format: note.note_format,
            extracted_data_json: note.extracted_data_json,
            note_style: note.note_style,
            custom_style_instructions: note.custom_style_instructions,
            progress_summary: note.progress_summary,
            next_session_focus: nextFocus,
            subjective: note.subjective,
            objective: note.objective,
            assessment: note.assessment,
            plan: note.plan,
            linked_goal_ids_json: note.linked_goal_ids_json ?? '[]',
            linked_objective_ids_json: note.linked_objective_ids_json ?? '[]',
            treatment_plan_addressed: note.treatment_plan_addressed ?? '',
          },
        })
        await invoke('log_compass_workflow_action', {
          payload: {
            action: 'compass_prompt_saved',
            entity_type: 'note',
            entity_id: note.id,
            details: `Saved Clinical Compass prompt to next-session focus from topic: ${workflowModal.topicTitle}`,
          },
        })
        await onNoteRefresh()
        onAuditRefresh()
        setStatus('Saved prompt to next session focus on current note.')
      }
      setWorkflowModal(null)
      setWorkflowDraft('')
    } catch (error) {
      console.error('applyWorkflowAction failed', error)
      setStatus(`Workflow action failed: ${String(error)}`)
    } finally {
      setIsApplyingWorkflow(false)
    }
  }

  return (
    <section className="page clinical-compass-page">
      <div className="page-title-row">
        <img src="/icons/clinical-compass.png" alt="" className="page-title-icon" />
        <h1>Clinical Compass</h1>
      </div>
      <p className="page-intro">
        Local retrieval and organization tool for therapy planning ideas. No cloud, no external
        APIs, and no new generation in this MVP.
      </p>
      <p className="compass-disclaimer">
        Clinical Compass is a support tool and does not replace clinical judgment.
      </p>

      <div className="grid">
        <article className="card">
          <h2>Client context (optional)</h2>
          <label className="field">
            <span>Selected client</span>
            <select
              className="text-input"
              value={selectedClientId}
              onChange={(event) => setSelectedClientId(event.target.value)}
            >
              <option value="">Choose a client…</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.full_name}
                </option>
              ))}
            </select>
          </label>
          <div className="button-row">
            <button
              type="button"
              className="soft-btn"
              disabled={isContextBusy}
              onClick={() => void suggestFromCurrentClientContext()}
            >
              {isContextBusy ? 'Checking context…' : 'Use current client context'}
            </button>
          </div>
          {suggestedTopicIds.length > 0 ? (
            <p className="field-help">
              Suggested topics loaded. These may be relevant to consider based on existing client
              records.
            </p>
          ) : (
            <p className="field-help">
              You can browse all topics without selecting a client.
            </p>
          )}
        </article>

        <article className="card">
          <h2>Search + browse</h2>
          <div className="field-row">
            <label className="field">
              <span>Search</span>
              <input
                className="text-input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search topics, targets, interventions, phrases…"
              />
            </label>
            <label className="field">
              <span>Category</span>
              <select
                className="text-input"
                value={categoryFilter}
                onChange={(event) =>
                  setCategoryFilter(event.target.value as CompassCategory | 'All')
                }
              >
                <option value="All">All</option>
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="compass-browser">
            <aside className="compass-topic-list">
              <h3>Topics</h3>
              {filteredTopics.length === 0 ? (
                <p className="field-help">No topics match your filters.</p>
              ) : (
                <ul className="simple-list compact">
                  {filteredTopics.map((topic) => {
                    const isSuggested = suggestedTopicIds.includes(topic.id)
                    return (
                      <li key={topic.id}>
                        <button
                          type="button"
                          className={`link-btn ${selectedTopicId === topic.id ? 'active' : ''}`}
                          onClick={() => setSelectedTopicId(topic.id)}
                        >
                          {topic.title}
                        </button>
                        <p className="field-help">
                          {topic.category}
                          {isSuggested ? ' · suggested' : ''}
                        </p>
                      </li>
                    )
                  })}
                </ul>
              )}
            </aside>
            <div className="compass-topic-detail">
              {selectedTopic ? (
                <>
                  <h3>{selectedTopic.title}</h3>
                  <p className="field-help">{selectedTopic.category}</p>
                  <p>{selectedTopic.overview}</p>

                  <section>
                    <h4>Common therapy targets</h4>
                    <ul className="simple-list compact">
                      {selectedTopic.commonTherapyTargets.map((item) => (
                        <li key={`target-${selectedTopic.id}-${item}`}>{item}</li>
                      ))}
                    </ul>
                  </section>

                  <section>
                    <h4>Possible interventions</h4>
                    <ul className="simple-list compact">
                      {selectedTopic.possibleInterventions.map((item) => (
                        <li key={`intervention-${selectedTopic.id}-${item}`}>{item}</li>
                      ))}
                    </ul>
                  </section>

                  <section>
                    <h4>Therapist prompts/questions</h4>
                    <ul className="simple-list compact">
                      {selectedTopic.therapistPrompts.map((item) => (
                        <li key={`prompt-${selectedTopic.id}-${item}`}>{item}</li>
                      ))}
                    </ul>
                  </section>

                  <section>
                    <h4>Documentation phrases</h4>
                    <ul className="simple-list compact">
                      {selectedTopic.documentationPhrases.map((item) => (
                        <li key={`phrase-${selectedTopic.id}-${item}`}>{item}</li>
                      ))}
                    </ul>
                    {selectedTopic.documentationPhrases[0] ? (
                      <div className="button-row">
                        <button
                          type="button"
                          className="soft-btn"
                          onClick={() =>
                            openWorkflowModal(
                              'note_phrase',
                              selectedTopic.title,
                              selectedTopic.documentationPhrases[0] ?? '',
                            )
                          }
                        >
                          Add documentation phrase to current note
                        </button>
                      </div>
                    ) : null}
                  </section>

                  <section>
                    <h4>Treatment plan ideas</h4>
                    <ul className="simple-list compact">
                      {selectedTopic.treatmentPlanIdeas.map((item) => (
                        <li key={`plan-idea-${selectedTopic.id}-${item}`}>{item}</li>
                      ))}
                    </ul>
                    {selectedTopic.treatmentPlanIdeas[0] ? (
                      <div className="button-row">
                        <button
                          type="button"
                          className="soft-btn"
                          onClick={() =>
                            openWorkflowModal(
                              'plan_idea',
                              selectedTopic.title,
                              selectedTopic.treatmentPlanIdeas[0] ?? '',
                            )
                          }
                        >
                          Add treatment plan idea to current treatment plan
                        </button>
                      </div>
                    ) : null}
                  </section>

                  <section>
                    <h4>Therapist prompts → next session focus</h4>
                    {selectedTopic.therapistPrompts[0] ? (
                      <div className="button-row">
                        <button
                          type="button"
                          className="soft-btn"
                          onClick={() =>
                            openWorkflowModal(
                              'focus_prompt',
                              selectedTopic.title,
                              selectedTopic.therapistPrompts[0] ?? '',
                            )
                          }
                        >
                          Save therapist prompt to next session focus
                        </button>
                      </div>
                    ) : (
                      <p className="field-help">No therapist prompts available for this topic.</p>
                    )}
                  </section>
                </>
              ) : (
                <p className="field-help">
                  Choose a topic to view details.
                </p>
              )}
            </div>
          </div>
        </article>
      </div>
      {workflowModal ? (
        <div className="modal-overlay" role="presentation">
          <section className="modal-card" role="dialog" aria-modal="true">
            <h2>Confirm send to workflow</h2>
            <p className="field-help">
              Preview and edit before inserting. This will not auto-insert without confirmation.
            </p>
            {!selectedClientId ? (
              <p className="field-help warning-text">
                No client selected. Choose a client first.
              </p>
            ) : null}
            <label className="field">
              <span>Topic</span>
              <input className="text-input" value={workflowModal.topicTitle} readOnly />
            </label>
            <label className="field">
              <span>Text to insert</span>
              <textarea
                className="text-area"
                rows={5}
                value={workflowDraft}
                onChange={(event) => setWorkflowDraft(event.target.value)}
              />
            </label>
            <div className="button-row">
              <button
                type="button"
                className="soft-btn"
                onClick={() => {
                  setWorkflowModal(null)
                  setWorkflowDraft('')
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="soft-btn"
                disabled={isApplyingWorkflow}
                onClick={() => void applyWorkflowAction()}
              >
                {isApplyingWorkflow ? 'Applying…' : 'Confirm and insert'}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  )
}

