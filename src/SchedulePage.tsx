import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { AgendaList } from './components/ui/AgendaList'
import { EmptyState } from './components/ui/EmptyState'
import { PageWithRail } from './components/ui/PageWithRail'
import { RightRailCard } from './components/ui/RightRailCard'

type Client = {
  id: string
  full_name: string
}

export type AppointmentTag = {
  id: string
  name: string
  color_hex: string
  created_at: number
}

export type Appointment = {
  id: string
  client_id: string
  title: string
  appointment_type: string
  start_time: number
  end_time: number
  location: string
  status: string
  color_tag: string
  memo: string
  created_at: number
  updated_at: number
  deleted_at: number | null
}

type Props = {
  clients: Client[]
  setStatus: (s: string) => void
  onAfterCreateSessionNote: (noteId: string, clientId: string) => Promise<void>
  /** When set, the list is scoped to this client and the client filter is hidden. */
  lockedClientId?: string | null
  /** Compact chrome for embedding inside Client Chart. */
  embedded?: boolean
  /** Primary schedule workflow: open appointment detail / session flow. */
  onOpenAppointmentDetail?: (appointment: Appointment) => void
}

function startOfWeekMonday(d: Date): Date {
  const c = new Date(d)
  const day = c.getDay()
  const diff = day === 0 ? -6 : 1 - day
  c.setDate(c.getDate() + diff)
  c.setHours(0, 0, 0, 0)
  return c
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

function startOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function addMonths(d: Date, n: number): Date {
  const x = new Date(d)
  x.setMonth(x.getMonth() + n)
  return x
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function formatMonthTitle(d: Date): string {
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

function formatDayTitle(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

type CalendarView = 'month' | 'week' | 'day'

function toDatetimeLocalValue(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatRangeLabel(from: Date, to: Date): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  return `${from.toLocaleDateString(undefined, opts)} – ${addDays(to, -1).toLocaleDateString(undefined, { ...opts, year: 'numeric' })}`
}

function formatTimeShort(a: Appointment): string {
  return new Date(a.start_time * 1000).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })
}

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'no_show', label: 'No-show' },
]

const CAL_WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

const DAY_TIMELINE_HOURS = Array.from({ length: 16 }, (_, i) => i + 6)

export function SchedulePage({
  clients,
  setStatus,
  lockedClientId = null,
  embedded = false,
  onOpenAppointmentDetail,
}: Props) {
  const [calendarView, setCalendarView] = useState<CalendarView>('week')
  const [selectedDate, setSelectedDate] = useState(() => startOfDay(new Date()))
  const [tags, setTags] = useState<AppointmentTag[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [filterClientId, setFilterClientId] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterTagId, setFilterTagId] = useState('')
  const [includeDeleted, setIncludeDeleted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [modal, setModal] = useState<null | { mode: 'create' | 'edit'; appt: Appointment }>(null)
  const [tagModal, setTagModal] = useState<null | { mode: 'create' | 'edit'; tag: AppointmentTag | null }>(
    null,
  )
  const [tagsOpen, setTagsOpen] = useState(false)
  const [justCreatedAppointmentId, setJustCreatedAppointmentId] = useState<string | null>(null)
  const [modalClosing, setModalClosing] = useState(false)
  const [saveToast, setSaveToast] = useState<string | null>(null)

  const queryRange = useMemo(() => {
    const d = startOfDay(selectedDate)
    if (calendarView === 'day') {
      const from = new Date(d)
      const to = addDays(from, 1)
      return {
        from,
        to,
        fromTs: Math.floor(from.getTime() / 1000),
        toTs: Math.floor(to.getTime() / 1000),
      }
    }
    if (calendarView === 'week') {
      const from = startOfWeekMonday(d)
      const to = addDays(from, 7)
      return {
        from,
        to,
        fromTs: Math.floor(from.getTime() / 1000),
        toTs: Math.floor(to.getTime() / 1000),
      }
    }
    const from = new Date(d.getFullYear(), d.getMonth(), 1)
    const to = new Date(d.getFullYear(), d.getMonth() + 1, 1)
    return {
      from,
      to,
      fromTs: Math.floor(from.getTime() / 1000),
      toTs: Math.floor(to.getTime() / 1000),
    }
  }, [calendarView, selectedDate])

  const loadTags = useCallback(async () => {
    try {
      const list = await invoke<AppointmentTag[]>('list_appointment_tags')
      setTags(list)
    } catch (e) {
      console.error('loadTags failed', e)
      setStatus(`Failed to load tags: ${String(e)}`)
    }
  }, [setStatus])

  const loadAppointments = useCallback(async () => {
    setLoading(true)
    try {
      const clientIdFilter =
        (lockedClientId && lockedClientId.trim()) || filterClientId || null
      const list = await invoke<Appointment[]>('list_appointments', {
        filters: {
          fromTs: queryRange.fromTs,
          toTs: queryRange.toTs,
          clientId: clientIdFilter,
          status: filterStatus || null,
          tagId: filterTagId || null,
          includeDeleted,
        },
      })
      setAppointments(list)
    } catch (e) {
      console.error('loadAppointments failed', e)
      setStatus(`Failed to load appointments: ${String(e)}`)
      setAppointments([])
    } finally {
      setLoading(false)
    }
  }, [
    queryRange.fromTs,
    queryRange.toTs,
    lockedClientId,
    filterClientId,
    filterStatus,
    filterTagId,
    includeDeleted,
    setStatus,
  ])

  useEffect(() => {
    startTransition(() => {
      void loadTags()
    })
  }, [loadTags])

  useEffect(() => {
    startTransition(() => {
      void loadAppointments()
    })
  }, [loadAppointments])

  const tagById = useMemo(() => {
    const m = new Map<string, AppointmentTag>()
    for (const t of tags) m.set(t.id, t)
    return m
  }, [tags])

  const clientById = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of clients) m.set(c.id, c.full_name)
    return m
  }, [clients])

  const byDay = useMemo(() => {
    const map = new Map<string, Appointment[]>()
    let d = new Date(queryRange.from)
    d.setHours(0, 0, 0, 0)
    const end = new Date(queryRange.to)
    while (d < end) {
      map.set(dateKey(d), [])
      d = addDays(d, 1)
    }
    for (const a of appointments) {
      const s = new Date(a.start_time * 1000)
      const key = dateKey(s)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(a)
    }
    for (const arr of map.values()) {
      arr.sort((x, y) => x.start_time - y.start_time)
    }
    return map
  }, [appointments, queryRange.from, queryRange.to])

  const navLabel = useMemo(() => {
    if (calendarView === 'day') return formatDayTitle(selectedDate)
    if (calendarView === 'week')
      return formatRangeLabel(queryRange.from, queryRange.to)
    return formatMonthTitle(selectedDate)
  }, [calendarView, queryRange.from, queryRange.to, selectedDate])

  const monthGridCells = useMemo(() => {
    if (calendarView !== 'month') return null
    const monthStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
    const gridStart = startOfWeekMonday(monthStart)
    const cells: Date[] = []
    for (let i = 0; i < 42; i++) {
      cells.push(addDays(gridStart, i))
    }
    return { cells, monthStart }
  }, [calendarView, selectedDate])

  const shiftCalendarNav = (dir: -1 | 1) => {
    setSelectedDate((prev) => {
      const d = startOfDay(prev)
      if (calendarView === 'week') return addDays(d, dir * 7)
      if (calendarView === 'day') return addDays(d, dir)
      return addMonths(d, dir)
    })
  }

  const goToToday = () => {
    setSelectedDate(startOfDay(new Date()))
  }

  const todayNavDisabled = useMemo(() => {
    const now = startOfDay(new Date())
    const cur = startOfDay(selectedDate)
    if (calendarView === 'month') {
      return cur.getFullYear() === now.getFullYear() && cur.getMonth() === now.getMonth()
    }
    return isSameCalendarDay(cur, now)
  }, [calendarView, selectedDate])

  const openCreateForDay = (day: Date, hour = 9) => {
    const start = new Date(day)
    start.setHours(hour, 0, 0, 0)
    const endAt = new Date(start)
    endAt.setHours(start.getHours() + 1)
    const startSec = Math.floor(start.getTime() / 1000)
    const endSec = Math.floor(endAt.getTime() / 1000)
    const defaultClient = lockedClientId?.trim() || clients[0]?.id || ''
    const defaultClientName = clients.find((c) => c.id === defaultClient)?.full_name?.trim() || 'Client'
    setModalClosing(false)
    setModal({
      mode: 'create',
      appt: {
        id: '',
        client_id: defaultClient,
        title: `Session with ${defaultClientName}`,
        appointment_type: '',
        start_time: startSec,
        end_time: endSec,
        location: '',
        status: 'scheduled',
        color_tag: '',
        memo: '',
        created_at: startSec,
        updated_at: startSec,
        deleted_at: null,
      },
    })
  }

  const openCreate = () => {
    const start = Math.floor(Date.now() / 1000)
    const end = start + 3600
    const defaultClient = lockedClientId?.trim() || clients[0]?.id || ''
    const defaultClientName = clients.find((c) => c.id === defaultClient)?.full_name?.trim() || 'Client'
    setModalClosing(false)
    setModal({
      mode: 'create',
      appt: {
        id: '',
        client_id: defaultClient,
        title: `Session with ${defaultClientName}`,
        appointment_type: '',
        start_time: start,
        end_time: end,
        location: '',
        status: 'scheduled',
        color_tag: '',
        memo: '',
        created_at: start,
        updated_at: start,
        deleted_at: null,
      },
    })
  }

  const openSessionFromAppointment = (a: Appointment) => {
    if (onOpenAppointmentDetail) {
      onOpenAppointmentDetail(a)
    } else {
      setModalClosing(false)
      setModal({ mode: 'edit', appt: a })
    }
  }

  const closeModalSmooth = useCallback(() => {
    if (!modal || modalClosing) return
    setModalClosing(true)
    window.setTimeout(() => {
      setModal(null)
      setModalClosing(false)
    }, 140)
  }, [modal, modalClosing])

  const saveAppointment = async (draft: Appointment) => {
    try {
      if (modal?.mode === 'create') {
        const created = await invoke<Appointment>('create_appointment', {
          payload: {
            clientId: draft.client_id,
            title: draft.title,
            appointmentType: draft.appointment_type,
            startTime: draft.start_time,
            endTime: draft.end_time,
            location: draft.location,
            status: draft.status,
            colorTag: draft.color_tag,
            memo: draft.memo,
          },
        })
        setAppointments((prev) => {
          const withoutOld = prev.filter((a) => a.id !== created.id)
          return [...withoutOld, created]
        })
        setJustCreatedAppointmentId(created.id)
        window.setTimeout(() => setJustCreatedAppointmentId((id) => (id === created.id ? null : id)), 1400)
        setSaveToast('Appointment saved')
        window.setTimeout(() => setSaveToast(null), 1400)
        setStatus('Appointment created.')
      } else {
        const updated = await invoke<Appointment>('update_appointment', {
          payload: {
            id: draft.id,
            clientId: draft.client_id,
            title: draft.title,
            appointmentType: draft.appointment_type,
            startTime: draft.start_time,
            endTime: draft.end_time,
            location: draft.location,
            status: draft.status,
            colorTag: draft.color_tag,
            memo: draft.memo,
          },
        })
        setAppointments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
        setSaveToast('Appointment updated')
        window.setTimeout(() => setSaveToast(null), 1400)
        setStatus('Appointment updated.')
      }
      closeModalSmooth()
      startTransition(() => {
        void loadAppointments()
      })
    } catch (e) {
      console.error('saveAppointment failed', e)
      setStatus(`Save failed: ${String(e)}`)
    }
  }

  const saveTag = async (name: string, colorHex: string, id?: string) => {
    try {
      if (id) {
        await invoke('update_appointment_tag', {
          payload: { id, name, colorHex },
        })
        setStatus('Tag updated.')
      } else {
        await invoke('create_appointment_tag', { payload: { name, colorHex } })
        setStatus('Tag created.')
      }
      setTagModal(null)
      await loadTags()
    } catch (e) {
      console.error('saveTag failed', e)
      setStatus(`Tag save failed: ${String(e)}`)
    }
  }

  const deleteTag = async (id: string) => {
    try {
      await invoke('delete_appointment_tag', { tag_id: id })
      setStatus('Tag deleted.')
      if (filterTagId === id) setFilterTagId('')
      await loadTags()
    } catch (e) {
      console.error('deleteTag failed', e)
      setStatus(`Tag delete failed: ${String(e)}`)
    }
  }

  const modalDateLabel = useMemo(() => {
    if (!modal) return ''
    return new Date(modal.appt.start_time * 1000).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    })
  }, [modal])

  const todayStartTs = Math.floor(startOfDay(new Date()).getTime() / 1000)

  const railAppointments = useMemo(() => {
    return appointments
      .filter((a) => a.deleted_at == null && a.start_time >= todayStartTs)
      .sort((a, b) => a.start_time - b.start_time)
      .slice(0, 8)
  }, [appointments, todayStartTs])

  const formatRailTime = (appt: Appointment) => {
    const d = new Date(appt.start_time * 1000)
    const isToday = isSameCalendarDay(d, new Date())
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    if (isToday) return `Today · ${time}`
    return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${time}`
  }

  const calendarBody = (
    <>
      {!embedded && tagsOpen ? (
        <article className="card schedule-tags-panel">
          <h2>Color tags</h2>
          <p className="field-help">Reusable labels for appointments. Each tag has a display color.</p>
          <ul className="schedule-tag-list">
            {tags.map((t) => (
              <li key={t.id} className="schedule-tag-row">
                <span
                  className="schedule-color-dot"
                  style={{ background: t.color_hex }}
                  title={t.color_hex}
                />
                <span>{t.name}</span>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setTagModal({ mode: 'edit', tag: t })}
                >
                  Edit
                </button>
                <button type="button" className="link-btn danger-text" onClick={() => void deleteTag(t.id)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="soft-btn" onClick={() => setTagModal({ mode: 'create', tag: null })}>
            New tag
          </button>
        </article>
      ) : null}

      {loading ? <p className="field-help">Loading…</p> : null}

      {calendarView === 'month' && monthGridCells ? (
        <div className="schedule-month-wrap">
          <div className="schedule-month-weekdays" role="row">
            {CAL_WEEKDAY_LABELS.map((w) => (
              <div key={w} className="schedule-month-weekday" role="columnheader">
                {w}
              </div>
            ))}
          </div>
          <div className="schedule-month-grid" role="grid">
            {monthGridCells.cells.map((cellDate, idx) => {
              const key = dateKey(cellDate)
              const inMonth = cellDate.getMonth() === monthGridCells.monthStart.getMonth()
              const list = byDay.get(key) ?? []
              const activeList = list.filter((a) => a.deleted_at == null)
              const indicators = activeList.slice(0, 2)
              const moreCount = Math.max(0, activeList.length - indicators.length)
              const isToday = isSameCalendarDay(cellDate, new Date())
              return (
                <div
                  key={`${key}-${idx}`}
                  role="button"
                  tabIndex={0}
                  className={`schedule-month-cell${inMonth ? '' : ' is-other-month'}${isToday ? ' is-today' : ''}`}
                  onClick={() => {
                    setSelectedDate(startOfDay(cellDate))
                    setCalendarView('day')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedDate(startOfDay(cellDate))
                      setCalendarView('day')
                    }
                  }}
                >
                  <div className="schedule-month-cell-top">
                    <span className="schedule-month-day-num">
                      {cellDate.getDate()}
                      {isToday ? <span className="schedule-month-today-pill">Today</span> : null}
                    </span>
                    <button
                      type="button"
                      className="schedule-month-new-btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        openCreateForDay(cellDate, 9)
                      }}
                      aria-label={`New appointment for ${cellDate.toLocaleDateString()}`}
                    >
                      <span className="schedule-month-new-btn-icon">+</span>
                      <span className="schedule-month-new-btn-text">New</span>
                    </button>
                  </div>
                  {activeList.length > 0 ? (
                    <span className="schedule-month-dots" aria-label={`${activeList.length} appointments`}>
                      {indicators.map((appt) => {
                        const dotColor = appt.color_tag
                          ? (tagById.get(appt.color_tag)?.color_hex ?? 'var(--text-muted, #7a8288)')
                          : 'var(--text-muted, #7a8288)'
                        const clientName = clientById.get(appt.client_id) ?? 'Client'
                        return (
                          <button
                            key={appt.id}
                            type="button"
                            className={`schedule-month-session-pill${justCreatedAppointmentId === appt.id ? ' is-new' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              openSessionFromAppointment(appt)
                            }}
                          >
                            <span className="schedule-month-dot" style={{ background: dotColor }} />
                            <span className="schedule-month-session-pill-text">
                              {formatTimeShort(appt)} – {clientName}
                            </span>
                          </button>
                        )
                      })}
                      {moreCount > 0 ? <span className="schedule-month-dot-more">+{moreCount}</span> : null}
                    </span>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {calendarView === 'week' ? (
        <div className="schedule-week-grid">
          {Array.from({ length: 7 }, (_, i) => {
            const day = addDays(queryRange.from, i)
            const key = dateKey(day)
            const dayAppts = byDay.get(key) ?? []
            return (
              <div key={key} className="schedule-day-column">
                <div className="schedule-day-head">
                  <span className="schedule-day-name">
                    {day.toLocaleDateString(undefined, { weekday: 'short' })}
                  </span>
                  <span className="schedule-day-date">{day.getDate()}</span>
                </div>
                <div
                  className="schedule-day-body schedule-day-body--interactive"
                  tabIndex={0}
                  role="group"
                  aria-label={`Appointments ${key}`}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openCreateForDay(day, 9)
                    }
                  }}
                  onClick={(e) => {
                    const el = e.target as HTMLElement
                    if (el.closest('.schedule-session-block')) return
                    openCreateForDay(day, 9)
                  }}
                >
                  {dayAppts.length === 0 ? (
                    <p className="schedule-empty-day muted">—</p>
                  ) : (
                    dayAppts.map((a) => {
                      const tag = a.color_tag ? tagById.get(a.color_tag) : undefined
                      const archived = a.deleted_at != null
                      return (
                        <button
                          key={a.id}
                          type="button"
                          className={`schedule-session-block schedule-session-block--compact ${archived ? 'schedule-appt-archived' : ''}`}
                          onClick={(ev) => {
                            ev.stopPropagation()
                            openSessionFromAppointment(a)
                          }}
                        >
                          <span
                            className="schedule-session-block__swatch"
                            style={{ background: tag?.color_hex ?? 'var(--border)' }}
                            title={tag?.name ?? 'No tag'}
                            aria-hidden="true"
                          />
                          <span className="schedule-session-block__text">
                            <span className="schedule-session-block__time">{formatTimeShort(a)}</span>
                            <span className="schedule-session-block__client">
                              {clientById.get(a.client_id) ?? 'Client'}
                            </span>
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : null}

      {calendarView === 'day' ? (
        <div className="schedule-day-view">
          <div className="schedule-day-timeline" role="list">
            {DAY_TIMELINE_HOURS.map((h) => {
              const dayStart = startOfDay(selectedDate)
              const dayKeyLocal = dateKey(dayStart)
              const dayList = byDay.get(dayKeyLocal) ?? []
              const hourAppts = dayList.filter((a) => {
                const hr = new Date(a.start_time * 1000).getHours()
                return hr === h
              })
              return (
                <div key={h} className="schedule-day-hour-row" role="listitem">
                  <button
                    type="button"
                    className="schedule-day-hour-slot"
                    onClick={() => openCreateForDay(dayStart, h)}
                  >
                    {new Date(2000, 0, 1, h, 0, 0).toLocaleTimeString(undefined, {
                      hour: 'numeric',
                    })}
                  </button>
                  <div
                    className="schedule-day-hour-sessions"
                    role="presentation"
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('.schedule-session-block')) return
                      openCreateForDay(dayStart, h)
                    }}
                  >
                    {hourAppts.map((a) => {
                      const tag = a.color_tag ? tagById.get(a.color_tag) : undefined
                      const archived = a.deleted_at != null
                      return (
                        <button
                          key={a.id}
                          type="button"
                          className={`schedule-session-block schedule-session-block--compact ${archived ? 'schedule-appt-archived' : ''}`}
                          onClick={() => openSessionFromAppointment(a)}
                        >
                          <span
                            className="schedule-session-block__swatch"
                            style={{ background: tag?.color_hex ?? 'var(--border)' }}
                            title={tag?.name ?? 'No tag'}
                            aria-hidden="true"
                          />
                          <span className="schedule-session-block__text">
                            <span className="schedule-session-block__time">{formatTimeShort(a)}</span>
                            <span className="schedule-session-block__client">
                              {clientById.get(a.client_id) ?? 'Client'}
                            </span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </>
  )

  return (
    <section className={`page schedule-page${embedded ? ' schedule-page--embedded' : ''}`}>
      <div className="schedule-toolbar card">
        <div className="schedule-calendar-header">
          <div className="schedule-calendar-header__title">
            {!embedded ? (
              <>
                <img src="/icons/schedule.png" alt="" className="page-title-icon" />
                <h1>Schedule</h1>
              </>
            ) : (
              <h2 className="client-chart-tab-heading">Schedule</h2>
            )}
          </div>
          <div className="schedule-view-toggle" role="group" aria-label="Calendar view">
            <button
              type="button"
              className={`schedule-view-toggle-btn ${calendarView === 'month' ? 'is-active' : ''}`}
              onClick={() => setCalendarView('month')}
            >
              Month
            </button>
            <button
              type="button"
              className={`schedule-view-toggle-btn ${calendarView === 'week' ? 'is-active' : ''}`}
              onClick={() => setCalendarView('week')}
            >
              Week
            </button>
            <button
              type="button"
              className={`schedule-view-toggle-btn ${calendarView === 'day' ? 'is-active' : ''}`}
              onClick={() => setCalendarView('day')}
            >
              Day
            </button>
          </div>
          <div className="schedule-calendar-nav">
            <button
              type="button"
              className="soft-btn schedule-calendar-nav-arrow"
              aria-label="Previous period"
              onClick={() => shiftCalendarNav(-1)}
            >
              ←
            </button>
            <span className="schedule-calendar-nav-label">{navLabel}</span>
            <button
              type="button"
              className="soft-btn schedule-calendar-nav-arrow"
              aria-label="Next period"
              onClick={() => shiftCalendarNav(1)}
            >
              →
            </button>
            <button type="button" className="soft-btn" onClick={goToToday} disabled={todayNavDisabled}>
              Today
            </button>
          </div>
        </div>
        {!embedded ? (
          <p className="page-intro schedule-page-intro">
            Appointments for your practice — color tags help you scan the week at a glance.
          </p>
        ) : null}
        <div className="schedule-filters">
          {lockedClientId ? (
            <span className="schedule-filter schedule-filter-locked muted">
              Client filter locked to chart
            </span>
          ) : (
            <label className="schedule-filter">
              <span>Client</span>
              <select
                value={filterClientId}
                onChange={(e) => setFilterClientId(e.target.value)}
                className="schedule-select"
              >
                <option value="">All clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="schedule-filter">
            <span>Status</span>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="schedule-select"
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value || 'any'} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="schedule-filter">
            <span>Tag</span>
            <select
              value={filterTagId}
              onChange={(e) => setFilterTagId(e.target.value)}
              className="schedule-select"
            >
              <option value="">Any tag</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="schedule-filter schedule-filter-check">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => setIncludeDeleted(e.target.checked)}
            />
            <span>Show archived</span>
          </label>
        </div>
        <div className="schedule-toolbar-actions">
          {!embedded ? (
            <button type="button" className="soft-btn" onClick={() => setTagsOpen((o) => !o)}>
              {tagsOpen ? 'Hide' : 'Manage'} tags
            </button>
          ) : null}
          <button type="button" className="soft-btn primary-btn" onClick={() => openCreate()}>
            New appointment
          </button>
        </div>
      </div>

      {!embedded ? (
        <PageWithRail
          className="schedule-page-with-rail"
          main={calendarBody}
          rail={
            <RightRailCard title="Today's agenda">
              {railAppointments.length === 0 ? (
                <EmptyState title="Nothing on the calendar">
                  <p>No sessions from today onward in this view.</p>
                </EmptyState>
              ) : (
                <AgendaList
                  items={railAppointments.map((appt) => ({
                    id: appt.id,
                    title: clientById.get(appt.client_id) ?? 'Client',
                    timeLabel: formatRailTime(appt),
                    onClick: () => openSessionFromAppointment(appt),
                  }))}
                />
              )}
            </RightRailCard>
          }
        />
      ) : (
        calendarBody
      )}

      {modal ? (
        <div
          className={`modal-overlay schedule-modal-overlay${modalClosing ? ' is-closing' : ''}`}
          role="presentation"
        >
          <section
            className={`modal-card schedule-modal${modalClosing ? ' is-closing' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label="Appointment"
          >
            <h2>{modal.mode === 'create' ? 'New appointment' : 'Edit appointment'}</h2>
            <p className="schedule-modal-date">{modalDateLabel}</p>
            <AppointmentForm
              key={modal.mode === 'create' ? 'new' : modal.appt.id}
              clients={clients}
              tags={tags}
              draft={modal.appt}
              onCancel={closeModalSmooth}
              onSave={(d) => void saveAppointment(d)}
            />
          </section>
        </div>
      ) : null}

      {saveToast ? <div className="schedule-save-toast">{saveToast}</div> : null}

      {tagModal ? (
        <div className="modal-overlay" role="presentation">
          <section className="modal-card schedule-modal" role="dialog" aria-modal="true" aria-label="Tag">
            <h2>{tagModal.mode === 'create' ? 'New tag' : 'Edit tag'}</h2>
            <TagForm
              initial={tagModal.tag}
              onCancel={() => setTagModal(null)}
              onSave={(name, hex, id) => void saveTag(name, hex, id)}
            />
          </section>
        </div>
      ) : null}
    </section>
  )
}

function AppointmentForm({
  clients,
  tags,
  draft,
  onCancel,
  onSave,
}: {
  clients: Client[]
  tags: AppointmentTag[]
  draft: Appointment
  onCancel: () => void
  onSave: (d: Appointment) => void
}) {
  const [form, setForm] = useState<Appointment>(draft)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const clientSelectRef = useRef<HTMLSelectElement | null>(null)
  const clientNameById = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of clients) m.set(c.id, c.full_name)
    return m
  }, [clients])

  useEffect(() => {
    clientSelectRef.current?.focus()
  }, [])

  const autoTitleForClient = useCallback(
    (clientId: string) => {
      const name = clientNameById.get(clientId)?.trim()
      return `Session with ${name || 'Client'}`
    },
    [clientNameById],
  )

  const updateClient = (clientId: string) => {
    setForm((f) => {
      const nextTitle =
        f.title.trim() === '' || f.title.startsWith('Session with ')
          ? autoTitleForClient(clientId)
          : f.title
      return { ...f, client_id: clientId, title: nextTitle }
    })
  }

  return (
    <div className="schedule-form grid">
      <label className="field">
        <span>Client</span>
        <select
          ref={clientSelectRef}
          value={form.client_id}
          onChange={(e) => updateClient(e.target.value)}
          className="schedule-select"
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.full_name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Start</span>
        <input
          type="datetime-local"
          value={toDatetimeLocalValue(form.start_time)}
          onChange={(e) =>
            setForm((f) => ({
              ...f,
              start_time: Math.floor(new Date(e.target.value).getTime() / 1000),
            }))
          }
        />
      </label>
      <label className="field">
        <span>End</span>
        <input
          type="datetime-local"
          value={toDatetimeLocalValue(form.end_time)}
          onChange={(e) =>
            setForm((f) => ({
              ...f,
              end_time: Math.floor(new Date(e.target.value).getTime() / 1000),
            }))
          }
        />
      </label>
      <label className="field full-width">
        <span>Memo</span>
        <textarea rows={3} value={form.memo} onChange={(e) => setForm((f) => ({ ...f, memo: e.target.value }))} />
      </label>
      <div className="full-width">
        <button type="button" className="link-btn schedule-details-toggle" onClick={() => setDetailsOpen((v) => !v)}>
          {detailsOpen ? 'Hide details' : '+ Add details'}
        </button>
      </div>
      {detailsOpen ? (
        <>
          <label className="field">
            <span>Title</span>
            <input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </label>
          <label className="field">
            <span>Type</span>
            <input
              value={form.appointment_type}
              onChange={(e) => setForm((f) => ({ ...f, appointment_type: e.target.value }))}
            />
          </label>
          <label className="field">
            <span>Location</span>
            <input
              value={form.location}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
            />
          </label>
          <label className="field">
            <span>Color tag</span>
            <select
              value={form.color_tag}
              onChange={(e) => setForm((f) => ({ ...f, color_tag: e.target.value }))}
              className="schedule-select"
            >
              <option value="">None</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      <div className="button-row full-width">
        <button type="button" className="soft-btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="soft-btn primary-btn schedule-save-btn"
          onClick={() => onSave({ ...form, id: draft.id })}
        >
          Save
        </button>
      </div>
    </div>
  )
}

function TagForm({
  initial,
  onCancel,
  onSave,
}: {
  initial: AppointmentTag | null
  onCancel: () => void
  onSave: (name: string, hex: string, id?: string) => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [hex, setHex] = useState(initial?.color_hex ?? '#5B8FA8')

  return (
    <div className="schedule-form grid">
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Color</span>
        <input type="color" value={hex.length === 7 ? hex : '#5B8FA8'} onChange={(e) => setHex(e.target.value)} />
        <input className="schedule-hex-input" value={hex} onChange={(e) => setHex(e.target.value)} placeholder="#RRGGBB" />
      </label>
      <div className="button-row full-width">
        <button type="button" className="soft-btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="soft-btn primary-btn"
          onClick={() => onSave(name.trim(), hex.trim(), initial?.id)}
        >
          Save
        </button>
      </div>
    </div>
  )
}
