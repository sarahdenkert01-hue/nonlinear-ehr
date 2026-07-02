import { AgendaList } from './components/ui/AgendaList'
import { EmptyState } from './components/ui/EmptyState'
import { MetricCard } from './components/ui/MetricCard'
import { PageHeader } from './components/ui/PageHeader'
import { PageWithRail } from './components/ui/PageWithRail'
import { RightRailCard } from './components/ui/RightRailCard'
import { SectionHeader } from './components/ui/SectionHeader'
import { StatusPill } from './components/ui/StatusPill'

export type DashboardAppointmentRef = {
  id: string
  client_id: string
  start_time: number
}

type NoteSummary = {
  id: string
  client_id: string
}

type PlanSummary = {
  id: string
  client_id: string
  next_review_date: number | null
}

type Props = {
  greeting: string
  todayAppointments: DashboardAppointmentRef[]
  upcomingAppointments: DashboardAppointmentRef[]
  unsignedNotes: NoteSummary[]
  duePlanReviews: PlanSummary[]
  clientCount: number
  nextSession: DashboardAppointmentRef | undefined
  getClientDisplayName: (clientId: string) => string
  onOpenSchedule: () => void
  onNewClient: () => void
  onOpenClients: () => void
  onOpenAppointment: (appt: DashboardAppointmentRef) => void
  onOpenNote: (clientId: string, noteId: string) => void
  onOpenPlanReview: (planId: string, clientId: string) => void
}

function formatApptTime(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatApptDateTime(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${formatApptTime(unixSec)}`
}

export function DashboardPage({
  greeting,
  todayAppointments,
  upcomingAppointments,
  unsignedNotes,
  duePlanReviews,
  clientCount,
  nextSession,
  getClientDisplayName,
  onOpenSchedule,
  onNewClient,
  onOpenClients,
  onOpenAppointment,
  onOpenNote,
  onOpenPlanReview,
}: Props) {
  return (
    <section className="page dashboard-page">
      <PageHeader
        eyebrow="Dashboard"
        title={greeting}
        subtitle={`You have ${todayAppointments.length} ${todayAppointments.length === 1 ? 'session' : 'sessions'} today.`}
        actions={
          <>
            <button type="button" className="soft-btn dashboard-primary-btn" onClick={onOpenSchedule}>
              Open Schedule
            </button>
            <button type="button" className="soft-btn primary-btn dashboard-primary-btn" onClick={onNewClient}>
              New Client
            </button>
          </>
        }
      />

      <PageWithRail
        main={
          <>
            <div className="dashboard-metrics">
              <MetricCard label="Sessions today" value={todayAppointments.length} variant="gold" />
              <MetricCard label="Unsigned notes" value={unsignedNotes.length} variant="blue" />
              <MetricCard label="Plan reviews due" value={duePlanReviews.length} variant="lavender" />
            </div>

            <div className="grid two-col dashboard-home-grid">
              <article className="card">
                <SectionHeader
                  title="Today's sessions"
                  action={
                    <button type="button" className="soft-btn btn-ghost" onClick={onOpenSchedule}>
                      View schedule
                    </button>
                  }
                />
                {todayAppointments.length === 0 ? (
                  <EmptyState title="You're clear for today">
                    <button type="button" className="soft-btn primary-btn" onClick={onOpenSchedule}>
                      + Add session
                    </button>
                  </EmptyState>
                ) : (
                  <>
                    {nextSession ? (
                      <button
                        type="button"
                        className="dashboard-next-session"
                        onClick={() => onOpenAppointment(nextSession)}
                      >
                        <span className="dashboard-next-session-label">Next session</span>
                        <span className="dashboard-next-session-main">
                          {formatApptTime(nextSession.start_time)} –{' '}
                          {getClientDisplayName(nextSession.client_id)}
                        </span>
                      </button>
                    ) : null}
                    <ul className="simple-list compact">
                      {todayAppointments.slice(0, 5).map((appt) => (
                        <li key={appt.id} className="list-row">
                          <button type="button" className="link-btn" onClick={() => onOpenAppointment(appt)}>
                            {formatApptTime(appt.start_time)} · {getClientDisplayName(appt.client_id)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </article>

              <article className="card dashboard-caseload">
                <SectionHeader
                  title="Caseload"
                  action={
                    <button type="button" className="soft-btn btn-ghost" onClick={onOpenClients}>
                      View all
                    </button>
                  }
                />
                <span className="dashboard-caseload-num">{clientCount}</span>
                <p className="field-help">active {clientCount === 1 ? 'client' : 'clients'}</p>
                <div className="data-list">
                  <div className="data-list-row">
                    <span>Sessions today</span>
                    <StatusPill label={String(todayAppointments.length)} tone="info" />
                  </div>
                  <div className="data-list-row">
                    <span>Upcoming scheduled</span>
                    <StatusPill label={String(upcomingAppointments.length)} tone="neutral" />
                  </div>
                </div>
              </article>
            </div>

            <article className="card">
              <SectionHeader title="Needs attention" />
              {unsignedNotes.length === 0 && duePlanReviews.length === 0 ? (
                <EmptyState title="All caught up">
                  <p>No unsigned notes or treatment plan reviews due.</p>
                </EmptyState>
              ) : (
                <ul className="simple-list compact dashboard-task-list">
                  {unsignedNotes.map((note) => (
                    <li key={note.id} className="list-row dashboard-task-item">
                      <div className="dashboard-task-meta">
                        <span className="dashboard-task-client">{getClientDisplayName(note.client_id)}</span>
                        <StatusPill label="Unsigned note" tone="warning" />
                      </div>
                      <button type="button" className="soft-btn" onClick={() => onOpenNote(note.client_id, note.id)}>
                        Open note
                      </button>
                    </li>
                  ))}
                  {duePlanReviews.map((plan) => (
                    <li key={plan.id} className="list-row dashboard-task-item">
                      <div className="dashboard-task-meta">
                        <span className="dashboard-task-client">{getClientDisplayName(plan.client_id)}</span>
                        <StatusPill label="Plan review due" tone="info" />
                      </div>
                      <button
                        type="button"
                        className="soft-btn"
                        onClick={() => onOpenPlanReview(plan.id, plan.client_id)}
                      >
                        Open plan
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </>
        }
        rail={
          <RightRailCard
            title="Upcoming agenda"
            action={
              <button type="button" className="soft-btn btn-ghost" onClick={onOpenSchedule}>
                View all
              </button>
            }
          >
            {upcomingAppointments.length === 0 ? (
              <EmptyState title="Nothing scheduled">
                <p>No upcoming sessions on the calendar.</p>
              </EmptyState>
            ) : (
              <AgendaList
                items={upcomingAppointments.slice(0, 6).map((appt) => ({
                  id: appt.id,
                  title: getClientDisplayName(appt.client_id),
                  timeLabel: formatApptDateTime(appt.start_time),
                  onClick: () => onOpenAppointment(appt),
                }))}
              />
            )}
          </RightRailCard>
        }
      />
    </section>
  )
}
