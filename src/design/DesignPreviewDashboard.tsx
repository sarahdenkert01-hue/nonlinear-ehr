import './design-preview.css'

/**
 * DesignPreviewDashboard
 * -----------------------
 * Static, high-fidelity mockup of the Dashboard screen used to lock the
 * visual direction before any global refactor. ALL content is hardcoded
 * placeholder data — no backend wiring. Styles are fully scoped under
 * `.dpd-root` (see design-preview.css) so this never collides with the app.
 */

type NavTarget =
  | 'dashboard'
  | 'clients'
  | 'schedule'
  | 'insurance-billing'
  | 'clinical-compass'
  | 'forms-library'

type Props = {
  /** Optional: lets the static sidebar navigate the real app so you aren't trapped. */
  onNavigate?: (page: NavTarget) => void
  /** Optional: exit the preview back to the live dashboard. */
  onExit?: () => void
}

const NAV_ITEMS: { id: NavTarget; label: string; icon: string; badge?: string }[] = [
  { id: 'dashboard', label: 'Home', icon: 'M4 11.5 12 4l8 7.5M6 10v9h12v-9' },
  { id: 'schedule', label: 'Appointments', icon: 'M4 7h16M4 7v12h16V7M4 7l2-3h12l2 3M9 12h6' },
  { id: 'clients', label: 'Client List', icon: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20a6 6 0 0 1 12 0M16 7a3 3 0 1 1 0 6M14 14a6 6 0 0 1 8 6' },
  { id: 'clinical-compass', label: 'Messages', icon: 'M4 5h16v11H8l-4 4V5Z', badge: '5' },
  { id: 'forms-library', label: 'Resources', icon: 'M5 4h11l3 3v13H5V4ZM8 9h8M8 13h8M8 17h5' },
  { id: 'insurance-billing', label: 'Billing', icon: 'M3 7h18v10H3V7ZM3 11h18M7 15h3' },
]

const AVATAR_COLORS = ['#6c8ae4', '#e0875f', '#5bb98c', '#b97fd6', '#e0a93d', '#5fb6c4']

function initials(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function Avatar({
  name,
  index,
  size = 'md',
}: {
  name: string
  index: number
  size?: 'md' | 'sm'
}) {
  const bg = AVATAR_COLORS[index % AVATAR_COLORS.length]
  return (
    <span
      className={`dpd-avatar ${size === 'sm' ? 'dpd-avatar--sm' : ''}`}
      style={{ background: bg }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}

function NavIcon({ path }: { path: string }) {
  return (
    <svg
      className="dpd-nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  )
}

const MESSAGES = [
  { name: 'Alice Brown', time: '11:01', preview: 'Can we try breathing exercises…' },
  { name: 'Daniel Cho', time: '09:18', preview: 'Yes, I will add them to the plan.' },
  { name: 'Michael Lee', time: '09:18', preview: 'Thank you for your help today!' },
]

const REQUESTS = [
  { name: 'James Patel', time: 'Today, 15:00', type: 'Gestalt Therapy', status: 'ok' as const, label: 'Approved' },
  { name: 'Hannah Collins', time: 'Tomorrow, 18:30', type: 'CBT', status: 'pending' as const, label: 'Pending' },
  { name: 'Sara Kim', time: 'Fri, 10:00', type: 'ACT Session', status: 'declined' as const, label: 'Declined' },
]

const WEEK = [
  { d: 'Mo', n: '12' },
  { d: 'Tu', n: '13', active: true },
  { d: 'We', n: '14' },
  { d: 'Th', n: '15' },
  { d: 'Fr', n: '16' },
  { d: 'Sa', n: '17' },
  { d: 'Su', n: '18' },
]

const AGENDA = [
  { title: 'Calm & Focus Group', time: '12:30 – 13:30', group: true },
  { title: '1:1 with T. Morgan', time: '14:30 – 15:15', group: false },
  { title: '1:1 with S. Green', time: '16:30 – 17:00', group: false },
  { title: '1:1 with M. Carter', time: '18:00 – 19:00', group: false },
]

export default function DesignPreviewDashboard({ onNavigate, onExit }: Props) {
  return (
    <div className="dpd-root">
      <div className="dpd-app">
        {/* ---------- Sidebar ---------- */}
        <aside className="dpd-sidebar">
          <div className="dpd-brand">
            <span className="dpd-brand-mark" aria-hidden="true" />
            <span className="dpd-brand-name">Nonlinear</span>
          </div>

          <nav className="dpd-nav">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`dpd-nav-item ${item.id === 'dashboard' ? 'is-active' : ''}`}
                onClick={() => onNavigate?.(item.id)}
              >
                <NavIcon path={item.icon} />
                <span>{item.label}</span>
                {item.badge ? <span className="dpd-nav-badge">{item.badge}</span> : null}
              </button>
            ))}
          </nav>

          <div className="dpd-sidebar-spacer" />

          <div className="dpd-promo">
            <span className="dpd-promo-emoji" aria-hidden="true">🌿</span>
            <span className="dpd-promo-title">Join Premium</span>
            <span className="dpd-promo-sub">$9.99/m</span>
            <button type="button" className="dpd-promo-btn">
              Explore plans
            </button>
          </div>
        </aside>

        {/* ---------- Main ---------- */}
        <main className="dpd-main">
          <header className="dpd-header">
            <div>
              <h1 className="dpd-header-title">Welcome back, Emily!</h1>
              <p className="dpd-header-sub">
                Easily manage your upcoming sessions and track client progress
              </p>
            </div>
            <div className="dpd-header-actions">
              <button type="button" className="dpd-icon-btn" aria-label="Help">
                ?
              </button>
              <button type="button" className="dpd-icon-btn" aria-label="Activity">
                ◔
              </button>
            </div>
          </header>

          <section className="dpd-metrics">
            <div className="dpd-metric dpd-metric--gold">
              <span className="dpd-metric-label">Unpaid invoices</span>
              <span className="dpd-metric-value">$150</span>
              <span className="dpd-metric-chip" aria-hidden="true">▦</span>
            </div>
            <div className="dpd-metric dpd-metric--blue">
              <span className="dpd-metric-label">Account balance</span>
              <span className="dpd-metric-value">$250</span>
              <span className="dpd-metric-chip" aria-hidden="true">▦</span>
            </div>
            <div className="dpd-metric dpd-metric--lavender">
              <span className="dpd-metric-label">Pending</span>
              <span className="dpd-metric-value">$500</span>
              <span className="dpd-metric-chip" aria-hidden="true">▦</span>
            </div>
          </section>

          <section className="dpd-two-col">
            <div>
              <h2 className="dpd-section-title">Recent Messages</h2>
              <div className="dpd-msg-list">
                {MESSAGES.map((m, i) => (
                  <div key={m.name} className="dpd-msg">
                    <Avatar name={m.name} index={i} />
                    <div className="dpd-msg-body">
                      <div className="dpd-msg-top">
                        <span className="dpd-msg-name">{m.name}</span>
                        <span className="dpd-msg-time">{m.time}</span>
                      </div>
                      <p className="dpd-msg-preview">{m.preview}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h2 className="dpd-section-title">My clients</h2>
              <div className="dpd-card">
                <div className="dpd-clients-top">
                  <span className="dpd-clients-num">18</span>
                  <button type="button" className="dpd-pill-btn">
                    View all
                  </button>
                </div>
                <div className="dpd-divider" />
                <div className="dpd-clients-week">
                  <b>12</b>
                  <span>sessions this week</span>
                </div>
                <div className="dpd-avatar-stack">
                  {['Ana Vega', 'Ben Roth', 'Cara Lin'].map((n, i) => (
                    <Avatar key={n} name={n} index={i + 2} />
                  ))}
                  <span className="dpd-avatar-more">+16</span>
                </div>
              </div>
            </div>
          </section>

          <section>
            <h2 className="dpd-section-title">Session Requests</h2>
            <div className="dpd-card">
              <table className="dpd-table">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Requested Time</th>
                    <th>Type</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {REQUESTS.map((r, i) => (
                    <tr key={r.name}>
                      <td>
                        <span className="dpd-cell-client">
                          <Avatar name={r.name} index={i} size="sm" />
                          {r.name}
                        </span>
                      </td>
                      <td>{r.time}</td>
                      <td>{r.type}</td>
                      <td>
                        <span className="dpd-status-wrap">
                          <span className={`dpd-status dpd-status--${r.status}`}>{r.label}</span>
                          <span className="dpd-chevron" aria-hidden="true">▾</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </main>

        {/* ---------- Right rail ---------- */}
        <aside className="dpd-rail">
          <div className="dpd-profile">
            <div className="dpd-profile-top">⋯</div>
            <span className="dpd-profile-avatar">
              EC
              <span className="dpd-profile-dot" />
            </span>
            <p className="dpd-profile-name">Emily Carter</p>
            <span className="dpd-profile-role">Clinical Psychologist</span>
            <button type="button" className="dpd-available">
              <span className="dpd-available-dot">✓</span>
              Available ▾
            </button>
          </div>

          <div>
            <div className="dpd-rail-head">
              <span className="dpd-rail-title">My agenda</span>
              <button type="button" className="dpd-rail-link">
                View all
              </button>
            </div>
            <div className="dpd-week">
              {WEEK.map((w) => (
                <div key={w.d} className={`dpd-week-day ${w.active ? 'is-active' : ''}`}>
                  <span>{w.d}</span>
                  <b>{w.n}</b>
                </div>
              ))}
            </div>
            <div className="dpd-agenda">
              {AGENDA.map((a, i) => (
                <div key={a.title} className="dpd-agenda-item">
                  <span className="dpd-agenda-icon" aria-hidden="true">
                    {a.group ? '👥' : '👤'}
                  </span>
                  <div className="dpd-agenda-body">
                    <div className="dpd-agenda-title">{a.title}</div>
                    <div className="dpd-agenda-time">{a.time}</div>
                  </div>
                  <div className="dpd-agenda-avatars">
                    {a.group ? (
                      <>
                        <Avatar name="Group A" index={i} size="sm" />
                        <Avatar name="Group B" index={i + 1} size="sm" />
                      </>
                    ) : (
                      <Avatar name={a.title.replace('1:1 with ', '')} index={i + 3} size="sm" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button type="button" className="dpd-all-events">
            All upcoming events
          </button>
        </aside>
      </div>

      {onExit ? (
        <button type="button" className="dpd-exit" onClick={onExit}>
          Exit design preview
        </button>
      ) : null}
    </div>
  )
}
