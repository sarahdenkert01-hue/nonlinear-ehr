import { startTransition, useCallback, useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

type SummaryClient = {
  id: string
  full_name: string
  preferred_name?: string | null
  pronouns: string | null
  date_of_birth: string | null
  contact_info: string | null
  created_at: number
  updated_at: number
}

type PlanSummary = {
  id: string
  title: string
  status: string
  next_review_date: number | null
}

type PlanIntervention = {
  id: string
  title: string
}

type PlanObjective = {
  id: string
  title: string
  progress_status: string
  progress_notes: string
  last_reviewed_at: number | null
  interventions: PlanIntervention[]
}

type PlanGoal = {
  id: string
  title: string
  progress_status: string
  progress_notes: string
  last_reviewed_at: number | null
  objectives: PlanObjective[]
}

type PlanFull = {
  plan: PlanSummary
  goals: PlanGoal[]
}

type RecentNote = {
  id: string
  note_format: string
  progress_summary: string
  linked_goal_ids_json: string
  linked_objective_ids_json: string
  treatment_plan_addressed: string
  extracted_data_json: string
  next_session_focus: string
  signed_at: number | null
  updated_at: number
}

type SummaryAppointment = {
  id: string
  client_id: string
  title: string
  start_time: number
  end_time: number
}

type TimelineEvent = {
  occurred_at: number
  category: 'Notes' | 'Treatment Plan' | 'Intake' | 'Progress' | string
  event_type: string
  description: string
  entity_type: string
  entity_id: string
  related_entity: string | null
}

type FormAssignment = {
  id: string
  status: string
}

type Props = {
  clients: SummaryClient[]
  selectedClientId: string
  setSelectedClientId: (id: string) => void
  setStatus: (s: string) => void
  embedded?: boolean
  chartSection?: 'full' | 'overview' | 'timeline'
  onStartSession?: (clientId: string) => void
  onNewNote?: (clientId: string) => void
  onOpenCare?: () => void
  onOpenDocuments?: () => void
}

function relativeDate(ts: number | null | undefined): string {
  if (!ts || ts <= 0) return '—'
  const d = new Date(ts * 1000)
  const now = new Date()
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86_400_000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays} days ago`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function futureDate(ts: number | null | undefined): string {
  if (!ts || ts <= 0) return '—'
  const d = new Date(ts * 1000)
  const now = new Date()
  const diffDays = Math.floor((d.getTime() - now.getTime()) / 86_400_000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Tomorrow'
  if (diffDays < 7) return d.toLocaleDateString(undefined, { weekday: 'long' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function excerpt(input: string, max = 160): string {
  const t = input.trim().replace(/\s+/g, ' ')
  if (!t) return ''
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

function computeAge(dob: string | null | undefined): string | null {
  if (!dob) return null
  const d = new Date(dob)
  if (isNaN(d.getTime())) return null
  const now = new Date()
  let age = now.getFullYear() - d.getFullYear()
  const monthDiff = now.getMonth() - d.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < d.getDate())) age--
  return `${age}y`
}

export function ClientSummaryPage({
  clients,
  selectedClientId,
  setSelectedClientId,
  setStatus,
  embedded = false,
  chartSection = 'full',
  onStartSession,
  onNewNote,
  onOpenCare,
  onOpenDocuments,
}: Props) {
  const [loading, setLoading] = useState(false)
  const [plans, setPlans] = useState<PlanFull[]>([])
  const [recentNotes, setRecentNotes] = useState<RecentNote[]>([])
  const [nextSession, setNextSession] = useState<SummaryAppointment | null>(null)
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([])
  const [timelineFilter, setTimelineFilter] = useState<
    'All' | 'Notes' | 'Treatment Plan' | 'Intake' | 'Progress'
  >('All')
  const [formAssignments, setFormAssignments] = useState<FormAssignment[]>([])

  const selectedClient =
    clients.find((client) => client.id === selectedClientId) ?? null

  const loadSummary = useCallback(async () => {
    if (!selectedClientId) {
      setPlans([])
      setRecentNotes([])
      setTimelineEvents([])
      setFormAssignments([])
      return
    }
    setLoading(true)
    try {
      const [activePlanRows, notes, timeline, upcoming, forms] = await Promise.all([
        invoke<Array<{ id: string }>>('list_treatment_plans', {
          clientId: selectedClientId,
        }),
        invoke<RecentNote[]>('list_recent_session_notes', {
          clientId: selectedClientId,
          limit: 12,
        }),
        invoke<TimelineEvent[]>('list_client_timeline_events', {
          clientId: selectedClientId,
          limit: 250,
        }),
        invoke<SummaryAppointment[]>('list_appointments', {
          filters: {
            fromTs: Math.floor(Date.now() / 1000),
            toTs: Math.floor((Date.now() + 30 * 24 * 60 * 60 * 1000) / 1000),
            clientId: selectedClientId,
            status: null,
            tagId: null,
            includeDeleted: false,
          },
        }),
        invoke<FormAssignment[]>('list_form_assignments', { clientId: selectedClientId }).catch(() => []),
      ])
      const fullPlans = await Promise.all(
        activePlanRows.map((row) =>
          invoke<PlanFull>('get_treatment_plan_full', { planId: row.id }),
        ),
      )
      setPlans(fullPlans)
      setRecentNotes(notes)
      setTimelineEvents(timeline)
      setFormAssignments(forms)
      setNextSession(
        [...upcoming]
          .sort((a, b) => a.start_time - b.start_time)
          .find((appt) => appt.start_time * 1000 >= Date.now()) ?? null,
      )
    } catch (error) {
      setStatus(`Failed to load client summary: ${String(error)}`)
    } finally {
      setLoading(false)
    }
  }, [selectedClientId, setStatus])

  useEffect(() => {
    startTransition(() => {
      void loadSummary()
    })
  }, [loadSummary])

  const filteredTimeline = useMemo(() => {
    if (timelineFilter === 'All') return timelineEvents
    return timelineEvents.filter((event) => event.category === timelineFilter)
  }, [timelineEvents, timelineFilter])

  const latestNote = recentNotes[0] ?? null
  const activePlan = plans[0] ?? null

  const outstandingForms = formAssignments.filter(
    (f) => f.status !== 'completed' && f.status !== 'reviewed',
  )

  const activeGoals = activePlan?.goals?.filter(
    (g) => g.progress_status !== 'completed' && g.progress_status !== 'discontinued',
  ) ?? []
  const stalledGoals = activeGoals.filter((g) => g.progress_status === 'stalled' || g.progress_status === 'not_started')

  const extractedData = useMemo(() => {
    if (!latestNote?.extracted_data_json) return null
    try {
      return JSON.parse(latestNote.extracted_data_json) as {
        symptoms?: string[]
        stressors?: string[]
        interventions_used?: string[]
        themes?: string[]
      }
    } catch {
      return null
    }
  }, [latestNote])

  const timelineCard = (
    <article className="workspace-card workspace-card--full" key="timeline-card">
      <h3 className="workspace-card-title">Timeline</h3>
      <p className="workspace-card-help">
        Chronological clinically relevant events (newest first).
      </p>
      <div className="button-row workspace-sub-nav">
        {(['All', 'Notes', 'Treatment Plan', 'Intake', 'Progress'] as const).map((filter) => (
          <button
            key={filter}
            type="button"
            className={`soft-btn pill-btn ${timelineFilter === filter ? 'active' : ''}`}
            onClick={() => setTimelineFilter(filter)}
          >
            {filter}
          </button>
        ))}
      </div>
      {filteredTimeline.length === 0 ? (
        <p className="workspace-card-help">No timeline items for the selected filter.</p>
      ) : (
        <ul className="workspace-timeline-list">
          {filteredTimeline.slice(0, 30).map((event) => (
            <li key={`${event.entity_type}-${event.entity_id}-${event.occurred_at}`} className="workspace-timeline-item">
              <span className="workspace-timeline-date">{relativeDate(event.occurred_at)}</span>
              <span className="workspace-timeline-type">{event.event_type}</span>
              {event.description.trim() ? (
                <span className="workspace-timeline-desc">{excerpt(event.description, 100)}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </article>
  )

  if (chartSection === 'timeline') {
    return (
      <section className="page workspace-overview-page workspace-overview-page--embedded">
        {timelineCard}
      </section>
    )
  }

  return (
    <section className={`page workspace-overview-page${embedded ? ' workspace-overview-page--embedded' : ''}`}>
      {!embedded ? (
        <>
          <div className="page-title-row">
            <img src="/icons/clients.png" alt="" className="page-title-icon" />
            <h1>Client Summary</h1>
          </div>
          <article className="card">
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
          </article>
        </>
      ) : null}

      {!selectedClientId ? (
        <article className="workspace-card">
          <p className="workspace-card-help">Select a client to view their workspace.</p>
        </article>
      ) : loading ? (
        <article className="workspace-card">
          <p className="workspace-card-help">Loading…</p>
        </article>
      ) : (
        <div className="workspace-overview-grid">
          {/* Client Snapshot */}
          <article className="workspace-card workspace-card--snapshot">
            <div className="workspace-snapshot-header">
              <div>
                <h2 className="workspace-snapshot-name">
                  {selectedClient?.preferred_name || selectedClient?.full_name || 'Client'}
                </h2>
                <p className="workspace-snapshot-meta">
                  {selectedClient?.pronouns ? <span>{selectedClient.pronouns}</span> : null}
                  {selectedClient?.date_of_birth ? (
                    <span>{computeAge(selectedClient.date_of_birth)}</span>
                  ) : null}
                </p>
              </div>
              <div className="workspace-snapshot-actions">
                <button
                  type="button"
                  className="soft-btn primary-btn"
                  onClick={() => selectedClientId && onStartSession?.(selectedClientId)}
                >
                  Start session
                </button>
                <button
                  type="button"
                  className="soft-btn"
                  onClick={() => selectedClientId && onNewNote?.(selectedClientId)}
                >
                  New note
                </button>
              </div>
            </div>
            <div className="workspace-snapshot-details">
              <div className="workspace-stat">
                <span className="workspace-stat-label">Next session</span>
                <span className="workspace-stat-value">{futureDate(nextSession?.start_time)}</span>
              </div>
              <div className="workspace-stat">
                <span className="workspace-stat-label">Last note</span>
                <span className="workspace-stat-value">{relativeDate(latestNote?.updated_at)}</span>
              </div>
              <div className="workspace-stat">
                <span className="workspace-stat-label">Plan</span>
                <span className="workspace-stat-value">{activePlan?.plan?.status || 'No plan'}</span>
              </div>
              {outstandingForms.length > 0 ? (
                <div className="workspace-stat workspace-stat--alert">
                  <span className="workspace-stat-label">Outstanding forms</span>
                  <span className="workspace-stat-value">{outstandingForms.length}</span>
                </div>
              ) : null}
            </div>
          </article>

          {/* Session Summary */}
          <article className="workspace-card workspace-card--session-summary">
            <h3 className="workspace-card-title">Session prep</h3>
            {latestNote ? (
              <>
                {latestNote.progress_summary ? (
                  <p className="workspace-card-content">{excerpt(latestNote.progress_summary, 200)}</p>
                ) : null}
                {latestNote.next_session_focus ? (
                  <div className="workspace-card-section">
                    <span className="workspace-label">Next focus</span>
                    <p className="workspace-card-content">{excerpt(latestNote.next_session_focus, 140)}</p>
                  </div>
                ) : null}
                {extractedData?.interventions_used && extractedData.interventions_used.length > 0 ? (
                  <div className="workspace-card-section">
                    <span className="workspace-label">Last interventions</span>
                    <div className="workspace-tag-row">
                      {extractedData.interventions_used.slice(0, 4).map((i) => (
                        <span key={i} className="workspace-tag">{i}</span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {extractedData?.themes && extractedData.themes.length > 0 ? (
                  <div className="workspace-card-section">
                    <span className="workspace-label">Themes</span>
                    <div className="workspace-tag-row">
                      {extractedData.themes.slice(0, 4).map((t) => (
                        <span key={t} className="workspace-tag">{t}</span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="workspace-card-help">No session notes yet.</p>
            )}
          </article>

          {/* Treatment Plan Snapshot */}
          <article className="workspace-card workspace-card--plan-snapshot">
            <h3 className="workspace-card-title">Treatment plan</h3>
            {activePlan ? (
              <>
                <div className="workspace-card-section">
                  <span className="workspace-label">Active goals</span>
                  {activeGoals.length > 0 ? (
                    <ul className="workspace-goal-list">
                      {activeGoals.slice(0, 4).map((g) => (
                        <li key={g.id}>
                          <span className={`workspace-goal-status workspace-goal-status--${g.progress_status}`} />
                          {excerpt(g.title, 60)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="workspace-card-help">No active goals.</p>
                  )}
                </div>
                {stalledGoals.length > 0 ? (
                  <p className="workspace-card-flag">
                    {stalledGoals.length} goal{stalledGoals.length > 1 ? 's' : ''} stalled or not started
                  </p>
                ) : null}
                <button type="button" className="soft-btn link-btn" onClick={onOpenCare}>
                  Open care plan →
                </button>
              </>
            ) : (
              <p className="workspace-card-help">No treatment plan created yet.</p>
            )}
          </article>

          {/* Forms Status */}
          {outstandingForms.length > 0 || formAssignments.length > 0 ? (
            <article className="workspace-card workspace-card--forms">
              <h3 className="workspace-card-title">Forms</h3>
              {outstandingForms.length > 0 ? (
                <p className="workspace-card-content">
                  {outstandingForms.length} outstanding form{outstandingForms.length > 1 ? 's' : ''}
                </p>
              ) : (
                <p className="workspace-card-help">All forms completed.</p>
              )}
              <button type="button" className="soft-btn link-btn" onClick={onOpenDocuments}>
                View documents →
              </button>
            </article>
          ) : null}

          {chartSection === 'full' ? timelineCard : null}
        </div>
      )}
    </section>
  )
}
