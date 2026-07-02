import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import './App.css'
import './notes-mock.css'
import { DashboardPage } from './DashboardPage'
import dashboardIcon from './assets/icons/dashboard.png'
import clientsIcon from './assets/icons/clients.png'
import scheduleIcon from './assets/icons/schedule.png'
import clinicalCompassIcon from './assets/icons/clinical-compass.png'
import settingsIcon from './assets/icons/settings.png'
import notesIcon from './assets/icons/notes.png'
import treatmentPlanIcon from './assets/icons/treatment-plan.png'
import { TreatmentPlanPage } from './TreatmentPlanPage'
import { ClientSummaryPage } from './ClientSummaryPage'
import { ClinicalCompassPanel } from './ClinicalCompassPanel'
import { NotesContextSidebar, type NotesBillingInfo } from './NotesContextSidebar'
import { NotesLinkAppointmentModal } from './NotesLinkAppointmentModal'
import {
  NotesBillingModal,
  type AppointmentBillingSnapshot,
} from './NotesBillingModal'
import { InsuranceBillingPage } from './InsuranceBillingPage'
import { BillingIntegrationsSettings } from './BillingIntegrationsSettings'
import {
  AppointmentBillingPicker,
  type AppointmentBillingAction,
} from './AppointmentBillingPicker'
import { ClinicalCompassPage } from './ClinicalCompassPage'
import { ClientFormsPage } from './ClientFormsPage'
import { FormsLibraryPage } from './FormsLibraryPage'
import { PracticeAppearanceSettings } from './PracticeAppearanceSettings'
import { SchedulePage, type Appointment as ScheduleAppointment } from './SchedulePage'
import { TherapistSignatureModal } from './TherapistSignatureModal'
import {
  clearTherapistSignatureFromStorage,
  loadTherapistSignatureFromStorage,
  saveTherapistSignatureToStorage,
  signatureFontFamily,
  type TherapistSignature,
} from './therapistSignatureStorage'
import {
  LocalAISetupManager,
  type LocalAiStatusPayload,
} from './LocalAISetupManager'
import {
  smartNotesFailureUserMessage,
  translateSmartNotesTechnicalError,
} from './smartNotesSetup'
import { CLINICAL_COMPASS_TOPICS } from './clinicalCompassKnowledge'
import {
  NOTE_STYLES,
  buildFormattedNoteText,
  getDiffFieldsForFormat,
  getFormatFieldDefinitions,
  hasMeaningfulSections,
  initialSectionFields,
  isFreeformFormat,
  isNoteSaveBlocked,
  normalizeNoteStyle,
  parseNoteSections,
  resolveSectionsForDiff,
  sectionsToSoapColumns,
  soapColumnsToSections,
  type NoteStyle,
} from './noteFormat'

type PageKey =
  | 'dashboard'
  | 'clients'
  | 'client-chart'
  | 'schedule'
  | 'appointment-detail'
  | 'session'
  | 'clinical-compass'
  | 'forms-library'
  | 'insurance-billing'
  | 'settings'

type ToolboxTool = {
  id: string
  label: string
  icon: string
  iconPath: string
  page?: PageKey
}

type ToolboxSection = {
  id: string
  label: string
  tools: ToolboxTool[]
}

type ChartTabId =
  | 'overview'
  | 'sessions'
  | 'care'
  | 'documents'
  | 'billing'
  | 'admin'

type NotesSectionId = 'all' | 'drafts' | 'history'

type CareSubTab = 'plan' | 'timeline' | 'compass'

type ChartTab = {
  id: ChartTabId
  label: string
  iconPath?: string
}

type Client = {
  id: string
  name: string
  full_name: string
  preferred_name: string | null
  pronouns: string | null
  date_of_birth: string | null
  contact_info: string | null
  notes: string | null
  created_at: number
  updated_at: number
}

type GlobalSearchHit = {
  kind: string
  id: string
  client_id: string
  title: string
  snippet: string
  source_type: string
  updated_at: number | null
  plan_id: string | null
}

const GLOBAL_SEARCH_GROUP_ORDER = [
  'client',
  'intake',
  'note',
  'treatment_plan',
  'goal',
  'objective',
  'intervention',
  'compass',
] as const

function formatSearchDate(ts: number | null): string {
  if (ts == null || ts <= 0) return ''
  return new Date(ts * 1000).toLocaleDateString()
}

function truncateSearchSnippet(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

function NotesCollapsibleIconHistory() {
  return (
    <svg className="notes-collapsible-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 8v4l2.5 1.5M21 12a9 9 0 11-9-9v3"
      />
    </svg>
  )
}

function NotesCollapsibleIconDebug() {
  return (
    <svg className="notes-collapsible-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8 9l2 2-2 2m8-4l-2 2 2 2M10 21h4"
      />
    </svg>
  )
}

type SessionNote = {
  id: string
  client_id: string
  brain_dump: string
  generated_soap_text: string
  note_format: string
  extracted_data_json: string
  note_style?: string
  custom_style_instructions?: string
  progress_summary?: string
  next_session_focus?: string
  subjective: string
  objective: string
  assessment: string
  plan: string
  linked_goal_ids_json?: string
  linked_objective_ids_json?: string
  treatment_plan_addressed?: string
  signed_at: number | null
  created_at: number
  updated_at: number
  appointment_id?: string | null
}

type PlanLinkGoal = {
  id: string
  plan_id: string
  plan_title: string
  title: string
}

type PlanLinkObjective = {
  id: string
  goal_id: string
  plan_id: string
  plan_title: string
  goal_title: string
  title: string
}

type PlanLinkTargets = {
  goals: PlanLinkGoal[]
  objectives: PlanLinkObjective[]
}

type RecentNoteSummary = {
  id: string
  client_id: string
  note_format: string
  progress_summary: string
  next_session_focus: string
  signed_at: number | null
  updated_at: number
}

type GeneratedSoap = {
  system_prompt: string
  generation_source: string
  note_format: string
  extracted_data_json: string
  subjective: string
  objective: string
  assessment: string
  plan: string
  full_text: string
  progress_summary: string
  next_session_focus: string
}

type LocalTranscription = {
  transcript_text: string
  engine: string
  source: string
}

type ExtractedClinicalData = {
  symptoms: string[]
  stressors: string[]
  interventions_used: string[]
  functional_impact: string[]
  progress_indicators: string[]
  relational_patterns?: string[]
  cognitive_patterns?: string[]
  developmental_origins?: string[]
  clinical_concepts_discussed?: string[]
}

type SoapVersion = {
  id: string
  note_id: string
  generated_soap_text: string
  subjective: string
  objective: string
  assessment: string
  plan: string
  source_action: string
  is_current: boolean
  created_at: number
  note_format?: string | null
  extracted_data_json?: string | null
  next_session_focus?: string | null
}

type AuditLog = {
  id: string
  entity_type: string
  action: string
  entity_id: string
  details: string
  created_at: number
}

type DbInfo = {
  db_path: string
  db_exists: boolean
  db_size_bytes: number
  backup_dir: string
}

type BackupFileInfo = {
  file_name: string
  file_path: string
  size_bytes: number
  modified_at_unix: number
}

type DashboardAppointment = ScheduleAppointment

type DashboardPlanSummary = {
  id: string
  client_id: string
  title: string
  next_review_date: number | null
}

type DashboardNoteSummary = {
  id: string
  client_id: string
  signed_at: number | null
  updated_at: number
}

type ClientRowMeta = {
  lastNoteUpdatedAt: number | null
  nextSessionStart: number | null
}

const toolboxSections: ToolboxSection[] = [
  {
    id: 'main',
    label: 'Main',
    tools: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        icon: 'DB',
        iconPath: dashboardIcon,
        page: 'dashboard',
      },
      {
        id: 'clients',
        label: 'Clients',
        icon: 'CL',
        iconPath: clientsIcon,
        page: 'clients',
      },
      {
        id: 'schedule',
        label: 'Schedule',
        icon: 'SC',
        iconPath: scheduleIcon,
        page: 'schedule',
      },
      {
        id: 'clinical-compass',
        label: 'Clinical Compass',
        icon: 'CC',
        iconPath: clinicalCompassIcon,
        page: 'clinical-compass',
      },
      {
        id: 'settings',
        label: 'Settings',
        icon: 'ST',
        iconPath: settingsIcon,
        page: 'settings',
      },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    tools: [
      {
        id: 'forms-library',
        label: 'Forms Library',
        icon: 'FM',
        iconPath: notesIcon,
        page: 'forms-library',
      },
      {
        id: 'insurance-billing',
        label: 'Billing',
        icon: 'BL',
        iconPath: settingsIcon,
        page: 'insurance-billing',
      },
    ],
  },
]

const clientChartTabs: ChartTab[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'sessions', label: 'Sessions', iconPath: notesIcon },
  { id: 'care', label: 'Care', iconPath: treatmentPlanIcon },
  { id: 'documents', label: 'Documents', iconPath: notesIcon },
  { id: 'billing', label: 'Billing', iconPath: settingsIcon },
  { id: 'admin', label: 'Admin', iconPath: settingsIcon },
]

const noteFormats = [
  'SOAP',
  'DAP',
  'BIRP',
  'GIRP',
  'SIRP',
  'Freeform Clinical Note',
] as const

/** Avoid a stuck “Generating…” if IPC never returns. */
const SOAP_GENERATE_TIMEOUT_MS = 360_000

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([
    promise.finally(() => {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
    }),
    timeoutPromise,
  ])
}

function formatUsdFromCents(cents: number): string {
  const dollars = cents / 100
  if (Number.isInteger(dollars)) return `$${dollars}`
  return `$${dollars.toFixed(2)}`
}

function App() {
  const [activePage, setActivePage] = useState<PageKey>('dashboard')
  const [activeToolId, setActiveToolId] = useState('dashboard')
  const [activeChartTabId, setActiveChartTabId] = useState<ChartTabId>('overview')
  const [activeCareSubTab, setActiveCareSubTab] = useState<CareSubTab>('plan')
  const [activeNotesSection, setActiveNotesSection] = useState<NotesSectionId>('all')
  const [isToolboxCollapsed, setIsToolboxCollapsed] = useState(false)
  const [clients, setClients] = useState<Client[]>([])
  const [deletedClients, setDeletedClients] = useState<Client[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])
  const [dbInfo, setDbInfo] = useState<DbInfo | null>(null)
  const [backups, setBackups] = useState<BackupFileInfo[]>([])
  const [selectedBackupPath, setSelectedBackupPath] = useState('')
  const [isRestoreConfirmOpen, setIsRestoreConfirmOpen] = useState(false)
  const cancelRestoreButtonRef = useRef<HTMLButtonElement | null>(null)
  const [selectedClientId, setSelectedClientId] = useState<string>('')
  const [noteId, setNoteId] = useState<string | null>(null)
  const [globalSearchQuery, setGlobalSearchQuery] = useState('')
  const [globalSearchIncludeArchived, setGlobalSearchIncludeArchived] =
    useState(false)
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false)
  const [globalSearchHits, setGlobalSearchHits] = useState<GlobalSearchHit[]>([])
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false)
  const [isClientsLoading, setIsClientsLoading] = useState(false)
  const [todayAppointments, setTodayAppointments] = useState<DashboardAppointment[]>([])
  const [upcomingAppointments, setUpcomingAppointments] = useState<DashboardAppointment[]>([])
  const [unsignedNotes, setUnsignedNotes] = useState<DashboardNoteSummary[]>([])
  const [duePlanReviews, setDuePlanReviews] = useState<DashboardPlanSummary[]>([])
  const [treatmentPlanJumpPlanId, setTreatmentPlanJumpPlanId] = useState<
    string | null
  >(null)
  const [, setCompassFocusTopicId] = useState<string | null>(
    null,
  )
  const globalSearchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  )
  const globalSearchWrapRef = useRef<HTMLDivElement | null>(null)
  const globalSearchInputRef = useRef<HTMLInputElement | null>(null)
  const [soapVersions, setSoapVersions] = useState<SoapVersion[]>([])
  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null)
  const [deletedNoteId, setDeletedNoteId] = useState<string | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [preferredNameInput, setPreferredNameInput] = useState('')
  const [pronounsInput, setPronounsInput] = useState('')
  const [dateOfBirthInput, setDateOfBirthInput] = useState('')
  const [contactInput, setContactInput] = useState('')
  const [clientNotesInput, setClientNotesInput] = useState('')
  const [clientSearchQuery, setClientSearchQuery] = useState('')
  const [clientModalOpen, setClientModalOpen] = useState(false)
  const [clientRowMetaById, setClientRowMetaById] = useState<Record<string, ClientRowMeta>>({})
  const clientFormSectionRef = useRef<HTMLElement | null>(null)
  const [editingClientId, setEditingClientId] = useState<string | null>(null)
  const [clientFormError, setClientFormError] = useState<string | null>(null)
  const [clientFormSuccess, setClientFormSuccess] = useState<string | null>(null)
  const [status, setStatus] = useState('Ready')

  useEffect(() => {
    if (/failed|error|unable/i.test(status)) return
    const trimmed = status.trim()
    if (trimmed === '' || /^ready$/i.test(trimmed)) return
    const busy =
      /recording|transcrib|refining|still generating|generating clinical|organizing|this can take|first run can take|please wait/i.test(
        status,
      ) || /\bsaving\b/i.test(status)
    if (busy) return
    const id = window.setTimeout(() => setStatus('Ready'), 4200)
    return () => window.clearTimeout(id)
  }, [status])

  const [isGeneratingSoap, setIsGeneratingSoap] = useState(false)
  const [isRefiningSoap, setIsRefiningSoap] = useState(false)
  const [smartNotesReady, setSmartNotesReady] = useState<boolean | null>(null)
  const [isSavingNote, setIsSavingNote] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [lastSavedSnapshot, setLastSavedSnapshot] = useState('')
  const [autosaveState, setAutosaveState] = useState<
    'idle' | 'dirty' | 'saving' | 'saved' | 'error'
  >('idle')
  const [isSigned, setIsSigned] = useState(false)
  const [noteSignedAt, setNoteSignedAt] = useState<number | null>(null)
  const [therapistSignature, setTherapistSignature] = useState<TherapistSignature | null>(() =>
    loadTherapistSignatureFromStorage(),
  )
  const [signatureModalOpen, setSignatureModalOpen] = useState(false)
  const [signatureModalNonce, setSignatureModalNonce] = useState(0)
  const [isUnlockConfirmOpen, setIsUnlockConfirmOpen] = useState(false)
  const [selectedNoteFormat, setSelectedNoteFormat] = useState<string>(() => {
    return localStorage.getItem('nonlinear_last_note_format') ?? 'SOAP'
  })
  const [noteStyle, setNoteStyle] = useState<NoteStyle>(() =>
    normalizeNoteStyle(localStorage.getItem('nonlinear_last_note_style')),
  )
  const [customStyleInstructions, setCustomStyleInstructions] = useState('')
  const [sectionFields, setSectionFields] = useState<Record<string, string>>(() =>
    initialSectionFields(localStorage.getItem('nonlinear_last_note_format') ?? 'SOAP'),
  )
  const [useStructuredEditor, setUseStructuredEditor] = useState(true)
  const [extractedClinicalData, setExtractedClinicalData] =
    useState<ExtractedClinicalData | null>(null)
  const [showExtractedData, setShowExtractedData] = useState(false)
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null)
  const [audioFileName, setAudioFileName] = useState<string | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false)
  const [brainDump, setBrainDump] = useState('')
  const [generatedSoapText, setGeneratedSoapText] = useState('')
  const [progressSummary, setProgressSummary] = useState('')
  const [nextSessionFocus, setNextSessionFocus] = useState('')
  const [treatmentPlanAddressed, setTreatmentPlanAddressed] = useState('')
  const [linkedGoalIds, setLinkedGoalIds] = useState<string[]>([])
  const [linkedObjectiveIds, setLinkedObjectiveIds] = useState<string[]>([])
  const [noteLinkedAppointmentId, setNoteLinkedAppointmentId] = useState<string | null>(null)
  const [planLinkTargets, setPlanLinkTargets] = useState<PlanLinkTargets>({
    goals: [],
    objectives: [],
  })
  const [isProgressFromNotePromptOpen, setIsProgressFromNotePromptOpen] = useState(false)
  const [pendingProgressNoteId, setPendingProgressNoteId] = useState<string | null>(null)
  const [goalProgressDrafts, setGoalProgressDrafts] = useState<
    Record<string, { progress_status: string; progress_notes: string }>
  >({})
  const [objectiveProgressDrafts, setObjectiveProgressDrafts] = useState<
    Record<string, { progress_status: string; progress_notes: string }>
  >({})
  const [notesAdvancedOpen, setNotesAdvancedOpen] = useState(false)
  const [linkAppointmentOpen, setLinkAppointmentOpen] = useState(false)
  const [billingModalOpen, setBillingModalOpen] = useState(false)
  const [apptBillingPickerOpen, setApptBillingPickerOpen] = useState(false)
  const [apptBillingPickerActions, setApptBillingPickerActions] = useState<
    AppointmentBillingAction[]
  >(['invoice', 'claim'])
  const [linkedApptBilling, setLinkedApptBilling] =
    useState<AppointmentBillingSnapshot | null>(null)
  const [clientRecentNotes, setClientRecentNotes] = useState<RecentNoteSummary[]>([])
  const [noteEditorMode, setNoteEditorMode] = useState<'brain_dump' | 'clinical_note'>('brain_dump')
  const [brainDumpInputMode, setBrainDumpInputMode] = useState<'text' | 'audio'>('text')
  const [appointmentDetail, setAppointmentDetail] = useState<ScheduleAppointment | null>(null)
  const [soap, setSoap] = useState({
    subjective: '',
    objective: '',
    assessment: '',
    plan: '',
  })

  const selectedClient =
    clients.find((client) => client.id === selectedClientId) ?? null
  const getClientDisplayName = (clientId: string) => {
    const match = clients.find((c) => c.id === clientId)
    return match?.preferred_name || match?.name || 'Client'
  }
  const filteredClients = clients.filter((client) => {
    const q = clientSearchQuery.trim().toLowerCase()
    if (!q) return true
    const hay = [
      client.name,
      client.full_name,
      client.preferred_name ?? '',
      client.contact_info ?? '',
    ]
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })

  const onSectionFieldChange = (key: string, value: string) => {
    if (isSigned) {
      return
    }
    setSectionFields((prev) => {
      const next = { ...prev, [key]: value }
      const built = buildFormattedNoteText(selectedNoteFormat, next)
      setGeneratedSoapText(built)
      setSoap(sectionsToSoapColumns(selectedNoteFormat, next))
      return next
    })
  }
  const previewVersion =
    soapVersions.find((version) => version.id === previewVersionId) ?? null
  const generatedSoapRef = useRef<HTMLTextAreaElement | null>(null)
  const brainDumpRef = useRef<HTMLTextAreaElement | null>(null)
  const brainDumpCardRef = useRef<HTMLElement | null>(null)
  const clinicalCardRef = useRef<HTMLElement | null>(null)

  const focusFirstEmptySoapField = () => {
    clinicalCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    requestAnimationFrame(() => {
      const root = clinicalCardRef.current
      if (!root) return
      const areas = root.querySelectorAll<HTMLTextAreaElement>('textarea.notes-main-editor')
      for (const el of areas) {
        if (!el.readOnly && !el.value.trim()) {
          el.focus()
          return
        }
      }
      areas[0]?.focus()
    })
  }
  const openSmartNotesSetup = () => {
    setActiveToolId('settings')
    setActivePage('settings')
  }
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<BlobPart[]>([])
  const saveRequestSeqRef = useRef(0)
  const latestAppliedSaveRef = useRef(0)
  const generateProgressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const clearGenerateProgressInterval = () => {
    if (generateProgressIntervalRef.current !== null) {
      clearInterval(generateProgressIntervalRef.current)
      generateProgressIntervalRef.current = null
    }
  }

  const refreshSmartNotesReady = useCallback(async () => {
    try {
      const s = await invoke<LocalAiStatusPayload>('check_local_ai_status')
      setSmartNotesReady(s.status === 'ready')
    } catch {
      setSmartNotesReady(false)
    }
  }, [])

  useEffect(() => {
    startTransition(() => {
      void refreshSmartNotesReady()
    })
  }, [refreshSmartNotesReady])

  const hasMeaningfulSoap = () =>
    hasMeaningfulSections(
      selectedNoteFormat,
      sectionFields,
      generatedSoapText,
      useStructuredEditor,
    )

  const cleanForDiff = (value: string) => value.trim().replace(/\s+/g, ' ')
  const parseIdJsonArray = (raw?: string): string[] => {
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.filter((v): v is string => typeof v === 'string')
    } catch {
      return []
    }
  }
  const sectionSig =
    useStructuredEditor && !isFreeformFormat(selectedNoteFormat)
      ? getFormatFieldDefinitions(selectedNoteFormat)
          .map((f) => (sectionFields[f.key] ?? '').trim())
          .join('|')
      : ''
  const buildSnapshot = () =>
    [
      selectedNoteFormat.trim(),
      normalizeNoteStyle(noteStyle),
      customStyleInstructions.trim(),
      progressSummary.trim(),
      nextSessionFocus.trim(),
      treatmentPlanAddressed.trim(),
      [...linkedGoalIds].sort().join(','),
      [...linkedObjectiveIds].sort().join(','),
      useStructuredEditor && !isFreeformFormat(selectedNoteFormat) ? '1' : '0',
      sectionSig,
      brainDump.trim(),
      generatedSoapText.trim(),
      soap.subjective.trim(),
      soap.objective.trim(),
      soap.assessment.trim(),
      soap.plan.trim(),
      (noteLinkedAppointmentId ?? '').trim(),
    ].join('||')
  const currentSnapshot = buildSnapshot()
  const hasDraftContent = currentSnapshot.replaceAll('|', '').length > 0
  const isDirty =
    !isSigned &&
    selectedClientId.length > 0 &&
    hasDraftContent &&
    currentSnapshot !== lastSavedSnapshot
  const autosaveLabel = isSavingNote
    ? 'Saving...'
    : autosaveState === 'error'
      ? 'Save failed'
      : isDirty
        ? 'Unsaved changes'
        : autosaveState === 'saved'
          ? 'Saved'
          : 'Idle'

  const resetClientForm = () => {
    setEditingClientId(null)
    setNameInput('')
    setPreferredNameInput('')
    setPronounsInput('')
    setDateOfBirthInput('')
    setContactInput('')
    setClientNotesInput('')
    setClientFormError(null)
    setClientFormSuccess(null)
  }

  const loadClients = async () => {
    setIsClientsLoading(true)
    try {
      const loaded = await invoke<Client[]>('list_clients')
      const archived = await invoke<Client[]>('list_deleted_clients')
      setClients(loaded)
      setDeletedClients(archived)
      try {
        const rows = await Promise.all(
          loaded.map(async (client) => {
            const [latestNote, upcoming] = await Promise.all([
              invoke<DashboardNoteSummary | null>('get_latest_session_note', { clientId: client.id }),
              invoke<DashboardAppointment[]>('list_appointments', {
                filters: {
                  fromTs: Math.floor(Date.now() / 1000),
                  toTs: Math.floor((Date.now() + 45 * 24 * 60 * 60 * 1000) / 1000),
                  clientId: client.id,
                  status: null,
                  tagId: null,
                  includeDeleted: false,
                },
              }),
            ])
            const nextSession =
              [...upcoming]
                .sort((a, b) => a.start_time - b.start_time)
                .find((appt) => appt.start_time * 1000 >= Date.now()) ?? null
            return {
              id: client.id,
              lastNoteUpdatedAt: latestNote?.updated_at ?? null,
              nextSessionStart: nextSession?.start_time ?? null,
            }
          }),
        )
        const map: Record<string, ClientRowMeta> = {}
        for (const row of rows) {
          map[row.id] = {
            lastNoteUpdatedAt: row.lastNoteUpdatedAt,
            nextSessionStart: row.nextSessionStart,
          }
        }
        setClientRowMetaById(map)
      } catch {
        setClientRowMetaById({})
      }
      if (!selectedClientId && loaded.length > 0) {
        setSelectedClientId(loaded[0].id)
      }
      setStatus(`Loaded ${loaded.length} client(s) from local SQLite.`)
      await loadDashboardData(loaded)
    } catch (error) {
      setStatus(`Failed to load clients: ${String(error)}`)
    } finally {
      setIsClientsLoading(false)
    }
  }

  const loadSoapVersions = async (currentNoteId: string) => {
    if (!currentNoteId) {
      setSoapVersions([])
      setPreviewVersionId(null)
      return
    }
    try {
      const versions = await invoke<SoapVersion[]>('list_soap_versions', {
        noteId: currentNoteId,
      })
      setSoapVersions(versions)
      if (previewVersionId && !versions.some((v) => v.id === previewVersionId)) {
        setPreviewVersionId(null)
      }
    } catch (error) {
      setStatus(`Failed to load note versions: ${String(error)}`)
    }
  }

  const loadAuditLogs = async () => {
    try {
      const logs = await invoke<AuditLog[]>('list_audit_logs')
      setAuditLogs(logs)
    } catch (error) {
      setStatus(`Failed to load audit logs: ${String(error)}`)
    }
  }

  const loadDashboardData = async (sourceClients: Client[] = clients) => {
    const dashboardNow = new Date()
    try {
      const start = new Date(dashboardNow)
      start.setHours(0, 0, 0, 0)
      const tomorrow = new Date(start)
      tomorrow.setDate(tomorrow.getDate() + 1)
      const upcomingEnd = new Date(start)
      upcomingEnd.setDate(upcomingEnd.getDate() + 14)
      const [today, upcoming] = await Promise.all([
        invoke<DashboardAppointment[]>('list_appointments', {
          filters: {
            fromTs: Math.floor(start.getTime() / 1000),
            toTs: Math.floor(tomorrow.getTime() / 1000),
            clientId: null,
            status: null,
            tagId: null,
            includeDeleted: false,
          },
        }),
        invoke<DashboardAppointment[]>('list_appointments', {
          filters: {
            fromTs: Math.floor(start.getTime() / 1000),
            toTs: Math.floor(upcomingEnd.getTime() / 1000),
            clientId: null,
            status: null,
            tagId: null,
            includeDeleted: false,
          },
        }),
      ])
      setTodayAppointments(today)
      setUpcomingAppointments(upcoming.slice(0, 10))
    } catch {
      setTodayAppointments([])
      setUpcomingAppointments([])
    }

    try {
      const clientIds = sourceClients.map((c) => c.id)
      const noteRows = await Promise.all(
        clientIds.map((clientId) =>
          invoke<DashboardNoteSummary | null>('get_latest_session_note', { clientId }),
        ),
      )
      setUnsignedNotes(
        noteRows
          .filter((row): row is DashboardNoteSummary => Boolean(row) && row!.signed_at == null)
          .sort((a, b) => b.updated_at - a.updated_at)
          .slice(0, 8),
      )
    } catch {
      setUnsignedNotes([])
    }

    try {
      const clientIds = sourceClients.map((c) => c.id)
      const planRows = await Promise.all(
        clientIds.map((clientId) =>
          invoke<DashboardPlanSummary[]>('list_treatment_plans', { clientId }),
        ),
      )
      const reviewDueBy = Math.floor(
        (dashboardNow.getTime() + 7 * 24 * 60 * 60 * 1000) / 1000,
      )
      setDuePlanReviews(
        planRows
          .flat()
          .filter((p) => (p.next_review_date ?? 0) > 0 && (p.next_review_date ?? 0) <= reviewDueBy)
          .sort((a, b) => (a.next_review_date ?? 0) - (b.next_review_date ?? 0))
          .slice(0, 8),
      )
    } catch {
      setDuePlanReviews([])
    }
  }

  const loadDbSafetyData = async () => {
    try {
      const [info, list] = await Promise.all([
        invoke<DbInfo>('get_db_info'),
        invoke<BackupFileInfo[]>('list_backups'),
      ])
      setDbInfo(info)
      setBackups(list)
      if (!selectedBackupPath && list.length > 0) {
        setSelectedBackupPath(list[0].file_path)
      }
    } catch (error) {
      setStatus(`Failed to load data safety info: ${String(error)}`)
    }
  }

  const startEditClient = (client: Client) => {
    setClientFormError(null)
    setClientFormSuccess(null)
    setEditingClientId(client.id)
    setNameInput(client.name || client.full_name)
    setPreferredNameInput(client.preferred_name ?? '')
    setPronounsInput(client.pronouns ?? '')
    const dob = client.date_of_birth
    setDateOfBirthInput(dob == null || dob === '' ? '' : String(dob))
    setContactInput(client.contact_info ?? '')
    setClientNotesInput(client.notes ?? '')
    setClientModalOpen(true)
    setActiveToolId('clients')
    setActivePage('clients')
    setStatus(`Editing client: ${client.preferred_name || client.name}.`)
  }

  const saveClient = async () => {
    setClientFormError(null)
    setClientFormSuccess(null)
    if (!nameInput.trim()) {
      const msg = 'Client name is required.'
      setClientFormError(msg)
      setStatus(msg)
      return
    }

    try {
      if (editingClientId) {
        await invoke<Client>('update_client', {
          payload: {
            id: editingClientId,
            name: nameInput.trim(),
            preferred_name: preferredNameInput.trim() || null,
            pronouns: pronounsInput.trim() || null,
            date_of_birth: dateOfBirthInput.trim() || null,
            contact_info: contactInput.trim() || null,
            notes: clientNotesInput.trim() || null,
          },
        })
        setStatus('Updated client in local SQLite.')
        setClientFormSuccess('Client updated.')
        setEditingClientId(null)
        setNameInput('')
        setPreferredNameInput('')
        setPronounsInput('')
        setDateOfBirthInput('')
        setContactInput('')
        setClientNotesInput('')
        setClientModalOpen(false)
      } else {
        const created = await invoke<Client>('create_client', {
          payload: {
            name: nameInput.trim(),
            preferred_name: preferredNameInput.trim() || null,
            pronouns: pronounsInput.trim() || null,
            date_of_birth: dateOfBirthInput.trim() || null,
            contact_info: contactInput.trim() || null,
            notes: clientNotesInput.trim() || null,
          },
        })
        setSelectedClientId(created.id)
        setStatus('Created client in local SQLite.')
        setClientFormSuccess('Client created. They are selected in the list below.')
        setEditingClientId(null)
        setNameInput('')
        setPreferredNameInput('')
        setPronounsInput('')
        setDateOfBirthInput('')
        setContactInput('')
        setClientNotesInput('')
        setClientModalOpen(false)
      }
      await loadClients()
      await loadAuditLogs()
    } catch (error) {
      console.error('saveClient failed', error)
      const message = `Failed to save client: ${String(error)}`
      setClientFormError(message)
      setStatus(message)
    }
  }

  const handleClientFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void saveClient()
  }

  const removeClient = async (clientId: string) => {
    try {
      await invoke('delete_client', { clientId })
      if (selectedClientId === clientId) {
        setSelectedClientId('')
        setNoteId(null)
        setIsSigned(false)
        setNoteSignedAt(null)
        setLastSavedAt(null)
        setLastSavedSnapshot('')
        setAutosaveState('idle')
        setExtractedClinicalData(null)
        setBrainDump('')
        setGeneratedSoapText('')
        setSoapVersions([])
        setPreviewVersionId(null)
        setSoap({
          subjective: '',
          objective: '',
          assessment: '',
          plan: '',
        })
        setNoteStyle(normalizeNoteStyle(localStorage.getItem('nonlinear_last_note_style')))
        setCustomStyleInstructions('')
        const lf = localStorage.getItem('nonlinear_last_note_format') ?? 'SOAP'
        setSectionFields(initialSectionFields(lf))
        setUseStructuredEditor(!isFreeformFormat(lf))
        setProgressSummary('')
        setNextSessionFocus('')
      }
      setStatus('Deleted client from local SQLite.')
      await loadClients()
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to delete client: ${String(error)}`)
    }
  }

  const restoreDeletedClient = async (clientId: string) => {
    try {
      await invoke('restore_client', { clientId })
      setStatus('Restored client.')
      await loadClients()
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to restore client: ${String(error)}`)
    }
  }

  const loadPlanLinkTargetsForClient = async (clientId: string) => {
    if (!clientId) {
      setPlanLinkTargets({ goals: [], objectives: [] })
      return
    }
    try {
      const data = await invoke<PlanLinkTargets>('list_active_plan_link_targets', {
        clientId,
      })
      setPlanLinkTargets(data)
    } catch {
      setPlanLinkTargets({ goals: [], objectives: [] })
    }
  }

  const applySessionNoteFromApi = async (note: SessionNote, statusMessage: string) => {
    setNoteId(note.id)
    setIsSigned(Boolean(note.signed_at))
    setNoteSignedAt(
      note.signed_at != null && note.signed_at > 0 ? note.signed_at : null,
    )
    setLastSavedAt(note.updated_at)
    const fmt = note.note_format || 'SOAP'
    setSelectedNoteFormat(fmt)
    localStorage.setItem('nonlinear_last_note_format', fmt)
    const nStyle = normalizeNoteStyle(note.note_style)
    setNoteStyle(nStyle)
    localStorage.setItem('nonlinear_last_note_style', nStyle)
    setCustomStyleInstructions(note.custom_style_instructions ?? '')
    setProgressSummary(note.progress_summary ?? '')
    setNextSessionFocus(note.next_session_focus ?? '')
    setTreatmentPlanAddressed(note.treatment_plan_addressed ?? '')
    setLinkedGoalIds(parseIdJsonArray(note.linked_goal_ids_json))
    setLinkedObjectiveIds(parseIdJsonArray(note.linked_objective_ids_json))
    setNoteLinkedAppointmentId(
      note.appointment_id && note.appointment_id.trim() ? note.appointment_id.trim() : null,
    )
    try {
      setExtractedClinicalData(
        note.extracted_data_json
          ? (JSON.parse(note.extracted_data_json) as ExtractedClinicalData)
          : null,
      )
    } catch {
      setExtractedClinicalData(null)
    }
    setBrainDump(note.brain_dump)
    const rawGenerated = note.generated_soap_text ?? ''
    setGeneratedSoapText(rawGenerated)

    let snapSoap = {
      subjective: note.subjective,
      objective: note.objective,
      assessment: note.assessment,
      plan: note.plan,
    }
    let structuredMode = false
    let fields = initialSectionFields(fmt)
    let sectionSnap = ''

    if (isFreeformFormat(fmt)) {
      setUseStructuredEditor(false)
      setSectionFields({})
    } else {
      const { sections: parsedSec, structured } = parseNoteSections(rawGenerated, fmt)
      fields = parsedSec
      structuredMode = structured
      if (!structured) {
        const fromCols = soapColumnsToSections(fmt, {
          subjective: note.subjective,
          objective: note.objective,
          assessment: note.assessment,
          plan: note.plan,
        })
        if (getFormatFieldDefinitions(fmt).some((f) => (fromCols[f.key] ?? '').trim())) {
          fields = fromCols
          structuredMode = true
          const rebuilt = buildFormattedNoteText(fmt, fromCols)
          if (!rawGenerated.trim()) {
            setGeneratedSoapText(rebuilt)
          }
        }
      }
      if (structuredMode) {
        setSectionFields(fields)
        setUseStructuredEditor(true)
        snapSoap = sectionsToSoapColumns(fmt, fields)
        setSoap(snapSoap)
        sectionSnap = getFormatFieldDefinitions(fmt)
          .map((f) => (fields[f.key] ?? '').trim())
          .join('|')
      } else {
        setSectionFields(initialSectionFields(fmt))
        setUseStructuredEditor(false)
        setSoap(snapSoap)
      }
    }

    const snapshot = [
      fmt.trim(),
      nStyle.trim(),
      (note.custom_style_instructions ?? '').trim(),
      (note.progress_summary ?? '').trim(),
      (note.next_session_focus ?? '').trim(),
      (note.treatment_plan_addressed ?? '').trim(),
      parseIdJsonArray(note.linked_goal_ids_json).sort().join(','),
      parseIdJsonArray(note.linked_objective_ids_json).sort().join(','),
      structuredMode && !isFreeformFormat(fmt) ? '1' : '0',
      sectionSnap,
      note.brain_dump.trim(),
      (note.generated_soap_text ?? '').trim(),
      snapSoap.subjective.trim(),
      snapSoap.objective.trim(),
      snapSoap.assessment.trim(),
      snapSoap.plan.trim(),
      (note.appointment_id ?? '').trim(),
    ].join('||')
    setLastSavedSnapshot(snapshot)
    setAutosaveState('saved')
    setStatus(statusMessage)
    await loadSoapVersions(note.id)
    await loadAuditLogs()
  }

  const loadSessionNoteById = async (id: string) => {
    try {
      const note = await invoke<SessionNote | null>('get_session_note_by_id', {
        noteId: id,
      })
      if (!note) {
        setStatus('Note not found.')
        return
      }
      const latestDeleted = await invoke<SessionNote | null>(
        'get_latest_deleted_session_note',
        { clientId: note.client_id },
      )
      setDeletedNoteId(latestDeleted?.id ?? null)
      await applySessionNoteFromApi(note, 'Loaded note from local SQLite.')
    } catch (error) {
      setStatus(`Failed to load note: ${String(error)}`)
    }
  }

  const loadLatestNoteForClient = async (clientId: string) => {
    if (!clientId) {
      setNoteId(null)
      setIsSigned(false)
      setNoteSignedAt(null)
      setLastSavedAt(null)
      setLastSavedSnapshot('')
      setAutosaveState('idle')
      setExtractedClinicalData(null)
      setBrainDump('')
      setGeneratedSoapText('')
      setPreviewVersionId(null)
      setSoap({
        subjective: '',
        objective: '',
        assessment: '',
        plan: '',
      })
      setNoteStyle(normalizeNoteStyle(localStorage.getItem('nonlinear_last_note_style')))
      setCustomStyleInstructions('')
      setProgressSummary('')
      setNextSessionFocus('')
      setTreatmentPlanAddressed('')
      setLinkedGoalIds([])
      setLinkedObjectiveIds([])
      setNoteLinkedAppointmentId(null)
      const lf = localStorage.getItem('nonlinear_last_note_format') ?? 'SOAP'
      setSelectedNoteFormat(lf)
      setSectionFields(initialSectionFields(lf))
      setUseStructuredEditor(!isFreeformFormat(lf))
      return
    }

    try {
      const note = await invoke<SessionNote | null>('get_latest_session_note', {
        clientId,
      })
      const latestDeleted = await invoke<SessionNote | null>(
        'get_latest_deleted_session_note',
        { clientId },
      )
      setDeletedNoteId(latestDeleted?.id ?? null)

      if (!note) {
        setNoteId(null)
        setIsSigned(false)
        setNoteSignedAt(null)
        setLastSavedAt(null)
        setLastSavedSnapshot('')
        setAutosaveState('idle')
        setExtractedClinicalData(null)
        setBrainDump('')
        setGeneratedSoapText('')
        setSoapVersions([])
        setPreviewVersionId(null)
        setSoap({
          subjective: '',
          objective: '',
          assessment: '',
          plan: '',
        })
        setNoteStyle(normalizeNoteStyle(localStorage.getItem('nonlinear_last_note_style')))
        setCustomStyleInstructions('')
        const lf = localStorage.getItem('nonlinear_last_note_format') ?? 'SOAP'
        setSelectedNoteFormat(lf)
        setSectionFields(initialSectionFields(lf))
        setUseStructuredEditor(!isFreeformFormat(lf))
        setProgressSummary('')
        setNextSessionFocus('')
        setTreatmentPlanAddressed('')
        setLinkedGoalIds([])
        setLinkedObjectiveIds([])
        setNoteLinkedAppointmentId(null)
        setStatus('No existing notes for selected client yet.')
        return
      }

      await applySessionNoteFromApi(note, 'Loaded latest note from local SQLite.')
    } catch (error) {
      setStatus(`Failed to load note: ${String(error)}`)
    }
  }

  const saveCurrentNote = async (isAutoSave = false): Promise<string | null> => {
    const requestId = ++saveRequestSeqRef.current
    if (!selectedClientId) {
      if (!isAutoSave) {
        setStatus('Select a client before saving notes.')
      }
      return null
    }

    if (isSigned) {
      if (!isAutoSave) {
        setStatus('Note is signed and locked. Unlock to edit.')
      }
      return null
    }

    const fmt = selectedNoteFormat
    let effectiveGenerated = generatedSoapText
    let effectiveSoap = soap
    if (useStructuredEditor && !isFreeformFormat(fmt)) {
      effectiveGenerated = buildFormattedNoteText(fmt, sectionFields)
      effectiveSoap = sectionsToSoapColumns(fmt, sectionFields)
    }

    if (
      isNoteSaveBlocked(
        fmt,
        effectiveGenerated,
        sectionFields,
        useStructuredEditor,
        effectiveSoap,
        brainDump,
      )
    ) {
      if (!isAutoSave) {
        setStatus('Note appears empty or incomplete for this format. Review before saving.')
      }
      return null
    }

    setIsSavingNote(true)
    if (isAutoSave) {
      setAutosaveState('saving')
    }
    try {
      const saved = await invoke<SessionNote>('save_session_note', {
        payload: {
          client_id: selectedClientId,
          brain_dump: brainDump,
          generated_soap_text: effectiveGenerated,
          note_format: selectedNoteFormat,
          extracted_data_json: JSON.stringify(extractedClinicalData ?? {}),
          note_style: normalizeNoteStyle(noteStyle),
          custom_style_instructions: customStyleInstructions,
          progress_summary: progressSummary,
          next_session_focus: nextSessionFocus,
          linked_goal_ids_json: JSON.stringify(linkedGoalIds),
          linked_objective_ids_json: JSON.stringify(linkedObjectiveIds),
          treatment_plan_addressed: treatmentPlanAddressed,
          subjective: effectiveSoap.subjective,
          objective: effectiveSoap.objective,
          assessment: effectiveSoap.assessment,
          plan: effectiveSoap.plan,
          appointment_id: noteLinkedAppointmentId?.trim() || null,
        },
      })
      if (requestId < latestAppliedSaveRef.current) {
        return null
      }
      latestAppliedSaveRef.current = requestId
      setNoteId(saved.id)
      setIsSigned(Boolean(saved.signed_at))
      setNoteSignedAt(
        saved.signed_at != null && saved.signed_at > 0 ? saved.signed_at : null,
      )
      setLastSavedAt(saved.updated_at)
      setNoteLinkedAppointmentId(
        saved.appointment_id?.trim() ? saved.appointment_id.trim() : null,
      )
      localStorage.setItem('nonlinear_last_note_style', normalizeNoteStyle(noteStyle))
      setLastSavedSnapshot(buildSnapshot())
      setAutosaveState('saved')
      if (!isAutoSave) {
        setStatus('Saved note locally.')
      }
      if (
        useStructuredEditor &&
        !isFreeformFormat(fmt) &&
        effectiveGenerated.trim() !== generatedSoapText.trim()
      ) {
        setGeneratedSoapText(effectiveGenerated)
        setSoap(effectiveSoap)
      }
      if (
        !isAutoSave &&
        (linkedGoalIds.length > 0 || linkedObjectiveIds.length > 0)
      ) {
        const nextGoalDrafts: Record<string, { progress_status: string; progress_notes: string }> = {}
        for (const id of linkedGoalIds) {
          nextGoalDrafts[id] = { progress_status: 'in_progress', progress_notes: '' }
        }
        const nextObjectiveDrafts: Record<string, { progress_status: string; progress_notes: string }> = {}
        for (const id of linkedObjectiveIds) {
          nextObjectiveDrafts[id] = { progress_status: 'in_progress', progress_notes: '' }
        }
        setGoalProgressDrafts(nextGoalDrafts)
        setObjectiveProgressDrafts(nextObjectiveDrafts)
        setPendingProgressNoteId(saved.id)
        setIsProgressFromNotePromptOpen(true)
      }
      await loadSoapVersions(saved.id)
      await loadAuditLogs()
      return saved.id
    } catch (error) {
      if (requestId < latestAppliedSaveRef.current) {
        return null
      }
      setAutosaveState('error')
      if (!isAutoSave) {
        setStatus(`Failed to save note: ${String(error)}`)
      }
      return null
    } finally {
      setIsSavingNote(false)
    }
  }

  const applyProgressUpdatesFromNote = async () => {
    if (!pendingProgressNoteId) return
    try {
      await invoke('update_progress_from_note', {
        payload: {
          note_id: pendingProgressNoteId,
          goals: Object.entries(goalProgressDrafts).map(([id, v]) => ({
            id,
            progress_status: v.progress_status,
            progress_notes: v.progress_notes,
          })),
          objectives: Object.entries(objectiveProgressDrafts).map(([id, v]) => ({
            id,
            progress_status: v.progress_status,
            progress_notes: v.progress_notes,
          })),
        },
      })
      setStatus('Updated linked treatment plan progress from note.')
      setIsProgressFromNotePromptOpen(false)
      setPendingProgressNoteId(null)
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to update linked progress: ${String(error)}`)
    }
  }

  const deleteCurrentNote = async () => {
    if (!noteId) {
      setStatus('No note to delete for the selected client.')
      return
    }

    try {
      await invoke('delete_session_note', { noteId })
      setNoteId(null)
      setIsSigned(false)
      setNoteSignedAt(null)
      setLastSavedAt(null)
      setLastSavedSnapshot('')
      setAutosaveState('idle')
      setExtractedClinicalData(null)
      setBrainDump('')
      setGeneratedSoapText('')
      setSoapVersions([])
      setPreviewVersionId(null)
      setSoap({
        subjective: '',
        objective: '',
        assessment: '',
        plan: '',
      })
      setCustomStyleInstructions('')
      const lf = localStorage.getItem('nonlinear_last_note_format') ?? 'SOAP'
      setSectionFields(initialSectionFields(lf))
      setUseStructuredEditor(!isFreeformFormat(lf))
      setProgressSummary('')
      setNextSessionFocus('')
      setTreatmentPlanAddressed('')
      setLinkedGoalIds([])
      setLinkedObjectiveIds([])
      setStatus('Deleted note from local SQLite.')
      setDeletedNoteId(noteId)
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to delete note: ${String(error)}`)
    }
  }

  const restoreCurrentDeletedNote = async () => {
    if (!deletedNoteId) {
      setStatus('No deleted note available to restore.')
      return
    }
    try {
      await invoke('restore_session_note', { noteId: deletedNoteId })
      setStatus('Restored deleted note.')
      await loadLatestNoteForClient(selectedClientId)
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to restore note: ${String(error)}`)
    }
  }

  const generateSoapFromBrainDump = async () => {
    if (!brainDump.trim()) {
      setStatus(
        brainDumpInputMode === 'audio'
          ? 'Transcribe your recording first (or switch to Text and type a brain dump), then generate.'
          : 'Add brain dump text before generating a note.',
      )
      return
    }
    if (!isTauri()) {
      setStatus(
        'Note generation only runs inside the desktop app. Open Nonlinear EHR from the desktop app build to use Smart Notes.',
      )
      return
    }
    setIsGeneratingSoap(true)
    const generationStarted = Date.now()
    setStatus(
      'Generating clinical note draft… The first run can take a few minutes while Smart Notes finishes setup.',
    )
    clearGenerateProgressInterval()
    generateProgressIntervalRef.current = setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - generationStarted) / 1000)
      setStatus(
        `Still generating… ${elapsedSec}s. If this is your first draft, Smart Notes may still be setting up in the background.`,
      )
    }, 12_000)
    const rollback = {
      generatedSoapText,
      soap: { ...soap },
      sectionFields: { ...sectionFields },
      useStructuredEditor,
      selectedNoteFormat,
      extractedClinicalData,
      progressSummary,
      nextSessionFocus,
    }
    try {
      if (noteId && hasMeaningfulSoap()) {
        try {
          await invoke('create_soap_version', {
            noteId: noteId,
            generatedSoapText: generatedSoapText,
            subjective: soap.subjective,
            objective: soap.objective,
            assessment: soap.assessment,
            plan: soap.plan,
            sourceAction: 'regenerated',
          })
        } catch {
          // Version snapshot failure should not block generation.
        }
      }
      const generated = await withTimeout(
        invoke<GeneratedSoap>('generate_soap_note', {
          payload: {
            brain_dump: brainDump,
            note_id: noteId,
            note_format: selectedNoteFormat,
            note_style: normalizeNoteStyle(noteStyle),
            custom_style_instructions:
              customStyleInstructions.trim() || null,
          },
        }),
        SOAP_GENERATE_TIMEOUT_MS,
        'Note generation is taking too long. Open Smart Notes setup in Settings, confirm setup, then try again.',
      )
      const fmt = generated.note_format || selectedNoteFormat
      setSelectedNoteFormat(fmt)
      localStorage.setItem('nonlinear_last_note_format', fmt)
      try {
        setExtractedClinicalData(
          generated.extracted_data_json
            ? (JSON.parse(generated.extracted_data_json) as ExtractedClinicalData)
            : null,
        )
      } catch {
        setExtractedClinicalData(null)
      }
      setGeneratedSoapText(generated.full_text)
      setSoap({
        subjective: generated.subjective,
        objective: generated.objective,
        assessment: generated.assessment,
        plan: generated.plan,
      })
      if (isFreeformFormat(fmt)) {
        setUseStructuredEditor(false)
        setSectionFields({})
      } else {
        const { sections, structured } = parseNoteSections(generated.full_text, fmt)
        if (structured) {
          setSectionFields(sections)
          setUseStructuredEditor(true)
        } else {
          setSectionFields(initialSectionFields(fmt))
          setUseStructuredEditor(false)
        }
      }
      setProgressSummary(generated.progress_summary?.trim() ?? '')
      setNextSessionFocus(generated.next_session_focus?.trim() ?? '')
      setNoteEditorMode('clinical_note')
      setStatus(
        `Generated local note draft via ${generated.generation_source}. Review and edit before saving.`,
      )
      focusFirstEmptySoapField()
      if (noteId) {
        await loadSoapVersions(noteId)
      }
    } catch (error) {
      setGeneratedSoapText(rollback.generatedSoapText)
      setSoap(rollback.soap)
      setSectionFields(rollback.sectionFields)
      setUseStructuredEditor(rollback.useStructuredEditor)
      setExtractedClinicalData(rollback.extractedClinicalData)
      setProgressSummary(rollback.progressSummary)
      setNextSessionFocus(rollback.nextSessionFocus)
      const raw = String(error)
      const aiRelated =
        /ollama|Ollama|timed out|connect|Smart Notes setup|not changed|model|HTTP \d|invalid JSON|empty response/i.test(
          raw,
        )
      setStatus(
        aiRelated ? translateSmartNotesTechnicalError(raw) : `Failed to generate note: ${raw}`,
      )
      if (aiRelated) {
        openSmartNotesSetup()
      }
    } finally {
      clearGenerateProgressInterval()
      setIsGeneratingSoap(false)
    }
  }

  const refineSoap = async (mode: 'regenerate' | 'concise' | 'clinical') => {
    let workingText = generatedSoapText
    if (useStructuredEditor && !isFreeformFormat(selectedNoteFormat)) {
      workingText = buildFormattedNoteText(selectedNoteFormat, sectionFields)
    }
    if (!workingText.trim()) {
      setStatus('Generate or write a note before refining.')
      return
    }
    if (!isTauri()) {
      setStatus(
        'Refinement only runs inside the desktop app. Launch Nonlinear EHR from the packaged app or your developer desktop build.',
      )
      return
    }
    if (smartNotesReady !== true) {
      setStatus(smartNotesFailureUserMessage())
      openSmartNotesSetup()
      return
    }
    if (mode === 'regenerate' && workingText.trim()) {
      const proceed = window.confirm(
        'Regenerate will replace the current note draft. Continue?',
      )
      if (!proceed) {
        return
      }
    }
    const rollback = {
      generatedSoapText,
      soap: { ...soap },
      sectionFields: { ...sectionFields },
      useStructuredEditor,
      extractedClinicalData,
      progressSummary,
      nextSessionFocus,
    }
    setIsRefiningSoap(true)
    setStatus('Refining note with Smart Notes (this can take a few minutes on slower devices)…')
    try {
      if (noteId && hasMeaningfulSoap()) {
        const snapSoap =
          useStructuredEditor && !isFreeformFormat(selectedNoteFormat)
            ? sectionsToSoapColumns(selectedNoteFormat, sectionFields)
            : soap
        await invoke('create_soap_version', {
          noteId: noteId,
          generatedSoapText: workingText,
          subjective: snapSoap.subjective,
          objective: snapSoap.objective,
          assessment: snapSoap.assessment,
          plan: snapSoap.plan,
          sourceAction: mode,
        })
      }
      const refined = await invoke<GeneratedSoap>('refine_soap_note', {
        payload: {
          current_soap_text: workingText,
          mode,
          note_format: selectedNoteFormat,
          note_id: noteId || null,
          note_style: normalizeNoteStyle(noteStyle),
          custom_style_instructions:
            customStyleInstructions.trim() || null,
        },
      })
      try {
        setExtractedClinicalData(
          refined.extracted_data_json
            ? (JSON.parse(refined.extracted_data_json) as ExtractedClinicalData)
            : extractedClinicalData,
        )
      } catch {
        // keep existing extracted data if parse fails
      }
      const fmt = refined.note_format || selectedNoteFormat
      setGeneratedSoapText(refined.full_text)
      setSoap({
        subjective: refined.subjective,
        objective: refined.objective,
        assessment: refined.assessment,
        plan: refined.plan,
      })
      if (isFreeformFormat(fmt)) {
        setUseStructuredEditor(false)
        setSectionFields({})
      } else {
        const { sections, structured } = parseNoteSections(refined.full_text, fmt)
        if (structured) {
          setSectionFields(sections)
          setUseStructuredEditor(true)
        } else {
          setSectionFields(initialSectionFields(fmt))
          setUseStructuredEditor(false)
        }
      }
      setStatus(
        `Applied local refinement via ${refined.generation_source}. Review before saving.`,
      )
      if (noteId) {
        await loadSoapVersions(noteId)
      }
    } catch (error) {
      setGeneratedSoapText(rollback.generatedSoapText)
      setSoap(rollback.soap)
      setSectionFields(rollback.sectionFields)
      setUseStructuredEditor(rollback.useStructuredEditor)
      setExtractedClinicalData(rollback.extractedClinicalData)
      setProgressSummary(rollback.progressSummary)
      setNextSessionFocus(rollback.nextSessionFocus)
      const raw = String(error)
      const aiRelated =
        /ollama|Ollama|timed out|connect|Smart Notes setup|not changed|model|HTTP \d|invalid JSON|empty response/i.test(
          raw,
        )
      setStatus(
        aiRelated ? translateSmartNotesTechnicalError(raw) : `Failed to refine note: ${raw}`,
      )
      if (aiRelated) {
        openSmartNotesSetup()
      }
    } finally {
      setIsRefiningSoap(false)
    }
  }

  const signCurrentNote = async () => {
    if (!selectedClientId) {
      setStatus('Select a client before signing.')
      return
    }
    let id = noteId
    if (!id) {
      const savedId = await saveCurrentNote(false)
      if (!savedId) {
        return
      }
      id = savedId
    }
    try {
      const signed = await invoke<SessionNote>('sign_session_note', {
        noteId: id,
      })
      setIsSigned(Boolean(signed.signed_at))
      setNoteSignedAt(
        signed.signed_at != null && signed.signed_at > 0 ? signed.signed_at : null,
      )
      setLastSavedAt(signed.updated_at)
      setAutosaveState('saved')
      setStatus('Note signed and locked.')
      if (linkedGoalIds.length > 0 || linkedObjectiveIds.length > 0) {
        const nextGoalDrafts: Record<string, { progress_status: string; progress_notes: string }> = {}
        for (const id of linkedGoalIds) {
          nextGoalDrafts[id] = { progress_status: 'in_progress', progress_notes: '' }
        }
        const nextObjectiveDrafts: Record<string, { progress_status: string; progress_notes: string }> = {}
        for (const id of linkedObjectiveIds) {
          nextObjectiveDrafts[id] = { progress_status: 'in_progress', progress_notes: '' }
        }
        setGoalProgressDrafts(nextGoalDrafts)
        setObjectiveProgressDrafts(nextObjectiveDrafts)
        setPendingProgressNoteId(signed.id)
        setIsProgressFromNotePromptOpen(true)
      }
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to sign note: ${String(error)}`)
    }
  }

  const unlockCurrentNote = async () => {
    if (!noteId) {
      return
    }
    try {
      const unlocked = await invoke<SessionNote>('unlock_session_note', {
        noteId,
      })
      setIsSigned(Boolean(unlocked.signed_at))
      setNoteSignedAt(
        unlocked.signed_at != null && unlocked.signed_at > 0
          ? unlocked.signed_at
          : null,
      )
      setLastSavedAt(unlocked.updated_at)
      setAutosaveState('idle')
      setStatus('Note unlocked for editing.')
      setIsUnlockConfirmOpen(false)
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to unlock note: ${String(error)}`)
    }
  }

  const blobToBase64 = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const result = reader.result
        if (typeof result !== 'string') {
          reject(new Error('failed to read audio blob'))
          return
        }
        const [, base64 = ''] = result.split(',', 2)
        resolve(base64)
      }
      reader.onerror = () => reject(reader.error ?? new Error('file read error'))
      reader.readAsDataURL(blob)
    })

  const startRecording = async () => {
    if (isSigned) {
      setStatus('Note is signed and locked. Unlock to edit.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('Audio recording is not available in this environment.')
      return
    }
    try {
      setAudioBlob(null)
      setAudioFileName(null)
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      audioChunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data)
        }
      }
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        setAudioBlob(blob)
        setAudioFileName(`recording-${Date.now()}.webm`)
        stream.getTracks().forEach((track) => track.stop())
      }
      recorder.start()
      mediaRecorderRef.current = recorder
      setIsRecording(true)
      setStatus('Recording audio locally...')
    } catch (error) {
      setStatus(`Unable to start recording: ${String(error)}`)
    }
  }

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current
    if (!recorder) {
      return
    }
    recorder.stop()
    mediaRecorderRef.current = null
    setIsRecording(false)
    setStatus('Recording stopped. Ready to transcribe locally.')
  }

  const discardBrainDumpAudio = () => {
    if (isRecording) {
      return
    }
    setAudioBlob(null)
    setAudioFileName(null)
    setStatus('Audio discarded.')
  }

  const transcribeAudio = async () => {
    if (isSigned) {
      setStatus('Note is signed and locked. Unlock to edit.')
      return
    }
    if (!audioBlob) {
      setStatus('Record audio before transcribing.')
      return
    }
    setIsTranscribingAudio(true)
    setStatus('Transcribing audio locally...')
    try {
      const audioBase64 = await blobToBase64(audioBlob)
      const result = await invoke<LocalTranscription>('transcribe_audio_locally', {
        payload: {
          audio_base64: audioBase64,
          mime_type: audioBlob.type || 'audio/webm',
          file_name: audioFileName,
          note_id: noteId,
        },
      })

      if (brainDump.trim()) {
        const append = window.confirm(
          'Your brain dump already has text.\n\nOK — Append the transcript after your notes.\nCancel — Choose whether to replace everything instead.',
        )
        if (append) {
          setBrainDump((prev) => `${prev.trim()}\n\n${result.transcript_text}`.trim())
        } else {
          const replace = window.confirm(
            'Replace your entire brain dump with this transcript only? Existing text will be removed.',
          )
          if (replace) {
            setBrainDump(result.transcript_text)
          }
        }
      } else {
        setBrainDump(result.transcript_text)
      }
      setAudioBlob(null)
      setAudioFileName(null)
      setStatus(`Transcription complete via ${result.engine}. Review before saving.`)
    } catch (error) {
      setStatus(`Audio transcription failed: ${String(error)}`)
    } finally {
      setIsTranscribingAudio(false)
    }
  }

  const applyVersionAsCurrent = async (versionId: string) => {
    if (!noteId || isSigned) {
      return
    }
    try {
      const updated = await invoke<SessionNote>('set_current_soap_version', {
        noteId,
        versionId,
      })
      const raw = updated.generated_soap_text ?? ''
      setGeneratedSoapText(raw)
      setSoap({
        subjective: updated.subjective,
        objective: updated.objective,
        assessment: updated.assessment,
        plan: updated.plan,
      })
      const fmt = updated.note_format || selectedNoteFormat
      if (isFreeformFormat(fmt)) {
        setUseStructuredEditor(false)
        setSectionFields({})
      } else {
        const { sections, structured } = parseNoteSections(raw, fmt)
        if (structured) {
          setSectionFields(sections)
          setUseStructuredEditor(true)
        } else {
          setSectionFields(initialSectionFields(fmt))
          setUseStructuredEditor(false)
        }
      }
      setLastSavedAt(updated.updated_at)
      setProgressSummary(updated.progress_summary ?? '')
      setNextSessionFocus(updated.next_session_focus ?? '')
      setStatus('Applied selected version as the current note.')
      setPreviewVersionId(null)
      await loadSoapVersions(noteId)
    } catch (error) {
      setStatus(`Failed to apply version: ${String(error)}`)
    }
  }

  const isNotesAutosavePage =
    activePage === 'session' ||
    (activePage === 'client-chart' && activeChartTabId === 'sessions')

  useEffect(() => {
    if (!isNotesAutosavePage || !selectedClientId || isSigned || !isDirty) {
      return
    }
    const timer = window.setTimeout(() => {
      void saveCurrentNote(true)
    }, 1400)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedClientId,
    activePage,
    activeChartTabId,
    brainDump,
    generatedSoapText,
    soap.subjective,
    soap.objective,
    soap.assessment,
    soap.plan,
    isSigned,
    isDirty,
    progressSummary,
    nextSessionFocus,
    treatmentPlanAddressed,
    linkedGoalIds,
    linkedObjectiveIds,
    noteLinkedAppointmentId,
  ])

  useEffect(() => {
    startTransition(() => {
      void loadPlanLinkTargetsForClient(selectedClientId)
    })
  }, [selectedClientId])

  useEffect(() => {
    const q = globalSearchQuery.trim()
    if (!q) {
      startTransition(() => {
        setGlobalSearchHits([])
        setGlobalSearchLoading(false)
      })
      return
    }
    startTransition(() => {
      setGlobalSearchLoading(true)
    })
    if (globalSearchDebounceRef.current) {
      clearTimeout(globalSearchDebounceRef.current)
    }
    globalSearchDebounceRef.current = setTimeout(() => {
      void (async () => {
        try {
          const rows = await invoke<GlobalSearchHit[]>('global_search', {
            query: q,
            includeArchived: globalSearchIncludeArchived,
          })
          const ql = q.toLowerCase()
          const compassHits: GlobalSearchHit[] = []
          for (const t of CLINICAL_COMPASS_TOPICS) {
            const blob = [
              t.category,
              t.title,
              t.overview,
              ...t.commonTherapyTargets,
              ...t.possibleInterventions,
              ...t.therapistPrompts,
              ...t.documentationPhrases,
              ...t.treatmentPlanIdeas,
            ]
              .join(' ')
              .toLowerCase()
            if (!blob.includes(ql)) continue
            compassHits.push({
              kind: 'compass',
              id: t.id,
              client_id: '',
              title: t.title,
              snippet: truncateSearchSnippet(t.overview, 160),
              source_type: 'Clinical Compass',
              updated_at: null,
              plan_id: null,
            })
          }
          const merged = [...rows, ...compassHits].sort(
            (a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0),
          )
          setGlobalSearchHits(merged)
        } catch (error) {
          setStatus(`Search failed: ${String(error)}`)
          startTransition(() => {
            setGlobalSearchHits([])
          })
        } finally {
          setGlobalSearchLoading(false)
        }
      })()
    }, 320)
    return () => {
      if (globalSearchDebounceRef.current) {
        clearTimeout(globalSearchDebounceRef.current)
      }
    }
  }, [globalSearchQuery, globalSearchIncludeArchived])

  useEffect(() => {
    if (!globalSearchOpen) return
    const onPointerDown = (event: MouseEvent) => {
      const el = globalSearchWrapRef.current
      if (el && !el.contains(event.target as Node)) {
        setGlobalSearchOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setGlobalSearchOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [globalSearchOpen])

  const handleGlobalSearchResultClick = (hit: GlobalSearchHit) => {
    setGlobalSearchOpen(false)
    if (hit.kind === 'compass') {
      setActiveToolId('clinical-compass')
      setActivePage('clinical-compass')
      setCompassFocusTopicId(hit.id)
      return
    }
    if (hit.client_id) {
      setSelectedClientId(hit.client_id)
    }
    switch (hit.kind) {
      case 'client':
        openClientChart(hit.id, 'overview')
        break
      case 'intake':
        openClientChart(hit.client_id, 'care')
        setActiveCareSubTab('plan')
        break
      case 'note':
        openClientChart(hit.client_id, 'sessions')
        setActiveNotesSection('all')
        void loadSessionNoteById(hit.id)
        break
      case 'treatment_plan':
      case 'goal':
      case 'objective':
      case 'intervention': {
        const planId = hit.plan_id ?? hit.id
        setTreatmentPlanJumpPlanId(planId)
        openClientChart(hit.client_id, 'care')
        setActiveCareSubTab('plan')
        break
      }
      default:
        break
    }
  }

  const handleToolboxSelect = (tool: ToolboxTool) => {
    setActiveToolId(tool.id)
    if (tool.page) {
      setActivePage(tool.page)
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (globalSearchOpen) setGlobalSearchOpen(false)
        if (isRestoreConfirmOpen) setIsRestoreConfirmOpen(false)
        if (isUnlockConfirmOpen) setIsUnlockConfirmOpen(false)
        if (isProgressFromNotePromptOpen) setIsProgressFromNotePromptOpen(false)
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setGlobalSearchOpen(true)
        setTimeout(() => {
          globalSearchInputRef.current?.focus()
        }, 0)
        return
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (
          activePage === 'session' ||
          (activePage === 'client-chart' && activeChartTabId === 'sessions')
        ) {
          void saveCurrentNote(false)
          return
        }
        if (activePage === 'clients') {
          void saveClient()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activePage,
    activeChartTabId,
    globalSearchOpen,
    isRestoreConfirmOpen,
    isUnlockConfirmOpen,
    isProgressFromNotePromptOpen,
    selectedClientId,
    isSigned,
    isDirty,
    editingClientId,
    nameInput,
  ])

  useEffect(() => {
    void (async () => {
      await loadClients()
      await loadAuditLogs()
      await loadDbSafetyData()
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!isRestoreConfirmOpen) {
      return
    }

    cancelRestoreButtonRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setIsRestoreConfirmOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isRestoreConfirmOpen])

  const defaultToolForPage: Partial<Record<PageKey, string>> = {
    dashboard: 'dashboard',
    clients: 'clients',
    'client-chart': 'clients',
    'clinical-compass': 'clinical-compass',
    schedule: 'schedule',
    session: 'schedule',
    'appointment-detail': 'schedule',
    settings: 'settings',
    'forms-library': 'forms-library',
    'insurance-billing': 'insurance-billing',
  }
  const highlightedToolId = defaultToolForPage[activePage] ?? activeToolId
  const isClientChartOpen =
    selectedClientId.length > 0 && activeToolId === 'clients' && activePage === 'client-chart'

  const openClientChart = (
    clientId: string,
    tabId: ChartTabId = 'overview',
    options?: {
      notesSection?: NotesSectionId
    },
  ) => {
    if (!clientId) return
    const tab = clientChartTabs.find((t) => t.id === tabId) ?? clientChartTabs[0]
    setSelectedClientId(clientId)
    setActiveChartTabId(tab.id)
    if (options?.notesSection) setActiveNotesSection(options.notesSection)
    setActivePage('client-chart')
    setActiveToolId('clients')
    setAppointmentDetail(null)
  }

  const openAppointmentDetailView = (appt: ScheduleAppointment) => {
    setAppointmentDetail(appt)
    setActiveToolId('schedule')
    setActivePage('appointment-detail')
  }

  const openSessionForClient = async (
    clientId: string,
    opts?: { appointment?: ScheduleAppointment | null; noteId?: string | null },
  ) => {
    if (!clientId) return
    setSelectedClientId(clientId)
    setActiveToolId('schedule')
    setActivePage('session')
    setAppointmentDetail(null)
    const appt = opts?.appointment ?? null
    if (appt?.id) {
      setNoteLinkedAppointmentId(appt.id.trim() ? appt.id.trim() : null)
    } else if (!opts?.noteId) {
      setNoteLinkedAppointmentId(null)
    }
    if (opts?.noteId) {
      await loadSessionNoteById(opts.noteId)
    } else {
      await loadLatestNoteForClient(clientId)
    }
  }

  const clientAppointments = useMemo(() => {
    const seen = new Set<string>()
    return [...todayAppointments, ...upcomingAppointments]
      .filter((appt) => {
        if (appt.client_id !== selectedClientId) return false
        if (seen.has(appt.id)) return false
        seen.add(appt.id)
        return true
      })
      .sort((a, b) => a.start_time - b.start_time)
  }, [todayAppointments, upcomingAppointments, selectedClientId])

  useEffect(() => {
    if (!noteLinkedAppointmentId?.trim() || !isTauri()) {
      return
    }
    let cancelled = false
    void invoke<AppointmentBillingSnapshot>('get_appointment_billing', {
      appointmentId: noteLinkedAppointmentId,
    })
      .then((row) => {
        if (!cancelled) setLinkedApptBilling(row)
      })
      .catch(() => {
        /* keep prior snapshot; useMemo ignores stale appointment ids */
      })
    return () => {
      cancelled = true
    }
  }, [noteLinkedAppointmentId])

  const activeLinkedBilling =
    linkedApptBilling?.appointmentId === noteLinkedAppointmentId
      ? linkedApptBilling
      : null

  const notesBillingInfo = useMemo((): NotesBillingInfo => {
    const linked =
      (noteLinkedAppointmentId
        ? clientAppointments.find((a) => a.id === noteLinkedAppointmentId)
        : null) ?? null
    const fallbackLabel = linked
      ? linked.appointment_type || linked.title || '90837 Psychotherapy, 60 min'
      : '90837 Psychotherapy, 60 min'
    const documentationStatus = isSigned
      ? 'Signed'
      : noteId
        ? 'Documentation in progress'
        : 'Draft note'
    if (activeLinkedBilling) {
      return {
        serviceLabel: activeLinkedBilling.serviceLabel,
        documentationStatus,
        hasFeeData: true,
        appointmentTotal: formatUsdFromCents(activeLinkedBilling.feeCents),
        clientOwes: formatUsdFromCents(activeLinkedBilling.clientOwesCents),
        noCharge: activeLinkedBilling.billingNoCharge,
        insuranceLabel: activeLinkedBilling.insuranceLabel,
        primaryPayerName: activeLinkedBilling.primaryPayerName ?? null,
        eligibilityStatus: activeLinkedBilling.eligibilityStatus ?? null,
        eligibilityCheckedAt: activeLinkedBilling.eligibilityCheckedAt ?? null,
      }
    }
    return {
      serviceLabel: fallbackLabel,
      documentationStatus,
      hasFeeData: false,
      appointmentTotal: null,
      clientOwes: null,
      noCharge: true,
      insuranceLabel: 'Insurance',
      primaryPayerName: null,
      eligibilityStatus: null,
      eligibilityCheckedAt: null,
    }
  }, [
    clientAppointments,
    noteLinkedAppointmentId,
    isSigned,
    noteId,
    activeLinkedBilling,
  ])

  const linkAppointmentToNote = async (appointmentId: string | null) => {
    setNoteLinkedAppointmentId(appointmentId)
    setLinkAppointmentOpen(false)
    if (!selectedClientId.trim() || isSigned) return
    if (noteId) {
      await saveCurrentNote(true)
      setStatus(
        appointmentId
          ? 'Appointment linked to this note.'
          : 'Appointment link removed from this note.',
      )
    } else {
      setStatus(
        appointmentId
          ? 'Appointment linked. Save the note to keep this link.'
          : 'Appointment link cleared.',
      )
    }
  }

  const openClientNoteFromList = async (id: string) => {
    await loadSessionNoteById(id)
    setActiveNotesSection('all')
    setStatus('Note loaded.')
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return
      const onNotesPage =
        activePage === 'session' ||
        (activePage === 'client-chart' && activeChartTabId === 'sessions' && activeNotesSection === 'all')
      if (!onNotesPage) return
      event.preventDefault()
      void saveCurrentNote(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // saveCurrentNote identity changes often; handler only needs latest via closure
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage, activeChartTabId, activeNotesSection])

  useEffect(() => {
    if (
      activePage !== 'client-chart' ||
      activeChartTabId !== 'sessions' ||
      activeNotesSection === 'all' ||
      !selectedClientId.trim() ||
      !isTauri()
    ) {
      return
    }
    let cancelled = false
    void invoke<RecentNoteSummary[]>('list_recent_session_notes', {
      clientId: selectedClientId,
      limit: 40,
    })
      .then((rows) => {
        if (!cancelled) setClientRecentNotes(rows)
      })
      .catch(() => {
        if (!cancelled) setClientRecentNotes([])
      })
    return () => {
      cancelled = true
    }
  }, [activePage, activeChartTabId, activeNotesSection, selectedClientId])

  const filteredClientNotes = useMemo(() => {
    if (activeNotesSection === 'drafts') {
      return clientRecentNotes.filter((n) => n.signed_at == null || n.signed_at === 0)
    }
    if (activeNotesSection === 'history') {
      return clientRecentNotes.filter((n) => n.signed_at != null && n.signed_at > 0)
    }
    return []
  }, [clientRecentNotes, activeNotesSection])

  const renderWithCompassPanel = (
    main: ReactNode,
    options?: { notesContextRail?: boolean },
  ) => {
    const interventionHints = [
      ...(extractedClinicalData?.interventions_used ?? []),
      ...(treatmentPlanAddressed.trim()
        ? treatmentPlanAddressed
            .split(/[.;\n]/)
            .map((x) => x.trim())
            .filter(Boolean)
        : []),
    ]
    const patternHints = [
      ...(extractedClinicalData?.symptoms ?? []),
      ...(extractedClinicalData?.stressors ?? []),
    ]

    const clientLabel =
      selectedClient?.preferred_name || selectedClient?.name || 'Client'

    return (
      <div
        className={`contextual-shell notes-ehr-shell${options?.notesContextRail ? ' notes-ehr-shell--with-rail' : ''}`}
      >
        <div className="contextual-shell-main">{main}</div>
        {options?.notesContextRail ? (
          <NotesContextSidebar
            clientName={clientLabel}
            appointments={clientAppointments}
            linkedAppointmentId={noteLinkedAppointmentId}
            suggestedInterventions={interventionHints}
            observedPatterns={patternHints}
            planGoals={planLinkTargets.goals}
            planObjectives={planLinkTargets.objectives}
            linkedGoalIds={linkedGoalIds}
            linkedObjectiveIds={linkedObjectiveIds}
            isSigned={isSigned}
            billing={notesBillingInfo}
            onLinkAppointment={() => setLinkAppointmentOpen(true)}
            onOpenAppointment={openAppointmentDetailView}
            onToggleGoal={(goalId, checked) => {
              setLinkedGoalIds((prev) =>
                checked ? [...prev, goalId] : prev.filter((id) => id !== goalId),
              )
            }}
            onToggleObjective={(objectiveId, checked) => {
              setLinkedObjectiveIds((prev) =>
                checked ? [...prev, objectiveId] : prev.filter((id) => id !== objectiveId),
              )
            }}
            onOpenBilling={() => {
              if (noteLinkedAppointmentId) setBillingModalOpen(true)
            }}
            onOpenInsuranceBilling={() => {
              setActivePage('insurance-billing')
              setActiveToolId('insurance-billing')
            }}
            onCreateInvoiceFromAppointment={
              noteLinkedAppointmentId
                ? () => {
                    void invoke('create_invoice_from_appointment', {
                      appointmentId: noteLinkedAppointmentId,
                    })
                      .then(() => setStatus('Invoice created for linked appointment.'))
                      .catch((err) => setStatus(String(err)))
                  }
                : undefined
            }
            onCreateClaimFromAppointment={
              noteLinkedAppointmentId
                ? () => {
                    void invoke('create_claim_from_appointment', {
                      appointmentId: noteLinkedAppointmentId,
                    })
                      .then(() => setStatus('Claim created for linked appointment.'))
                      .catch((err) => setStatus(String(err)))
                  }
                : undefined
            }
            onOpenAppointmentPicker={(actions) => {
              setApptBillingPickerActions(actions)
              setApptBillingPickerOpen(true)
            }}
          />
        ) : (
          <ClinicalCompassPanel
            clientName={clientLabel}
            suggestedInterventions={interventionHints}
            observedPatterns={patternHints}
          />
        )}
      </div>
    )
  }

  const createLocalBackup = async () => {
    try {
      const path = await invoke<string>('create_backup')
      setStatus(`Created local backup at ${path}`)
      await loadDbSafetyData()
      await loadAuditLogs()
    } catch (error) {
      setStatus(`Failed to create backup: ${String(error)}`)
    }
  }

  const restoreSelectedBackup = async () => {
    if (!selectedBackupPath) {
      setStatus('Select a backup to restore.')
      return
    }
    try {
      await invoke('restore_from_backup', {
        payload: { backup_path: selectedBackupPath },
      })
      setStatus('Restored selected local backup.')
      await loadClients()
      await loadAuditLogs()
      await loadDbSafetyData()
      if (selectedClientId) {
        await loadLatestNoteForClient(selectedClientId)
      }
      setIsRestoreConfirmOpen(false)
    } catch (error) {
      setStatus(`Failed to restore backup: ${String(error)}`)
    }
  }

  const buildNotesWorkspace = (layout: 'session' | 'chart') => {
        const renderNotesToolsStack = () => (
          <div className={`notes-tools-stack${layout === 'session' ? ' notes-tools-stack--in-rail' : ''}`}>
              {import.meta.env.DEV && showExtractedData ? (
                <details className="notes-collapsible">
                  <summary className="notes-collapsible-summary">
                    <span className="notes-collapsible-summary-main">
                      <NotesCollapsibleIconDebug />
                      <span>Extracted clinical data (debug)</span>
                    </span>
                  </summary>
                  <div className="notes-collapsible-body">
                    <pre className="debug-json">
                      {JSON.stringify(extractedClinicalData ?? {}, null, 2)}
                    </pre>
                  </div>
                </details>
              ) : null}

              <details className="notes-collapsible">
                <summary className="notes-collapsible-summary">
                  <span className="notes-collapsible-summary-main">
                    <NotesCollapsibleIconHistory />
                    <span>Note version history</span>
                  </span>
                </summary>
                <div className="notes-collapsible-body">
                  {noteId ? (
                    soapVersions.length === 0 ? (
                      <p className="field-help">No saved versions yet.</p>
                    ) : (
                      <ul className="simple-list compact">
                        {soapVersions.map((version) => (
                          <li key={version.id} className="list-row">
                            <span>
                              {new Date(version.created_at * 1000).toLocaleString()} —{' '}
                              {version.source_action}
                              {version.is_current ? ' (current)' : ''}
                              {version.note_format ? ` · ${version.note_format}` : ''}
                            </span>
                            <button
                              type="button"
                              className="soft-btn"
                              onClick={() => setPreviewVersionId(version.id)}
                            >
                              Preview diff
                            </button>
                            <button
                              type="button"
                              className="soft-btn"
                              disabled={isSigned}
                              onClick={() => void applyVersionAsCurrent(version.id)}
                            >
                              Use this version
                            </button>
                          </li>
                        ))}
                      </ul>
                    )
                  ) : (
                    <p className="field-help">
                      Save the note once to enable version history.
                    </p>
                  )}
                  {previewVersion ? (
                    <div className="version-diff">
                      <div className="diff-header">
                        <h3>Preview diff</h3>
                        <button
                          type="button"
                          className="soft-btn"
                          onClick={() => setPreviewVersionId(null)}
                        >
                          Close preview
                        </button>
                      </div>
                      {(() => {
                        const versionSoap = {
                          subjective: previewVersion.subjective,
                          objective: previewVersion.objective,
                          assessment: previewVersion.assessment,
                          plan: previewVersion.plan,
                        }
                        const versionFmt =
                          previewVersion.note_format?.trim() || selectedNoteFormat
                        const formatRecorded = Boolean(
                          previewVersion.note_format?.trim(),
                        )
                        const formatMismatch =
                          formatRecorded && versionFmt !== selectedNoteFormat

                        const currentSections = resolveSectionsForDiff(
                          generatedSoapText,
                          selectedNoteFormat,
                          soap,
                        )
                        const versionSections = resolveSectionsForDiff(
                          previewVersion.generated_soap_text,
                          versionFmt,
                          versionSoap,
                        )

                        if (formatMismatch) {
                          return (
                            <>
                              <p className="field-help format-mismatch-note">
                                This snapshot was saved as <strong>{versionFmt}</strong>.
                                Your current draft is <strong>{selectedNoteFormat}</strong>.
                              </p>
                              <div className="diff-format-split">
                                <div className="diff-format-panel">
                                  <h4>Current ({selectedNoteFormat})</h4>
                                  {getDiffFieldsForFormat(selectedNoteFormat).map((f) => {
                                    const cur = currentSections[f.key] ?? ''
                                    return (
                                      <article
                                        key={`cur-${f.key}`}
                                        className="diff-section"
                                      >
                                        <p className="diff-label">{f.label}</p>
                                        <p>{cur || '[empty]'}</p>
                                      </article>
                                    )
                                  })}
                                </div>
                                <div className="diff-format-panel">
                                  <h4>Selected version ({versionFmt})</h4>
                                  {getDiffFieldsForFormat(versionFmt).map((f) => {
                                    const sel = versionSections[f.key] ?? ''
                                    return (
                                      <article
                                        key={`ver-${f.key}`}
                                        className="diff-section"
                                      >
                                        <p className="diff-label">{f.label}</p>
                                        <p>{sel || '[empty]'}</p>
                                      </article>
                                    )
                                  })}
                                </div>
                              </div>
                            </>
                          )
                        }

                        return (
                          <>
                            {getDiffFieldsForFormat(selectedNoteFormat).map((f) => {
                              const currentValue = currentSections[f.key] ?? ''
                              const selectedValue = versionSections[f.key] ?? ''
                              const changed =
                                cleanForDiff(currentValue) !== cleanForDiff(selectedValue)
                              return (
                                <article
                                  key={f.key}
                                  className={`diff-section ${changed ? 'changed' : ''}`}
                                >
                                  <p className="diff-label">
                                    {f.label} {changed ? '(changed)' : '(same)'}
                                  </p>
                                  <div className="diff-columns">
                                    <div>
                                      <p className="field-help">Current</p>
                                      <p>{currentValue || '[empty]'}</p>
                                    </div>
                                    <div>
                                      <p className="field-help">Selected version</p>
                                      <p>{selectedValue || '[empty]'}</p>
                                    </div>
                                  </div>
                                </article>
                              )
                            })}
                          </>
                        )
                      })()}
                    </div>
                  ) : null}
                </div>
              </details>
          </div>
        )
        const renderClinicalNoteBody = () => (
          <>
            {useStructuredEditor && !isFreeformFormat(selectedNoteFormat) ? (
              <div
                className={`soap-grid notes-structured-editor${layout === 'chart' ? ' notes-structured-editor--grid notes-mock-soap-grid' : ''}${layout === 'session' ? ' notes-session-structured' : ''}`}
              >
                {getFormatFieldDefinitions(selectedNoteFormat).map((f) => (
                  <label
                    key={f.key}
                    className={`field notes-structured-field${layout === 'session' ? ' notes-session-structured-field' : ''}`}
                  >
                    <span className="notes-structured-label">{f.label}</span>
                    <textarea
                      value={sectionFields[f.key] ?? ''}
                      onChange={(event) => onSectionFieldChange(f.key, event.target.value)}
                      readOnly={isSigned}
                      className={`text-area small notes-main-editor${layout === 'session' ? ' notes-session-section-input' : ''}`}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <textarea
                ref={generatedSoapRef}
                value={generatedSoapText}
                onChange={(event) => {
                  const v = event.target.value
                  setGeneratedSoapText(v)
                  if (isFreeformFormat(selectedNoteFormat)) {
                    return
                  }
                  const parsed = parseNoteSections(v, selectedNoteFormat)
                  if (parsed.structured) {
                    setSoap(
                      sectionsToSoapColumns(
                        selectedNoteFormat,
                        parsed.sections,
                      ),
                    )
                  } else {
                    setSoap({
                      subjective: '',
                      objective: '',
                      assessment: '',
                      plan: '',
                    })
                  }
                }}
                readOnly={isSigned}
                className={`text-area notes-main-editor${layout === 'session' ? ' notes-session-clinical-editor' : ''}`}
                placeholder="Clinical note…"
              />
            )}
            {layout !== 'session' ? (
              <div className="notes-refine-bar">
                <button
                  type="button"
                  className="notes-refine-chip"
                  disabled={
                    isSigned ||
                    isGeneratingSoap ||
                    isRefiningSoap ||
                    smartNotesReady !== true
                  }
                  onClick={() => void refineSoap('regenerate')}
                >
                  {isRefiningSoap ? '…' : '↻ Regenerate'}
                </button>
                <button
                  type="button"
                  className="notes-refine-chip"
                  disabled={
                    isSigned ||
                    isGeneratingSoap ||
                    isRefiningSoap ||
                    smartNotesReady !== true
                  }
                  onClick={() => void refineSoap('concise')}
                >
                  {isRefiningSoap ? '…' : '↓ Shorter'}
                </button>
                <button
                  type="button"
                  className="notes-refine-chip"
                  disabled={
                    isSigned ||
                    isGeneratingSoap ||
                    isRefiningSoap ||
                    smartNotesReady !== true
                  }
                  onClick={() => void refineSoap('clinical')}
                >
                  {isRefiningSoap ? '…' : '⊕ More clinical'}
                </button>
              </div>
            ) : null}
          </>
        )
        const onChartNoteFormatChange = (format: string) => {
          setSelectedNoteFormat(format)
          localStorage.setItem('nonlinear_last_note_format', format)
          if (isFreeformFormat(format)) {
            setUseStructuredEditor(false)
            setSectionFields({})
            return
          }
          const { sections, structured } = parseNoteSections(generatedSoapText, format)
          if (structured) {
            setSectionFields(sections)
            setUseStructuredEditor(true)
            setSoap(sectionsToSoapColumns(format, sections))
            return
          }
          const fromCols = soapColumnsToSections(format, soap)
          if (
            getFormatFieldDefinitions(format).some((f) => (fromCols[f.key] ?? '').trim().length > 0)
          ) {
            setSectionFields(fromCols)
            setUseStructuredEditor(true)
            const rebuilt = buildFormattedNoteText(format, fromCols)
            setGeneratedSoapText(rebuilt)
            setSoap(sectionsToSoapColumns(format, fromCols))
            return
          }
          setSectionFields(initialSectionFields(format))
          setUseStructuredEditor(!generatedSoapText.trim())
        }
        const chartNoteTypeLabel = (format: string) => {
          if (format === 'SOAP') return 'Progress Note'
          if (isFreeformFormat(format)) return 'Progress Note'
          return format
        }
        const chartNoteFormatSelect = (
          <select
            value={selectedNoteFormat}
            onChange={(event) => onChartNoteFormatChange(event.target.value)}
            className="text-input notes-mock-select"
            disabled={isSigned}
            aria-label="Note type"
          >
            {noteFormats.map((format) => (
              <option key={format} value={format}>
                {chartNoteTypeLabel(format)}
              </option>
            ))}
          </select>
        )
        const chartNoteStyleSelect = (
          <select
            value={noteStyle}
            onChange={(event) => {
              const s = normalizeNoteStyle(event.target.value)
              setNoteStyle(s)
              localStorage.setItem('nonlinear_last_note_style', s)
            }}
            className="text-input notes-mock-select"
            disabled={isSigned}
            aria-label="Writing style"
          >
            {NOTE_STYLES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )
        const chartNoteTemplateSelect = (
          <select
            value={selectedNoteFormat}
            onChange={(event) => onChartNoteFormatChange(event.target.value)}
            className="text-input notes-mock-select"
            disabled={isSigned}
            aria-label="Template"
          >
            {noteFormats.map((format) => (
              <option key={`tpl-${format}`} value={format}>
                {format === 'SOAP'
                  ? 'Simple Progress Note'
                  : `Simple ${chartNoteTypeLabel(format)}`}
              </option>
            ))}
          </select>
        )
        const wrapBrainDumpSelection = (before: string, after = before) => {
          const el = brainDumpRef.current
          if (!el || isSigned) return
          const start = el.selectionStart ?? 0
          const end = el.selectionEnd ?? 0
          const selected = brainDump.slice(start, end)
          const insert = selected ? `${before}${selected}${after}` : `${before}${after}`
          const next = brainDump.slice(0, start) + insert + brainDump.slice(end)
          setBrainDump(next)
          requestAnimationFrame(() => {
            el.focus()
            const pos = start + insert.length
            el.setSelectionRange(pos, pos)
          })
        }
        const chartMoreMenu = (
          <details className="notes-more-dropdown">
            <summary className="soft-btn notes-more-summary">More</summary>
            <div className="notes-more-panel">
              <button
                type="button"
                className="soft-btn notes-more-item"
                onClick={() => void loadLatestNoteForClient(selectedClientId)}
              >
                Load latest
              </button>
              <button
                type="button"
                className="soft-btn notes-more-item"
                disabled={!noteId || !isSigned}
                onClick={() => setIsUnlockConfirmOpen(true)}
              >
                Unlock
              </button>
              <button
                type="button"
                className="soft-btn notes-more-item"
                onClick={() => void deleteCurrentNote()}
              >
                Delete
              </button>
              <button
                type="button"
                className="soft-btn notes-more-item"
                onClick={() => void restoreCurrentDeletedNote()}
              >
                Restore deleted
              </button>
              <button
                type="button"
                className="soft-btn notes-more-item"
                onClick={() => setNotesAdvancedOpen(true)}
              >
                Custom instructions
              </button>
              <button
                type="button"
                className="soft-btn notes-more-item"
                onClick={() => {
                  setSignatureModalNonce((n) => n + 1)
                  setSignatureModalOpen(true)
                }}
              >
                My signature
              </button>
            </div>
          </details>
        )
        return (
          <section
            className={`page notes-page notes-ui${layout === 'session' ? ' notes-page--session' : ' notes-page--chart'}`}
          >
            {notesAdvancedOpen ? (
              <div
                className="modal-overlay notes-advanced-overlay"
                role="presentation"
                onClick={() => setNotesAdvancedOpen(false)}
              >
                <section
                  className="modal-card notes-advanced-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Advanced note settings"
                  onClick={(e) => e.stopPropagation()}
                >
                  <h2>Advanced settings</h2>
                  <p className="field-help">
                    Custom instructions are appended to local AI prompts when present.
                    No cloud.
                  </p>
                  <label className="field">
                    <span>Custom style instructions (optional)</span>
                    <textarea
                      value={customStyleInstructions}
                      onChange={(event) =>
                        setCustomStyleInstructions(event.target.value)
                      }
                      readOnly={isSigned}
                      className="text-area small"
                      placeholder="Tone, structure, or wording preferences…"
                      rows={5}
                    />
                  </label>
                  {import.meta.env.DEV ? (
                    <label className="field inline-field">
                      <span>Show extracted clinical data</span>
                      <input
                        type="checkbox"
                        checked={showExtractedData}
                        onChange={(event) => setShowExtractedData(event.target.checked)}
                      />
                    </label>
                  ) : null}
                  <div className="button-row">
                    <button
                      type="button"
                      className="soft-btn primary-btn"
                      onClick={() => setNotesAdvancedOpen(false)}
                    >
                      Done
                    </button>
                  </div>
                </section>
              </div>
            ) : null}
            <div
              className={`notes-page-inner${layout === 'session' ? ' notes-page-inner--session' : ' notes-page-inner--chart'}`}
            >
              <div
                className="notes-session-main-column notes-session-main-column--mock"
              >
                  <h1 className="notes-mock-page-title">Notes</h1>

                  <article className="notes-toolbar-card">
                    <div className="notes-toolbar-card__row notes-toolbar-card__row--controls">
                      <label className="notes-mock-field">
                        <span className="notes-mock-field__label">Client</span>
                        <select
                          value={selectedClientId}
                          onChange={(event) => {
                            const id = event.target.value
                            setSelectedClientId(id)
                            void loadLatestNoteForClient(id)
                          }}
                          className="text-input notes-mock-select"
                          disabled={isSigned}
                          aria-label="Client"
                        >
                          <option value="">Select client</option>
                          {clients.map((client) => (
                            <option key={client.id} value={client.id}>
                              {client.preferred_name || client.name || 'Client'}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="notes-mock-field">
                        <span className="notes-mock-field__label">Note type</span>
                        {chartNoteFormatSelect}
                      </label>
                      <label className="notes-mock-field">
                        <span className="notes-mock-field__label">Template</span>
                        {chartNoteTemplateSelect}
                      </label>
                      <label className="notes-mock-field">
                        <span className="notes-mock-field__label">Style</span>
                        {chartNoteStyleSelect}
                      </label>
                      <div className="notes-toolbar-card__actions">
                        <button
                          type="button"
                          className="soft-btn notes-mock-btn-secondary"
                          disabled={isSigned || isSavingNote}
                          onClick={() => void saveCurrentNote(false)}
                        >
                          {isSavingNote ? 'Saving…' : 'Save'}
                        </button>
                        <button
                          type="button"
                          className="soft-btn notes-mock-btn-secondary"
                          disabled={isSigned || isSavingNote}
                          title={
                            noteId
                              ? undefined
                              : 'Saves this note first if it is new, then signs and locks it.'
                          }
                          onClick={() => void signCurrentNote()}
                        >
                          Sign
                        </button>
                        {chartMoreMenu}
                      </div>
                    </div>
                    <div className="notes-toolbar-card__row notes-toolbar-card__row--meta" aria-live="polite">
                      <span
                        className={`notes-meta-state ${isSigned ? 'notes-meta-state--signed' : 'notes-meta-state--draft'}`}
                      >
                        {isSigned ? 'Signed' : 'Draft'}
                      </span>
                      <span className="notes-meta-sep" aria-hidden="true">
                        ·
                      </span>
                      <span>{autosaveLabel}</span>
                      <span className="notes-meta-sep" aria-hidden="true">
                        ·
                      </span>
                      <span>
                        {lastSavedAt
                          ? `Last updated: ${new Date(lastSavedAt * 1000).toLocaleString()}`
                          : 'Last updated: just now'}
                      </span>
                      <span className="notes-meta-sep" aria-hidden="true">
                        ·
                      </span>
                      <span className="notes-meta-id">Note ID: {noteId ?? '—'}</span>
                      {deletedNoteId ? (
                        <>
                          <span className="notes-meta-sep" aria-hidden="true">
                            ·
                          </span>
                          <span>Deleted {deletedNoteId}</span>
                        </>
                      ) : null}
                    </div>
                  </article>

                  <nav className="notes-mock-tabs" aria-label="Note mode">
                    <button
                      type="button"
                      className={`notes-mock-tab ${noteEditorMode === 'brain_dump' ? 'is-active' : ''}`}
                      disabled={isSigned}
                      onClick={() => {
                        setNoteEditorMode('brain_dump')
                        brainDumpCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                    >
                      Brain dump
                    </button>
                    <button
                      type="button"
                      className={`notes-mock-tab ${noteEditorMode === 'clinical_note' ? 'is-active' : ''}`}
                      disabled={isSigned}
                      onClick={() => {
                        setNoteEditorMode('clinical_note')
                        clinicalCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                    >
                      Clinical note
                    </button>
                  </nav>

                  {!isSigned ? (
                    <section className="notes-treatment-plan-strip" aria-label="Treatment plan addressed">
                      <div className="notes-treatment-plan-strip__head">
                        <h3 className="notes-treatment-plan-strip__title">Treatment plan addressed</h3>
                        <span className="notes-treatment-plan-strip__hint">
                          Saves with the note · also in Clinical Compass →
                        </span>
                      </div>
                      <label className="notes-treatment-plan-strip__summary field">
                        <span className="notes-treatment-plan-strip__summary-label">Session summary (optional)</span>
                        <textarea
                          value={treatmentPlanAddressed}
                          onChange={(event) => setTreatmentPlanAddressed(event.target.value)}
                          readOnly={isSigned}
                          className="text-area small"
                          rows={2}
                          placeholder="What treatment plan work was addressed?"
                        />
                      </label>
                      {planLinkTargets.goals.length === 0 ? (
                        <p className="field-help">No active goals on file. Add them under Care → Treatment plan.</p>
                      ) : (
                        <ul className="notes-treatment-plan-strip__goals">
                          {planLinkTargets.goals.slice(0, 8).map((goal) => (
                            <li key={goal.id}>
                              <label className="notes-treatment-plan-strip__goal">
                                <input
                                  type="checkbox"
                                  disabled={isSigned}
                                  checked={linkedGoalIds.includes(goal.id)}
                                  onChange={(event) => {
                                    setLinkedGoalIds((prev) =>
                                      event.target.checked
                                        ? [...prev, goal.id]
                                        : prev.filter((id) => id !== goal.id),
                                    )
                                  }}
                                />
                                <span>
                                  <strong>{goal.title}</strong>
                                  <em> ({goal.plan_title})</em>
                                </span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  ) : null}

              {isSigned ? (
                <div className="note-signature-attestation" role="status">
                  <p className="note-signature-attestation__label">
                    Electronically signed
                  </p>
                  <p className="note-signature-attestation__time">
                    {noteSignedAt != null
                      ? new Date(noteSignedAt * 1000).toLocaleString()
                      : lastSavedAt != null
                        ? new Date(lastSavedAt * 1000).toLocaleString()
                        : '—'}
                  </p>
                  {therapistSignature?.text?.trim() ? (
                    <p
                      className="note-signature-attestation__script"
                      style={{
                        fontFamily: signatureFontFamily(therapistSignature.fontKey),
                      }}
                    >
                      {therapistSignature.text.trim()}
                    </p>
                  ) : (
                    <p className="note-signature-attestation__no-sig">
                      No signature on this device. Add one via “My signature…” or
                      Settings.
                    </p>
                  )}
                </div>
              ) : null}

              <div className="notes-editor-workspace notes-editor-workspace--chart">
                  <div className="notes-mock-stack">
                    <article
                      ref={brainDumpCardRef}
                      id="notes-brain-dump-card"
                      className="notes-mock-card"
                      aria-label="Brain dump"
                    >
                      <header className="notes-mock-card__header notes-mock-card__header--split">
                        <div className="notes-mock-card__header-text">
                          <h2 className="notes-mock-card__title">Brain dump</h2>
                          <p className="notes-mock-card__subtitle">
                            Messy thoughts are okay. Capture what stood out.
                          </p>
                        </div>
                        <div
                          className="notes-brain-dump-input-toggle notes-mock-input-toggle"
                          role="group"
                          aria-label="Capture input type"
                        >
                            <button
                              type="button"
                              className={`notes-brain-dump-input-btn ${brainDumpInputMode === 'text' ? 'is-active' : ''}`}
                              disabled={isSigned}
                              onClick={() => {
                                if (isRecording) stopRecording()
                                setBrainDumpInputMode('text')
                              }}
                            >
                              Text
                            </button>
                            <button
                              type="button"
                              className={`notes-brain-dump-input-btn ${brainDumpInputMode === 'audio' ? 'is-active' : ''}`}
                              disabled={isSigned}
                              onClick={() => setBrainDumpInputMode('audio')}
                            >
                              Audio
                            </button>
                          </div>
                      </header>

                      <div className="notes-mock-richtext-toolbar" role="toolbar" aria-label="Formatting">
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Bold" onClick={() => wrapBrainDumpSelection('**', '**')}>B</button>
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Italic" onClick={() => wrapBrainDumpSelection('_', '_')}>I</button>
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Strikethrough" onClick={() => wrapBrainDumpSelection('~~', '~~')}>S</button>
                        <span className="notes-mock-rt-sep" aria-hidden="true" />
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Bullet list" onClick={() => wrapBrainDumpSelection('- ')}>•</button>
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Numbered list" onClick={() => wrapBrainDumpSelection('1. ')}>1.</button>
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Blockquote" onClick={() => wrapBrainDumpSelection('> ')} aria-label="Blockquote">❝</button>
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Link" onClick={() => wrapBrainDumpSelection('[', '](url)')}>🔗</button>
                        <span className="notes-mock-rt-sep" aria-hidden="true" />
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Horizontal rule" onClick={() => wrapBrainDumpSelection('\n---\n')}>—</button>
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Image" onClick={() => wrapBrainDumpSelection('![', '](url)')}>🖼</button>
                        <span className="notes-mock-rt-sep" aria-hidden="true" />
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Undo" onClick={() => { const el = brainDumpRef.current; if (el) { document.execCommand('undo'); el.focus() } }}>↶</button>
                        <button type="button" className="notes-mock-rt-btn" disabled={isSigned} title="Redo" onClick={() => { const el = brainDumpRef.current; if (el) { document.execCommand('redo'); el.focus() } }}>↷</button>
                        <button type="button" className="notes-mock-rt-btn notes-mock-rt-btn--ai" disabled={isSigned || smartNotesReady !== true} title="AI assist" onClick={() => void generateSoapFromBrainDump()} aria-label="AI assist">⚡</button>
                      </div>

                      <div className="notes-mock-editor-surface">
                        {brainDumpInputMode === 'text' ? (
                          <textarea
                            ref={brainDumpRef}
                            value={brainDump}
                            onChange={(event) => setBrainDump(event.target.value)}
                            placeholder="Capture session themes, symptoms, interventions, observations, client reflections, and follow-up considerations…"
                            readOnly={isSigned}
                            className="text-area notes-mock-editor"
                          />
                        ) : (
                          <div className="notes-brain-dump-audio-panel notes-mock-audio-panel">
                            {isRecording ? (
                              <div className="notes-brain-dump-audio-active">
                                <div className="notes-recording-row">
                                  <span className="notes-recording-indicator" aria-hidden="true" />
                                  <span className="notes-recording-label">Recording…</span>
                                </div>
                                <button type="button" className="soft-btn" disabled={isSigned} onClick={stopRecording}>Stop</button>
                              </div>
                            ) : null}
                            {!isRecording && !audioBlob ? (
                              <div className="notes-brain-dump-audio-idle">
                                <button type="button" className="soft-btn" disabled={isSigned || isTranscribingAudio} onClick={() => void startRecording()}>Start recording</button>
                                <p className="notes-brain-dump-audio-hint field-help">Audio stays on this device. Transcription is AI-assisted—review before saving.</p>
                              </div>
                            ) : null}
                            {!isRecording && audioBlob ? (
                              <div className="notes-brain-dump-audio-ready">
                                <p className="notes-brain-dump-audio-ready-label">Audio ready</p>
                                <div className="notes-brain-dump-audio-actions button-row">
                                  <button type="button" className="soft-btn" disabled={isSigned || isTranscribingAudio} onClick={() => void transcribeAudio()}>{isTranscribingAudio ? 'Transcribing…' : 'Transcribe'}</button>
                                  <button type="button" className="soft-btn" disabled={isSigned || isTranscribingAudio} onClick={discardBrainDumpAudio}>Discard</button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>

                      {smartNotesReady !== true ? (
                        <p className="field-help notes-inline-setup-hint notes-mock-card__hint" role="status">
                          Local note generation needs one-time setup in Settings → Advanced Smart Notes.{' '}
                          <button type="button" className="link-btn" onClick={openSmartNotesSetup}>Open setup</button>
                        </p>
                      ) : null}

                      <footer className="notes-mock-card__footer">
                        <button
                          type="button"
                          className="soft-btn primary-btn notes-mock-organize-btn"
                          disabled={isGeneratingSoap || isSigned || smartNotesReady !== true}
                          onClick={() => void generateSoapFromBrainDump()}
                        >
                          {isGeneratingSoap ? 'Organizing…' : 'Organize session →'}
                        </button>
                      </footer>
                    </article>

                    <article
                      ref={clinicalCardRef}
                      id="notes-clinical-card"
                      className="notes-mock-card notes-mock-card--clinical"
                      aria-label="Clinical note"
                    >
                      <header className="notes-mock-card__header">
                        <div>
                          <h2 className="notes-mock-card__title">Clinical note (SOAP)</h2>
                          <p className="notes-mock-card__subtitle">
                            AI-assisted structure. Review and edit before saving.
                          </p>
                        </div>
                      </header>
                      <div className="notes-mock-clinical-body">{renderClinicalNoteBody()}</div>
                    </article>
                  </div>

              </div>

              <details className="notes-mock-tools">
                  <summary className="notes-mock-tools__summary">Note history &amp; tools</summary>
                  {renderNotesToolsStack()}
                </details>
              </div>
            </div>
          </section>
        )
  }
  const pageContent = () => {
    switch (activePage) {
      case 'dashboard': {
        const hourNow = new Date().getHours()
        const greeting = hourNow < 12 ? 'Good morning' : hourNow < 18 ? 'Good afternoon' : 'Good evening'
        const nextSession =
          todayAppointments.find((appt) => appt.start_time * 1000 >= Date.now()) ?? todayAppointments[0]
        return (
          <DashboardPage
            greeting={greeting}
            nextSession={nextSession}
            todayAppointments={todayAppointments}
            upcomingAppointments={upcomingAppointments}
            unsignedNotes={unsignedNotes}
            duePlanReviews={duePlanReviews}
            clientCount={clients.length}
            getClientDisplayName={getClientDisplayName}
            onOpenSchedule={() => {
              setActiveToolId('schedule')
              setActivePage('schedule')
            }}
            onNewClient={() => {
              setActiveToolId('clients')
              setActivePage('clients')
            }}
            onOpenClients={() => setActivePage('clients')}
            onOpenAppointment={(appt) => {
              const full =
                todayAppointments.find((a) => a.id === appt.id) ??
                upcomingAppointments.find((a) => a.id === appt.id)
              if (full) openAppointmentDetailView(full)
            }}
            onOpenNote={(clientId, noteId) => {
              void openSessionForClient(clientId, { noteId })
            }}
            onOpenPlanReview={(planId, clientId) => {
              setTreatmentPlanJumpPlanId(planId)
              openClientChart(clientId, 'care')
              setActiveCareSubTab('plan')
            }}
          />
        )
      }
      case 'schedule':
        return (
          <SchedulePage
            clients={clients}
            setStatus={setStatus}
            onOpenAppointmentDetail={openAppointmentDetailView}
            onAfterCreateSessionNote={async (noteId, clientId) => {
              await openSessionForClient(clientId, { noteId })
            }}
          />
        )
      case 'clients':
        return (
          <section className="page">
            <div className="page-title-row">
              <img src="/icons/clients.png" alt="" className="page-title-icon" />
              <h1>Clients</h1>
            </div>
            <p className="page-intro">
              Search your client directory, open a chart, or add someone new.
            </p>
            <div className="button-row">
              <button
                type="button"
                className="soft-btn primary-btn"
                onClick={() => {
                  resetClientForm()
                  setClientModalOpen(true)
                }}
              >
                + New client
              </button>
              <button
                type="button"
                className="soft-btn"
                disabled={isClientsLoading}
                onClick={() => void loadClients()}
              >
                {isClientsLoading ? 'Refreshing...' : 'Refresh list'}
              </button>
            </div>
            <section className="clients-flat-list-wrap">
              <label className="field">
                <span>Search</span>
                <input
                  value={clientSearchQuery}
                  onChange={(event) => setClientSearchQuery(event.target.value)}
                  className="text-input"
                  placeholder="Search clients..."
                />
              </label>
              {isClientsLoading ? (
                <p>Loading clients...</p>
              ) : filteredClients.length === 0 ? (
                <p>No clients yet. Add your first client.</p>
              ) : (
                <ul className="simple-list compact clients-flat-list">
                  {filteredClients.map((client) => {
                    const meta = clientRowMetaById[client.id]
                    const displayName = client.preferred_name || client.name
                    return (
                      <li key={client.id}>
                        <div
                          role="button"
                          tabIndex={0}
                          className={`clients-flat-row ${selectedClientId === client.id ? 'is-active' : ''}`}
                          onClick={() => {
                            openClientChart(client.id, 'overview')
                            setStatus(`Selected ${displayName}.`)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              openClientChart(client.id, 'overview')
                              setStatus(`Selected ${displayName}.`)
                            }
                          }}
                        >
                          <div className="clients-flat-main">
                            <div className="clients-flat-topline">
                              <span className="clients-row-name">{displayName}</span>
                              <span className="clients-row-pronouns">{client.pronouns || '—'}</span>
                              <span className="clients-flat-status">Active</span>
                            </div>
                            <div className="clients-flat-subline">
                              <span className="clients-row-meta">
                                Last note:{' '}
                                {meta?.lastNoteUpdatedAt
                                  ? new Date(meta.lastNoteUpdatedAt * 1000).toLocaleDateString()
                                  : '—'}
                              </span>
                              <span className="clients-row-meta">
                                Next session:{' '}
                                {meta?.nextSessionStart
                                  ? `${new Date(meta.nextSessionStart * 1000).toLocaleDateString()} ${new Date(
                                      meta.nextSessionStart * 1000,
                                    ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                                  : '—'}
                              </span>
                            </div>
                          </div>
                          <div className="clients-flat-actions">
                            <button
                              type="button"
                              className="soft-btn"
                              onClick={(e) => {
                                e.stopPropagation()
                                openClientChart(client.id, 'overview')
                              }}
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              className="soft-btn"
                              onClick={(e) => {
                                e.stopPropagation()
                                void openSessionForClient(client.id)
                              }}
                            >
                              New note
                            </button>
                            <button
                              type="button"
                              className="soft-btn"
                              onClick={(e) => {
                                e.stopPropagation()
                                setActiveToolId('schedule')
                                setActivePage('schedule')
                              }}
                            >
                              Schedule
                            </button>
                          </div>
                          <details
                              className="clients-row-more"
                              onClick={(e) => {
                                e.stopPropagation()
                              }}
                            >
                              <summary className="soft-btn">More</summary>
                              <div className="clients-row-more-menu">
                                <button type="button" className="soft-btn" onClick={() => startEditClient(client)}>
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="soft-btn danger-btn"
                                  onClick={() => void removeClient(client.id)}
                                >
                                  Delete
                                </button>
                              </div>
                          </details>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
            <section>
                <h2>Archived clients</h2>
                {deletedClients.length === 0 ? (
                  <p>No archived clients.</p>
                ) : (
                  <ul className="simple-list compact">
                    {deletedClients.map((client) => (
                      <li key={client.id} className="list-row">
                        <span>{client.preferred_name || client.name}</span>
                        <button
                          type="button"
                          className="soft-btn"
                          onClick={() => void restoreDeletedClient(client.id)}
                        >
                          Restore
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
            </section>
            {clientModalOpen ? (
              <div className="modal-overlay" role="presentation">
                <section className="modal-card" role="dialog" aria-modal="true" aria-label="Client form">
                  <article ref={clientFormSectionRef}>
                    <h2>{editingClientId ? 'Edit Client' : 'New Client'}</h2>
                    <form onSubmit={handleClientFormSubmit}>
                      {clientFormError ? (
                        <p
                          id="client-form-feedback"
                          className="client-form-notice client-form-notice--error"
                          role="alert"
                        >
                          {clientFormError}
                        </p>
                      ) : null}
                      {clientFormSuccess ? (
                        <p className="client-form-notice client-form-notice--success">{clientFormSuccess}</p>
                      ) : null}
                      <div className="field-row">
                        <label className="field">
                          <span>Name</span>
                          <input
                            id="client-form-name"
                            name="client_name"
                            value={nameInput}
                            onChange={(event) => {
                              setClientFormError(null)
                              setNameInput(event.target.value)
                            }}
                            className="text-input"
                            required
                            aria-invalid={clientFormError != null}
                            aria-describedby={clientFormError ? 'client-form-feedback' : undefined}
                          />
                        </label>
                        <label className="field">
                          <span>Preferred name</span>
                          <input
                            value={preferredNameInput}
                            onChange={(event) => setPreferredNameInput(event.target.value)}
                            className="text-input"
                          />
                        </label>
                        <label className="field">
                          <span>Pronouns</span>
                          <input
                            value={pronounsInput}
                            onChange={(event) => setPronounsInput(event.target.value)}
                            className="text-input"
                          />
                        </label>
                        <label className="field">
                          <span>Date of birth (optional)</span>
                          <input
                            type="date"
                            value={dateOfBirthInput}
                            onChange={(event) => setDateOfBirthInput(event.target.value)}
                            className="text-input"
                          />
                        </label>
                        <label className="field">
                          <span>Contact info</span>
                          <input
                            value={contactInput}
                            onChange={(event) => setContactInput(event.target.value)}
                            className="text-input"
                          />
                        </label>
                        <label className="field">
                          <span>Notes</span>
                          <textarea
                            value={clientNotesInput}
                            onChange={(event) => setClientNotesInput(event.target.value)}
                            className="text-input"
                            rows={3}
                          />
                        </label>
                      </div>
                      <div className="button-row">
                        <button type="submit" className="soft-btn primary-btn">
                          {editingClientId ? 'Update client' : 'Create client'}
                        </button>
                        <button type="button" className="soft-btn" onClick={resetClientForm}>
                          Clear form
                        </button>
                        <button
                          type="button"
                          className="soft-btn"
                          onClick={() => {
                            setClientModalOpen(false)
                            resetClientForm()
                          }}
                        >
                          Close
                        </button>
                      </div>
                    </form>
                  </article>
                </section>
              </div>
            ) : null}
          </section>
        )
      case 'client-chart':
        if (!selectedClientId.trim()) {
          return (
            <section className="page">
              <p className="field-help">Select a client from the directory to open the chart.</p>
              <button type="button" className="soft-btn" onClick={() => setActivePage('clients')}>
                Go to Clients
              </button>
            </section>
          )
        }
        switch (activeChartTabId) {
          case 'overview':
            return renderWithCompassPanel(
              <ClientSummaryPage
                clients={clients}
                selectedClientId={selectedClientId}
                setSelectedClientId={setSelectedClientId}
                setStatus={setStatus}
                embedded
                chartSection="overview"
                onStartSession={(clientId) => {
                  void openSessionForClient(clientId)
                }}
                onNewNote={(clientId) => {
                  setActiveChartTabId('sessions')
                  setActiveNotesSection('all')
                  void openSessionForClient(clientId)
                }}
                onOpenCare={() => {
                  setActiveChartTabId('care')
                  setActiveCareSubTab('plan')
                }}
                onOpenDocuments={() => {
                  setActiveChartTabId('documents')
                }}
              />,
            )
          case 'sessions':
            if (activeNotesSection !== 'all') {
              return renderWithCompassPanel(
                <section className="page workspace-sessions-page">
                  <h2 className="client-chart-tab-heading">Sessions</h2>
                  <div className="button-row workspace-sub-nav">
                    <button
                      type="button"
                      className="soft-btn pill-btn active"
                      onClick={() => setActiveNotesSection('all')}
                    >
                      All notes
                    </button>
                    <button
                      type="button"
                      className={`soft-btn pill-btn ${activeNotesSection === 'drafts' ? 'active' : ''}`}
                      onClick={() => setActiveNotesSection('drafts')}
                    >
                      Drafts
                    </button>
                    <button
                      type="button"
                      className={`soft-btn pill-btn ${activeNotesSection === 'history' ? 'active' : ''}`}
                      onClick={() => setActiveNotesSection('history')}
                    >
                      Signed
                    </button>
                  </div>
                  <article className="card notes-list-card">
                    {filteredClientNotes.length === 0 ? (
                      <p className="field-help">
                        {activeNotesSection === 'drafts'
                          ? 'No draft notes for this client.'
                          : 'No signed notes for this client.'}
                      </p>
                    ) : (
                      <ul className="notes-client-list">
                        {filteredClientNotes.map((note) => (
                          <li key={note.id}>
                            <button
                              type="button"
                              className="notes-client-list__item"
                              onClick={() => void openClientNoteFromList(note.id)}
                            >
                              <span className="notes-client-list__title">
                                {note.note_format || 'Note'}
                                {note.progress_summary.trim()
                                  ? ` — ${note.progress_summary.trim().slice(0, 48)}${note.progress_summary.trim().length > 48 ? '…' : ''}`
                                  : ''}
                              </span>
                              <span className="notes-client-list__meta">
                                Updated {new Date(note.updated_at * 1000).toLocaleString()}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <button type="button" className="soft-btn" onClick={() => setActiveNotesSection('all')}>
                      {filteredClientNotes.length > 0 ? 'New note' : 'Open all notes'}
                    </button>
                  </article>
                </section>,
                {notesContextRail: true},
              )
            }
            return renderWithCompassPanel(buildNotesWorkspace('chart'), {notesContextRail: true})
          case 'care':
            return (
              <section className="page workspace-care-page">
                <h2 className="client-chart-tab-heading">Care</h2>
                <div className="button-row workspace-sub-nav">
                  <button
                    type="button"
                    className={`soft-btn pill-btn ${activeCareSubTab === 'plan' ? 'active' : ''}`}
                    onClick={() => setActiveCareSubTab('plan')}
                  >
                    Treatment plan
                  </button>
                  <button
                    type="button"
                    className={`soft-btn pill-btn ${activeCareSubTab === 'timeline' ? 'active' : ''}`}
                    onClick={() => setActiveCareSubTab('timeline')}
                  >
                    Timeline
                  </button>
                  <button
                    type="button"
                    className={`soft-btn pill-btn ${activeCareSubTab === 'compass' ? 'active' : ''}`}
                    onClick={() => setActiveCareSubTab('compass')}
                  >
                    Clinical Compass
                  </button>
                </div>
                {activeCareSubTab === 'plan' ? (
                  <TreatmentPlanPage
                    clients={clients}
                    selectedClientId={selectedClientId}
                    setSelectedClientId={setSelectedClientId}
                    setStatus={setStatus}
                    onAuditRefresh={() => void loadAuditLogs()}
                    jumpToPlanId={treatmentPlanJumpPlanId}
                    onJumpToPlanIdConsumed={() => setTreatmentPlanJumpPlanId(null)}
                  />
                ) : activeCareSubTab === 'timeline' ? (
                  <ClientSummaryPage
                    clients={clients}
                    selectedClientId={selectedClientId}
                    setSelectedClientId={setSelectedClientId}
                    setStatus={setStatus}
                    embedded
                    chartSection="timeline"
                  />
                ) : (
                  <ClinicalCompassPage
                    clients={clients.map((c) => ({ id: c.id, full_name: c.full_name }))}
                    selectedClientId={selectedClientId}
                    setSelectedClientId={setSelectedClientId}
                    setStatus={setStatus}
                    onAuditRefresh={() => void loadAuditLogs()}
                    onNoteRefresh={async () => {}}
                  />
                )}
              </section>
            )
          case 'documents':
            return (
              <section className="page workspace-documents-page">
                <h2 className="client-chart-tab-heading">Documents</h2>
                <ClientFormsPage
                  clientId={selectedClientId}
                  setStatus={setStatus}
                  onAuditRefresh={() => void loadAuditLogs()}
                />
              </section>
            )
          case 'billing':
            return (
              <InsuranceBillingPage
                clients={clients}
                lockedClientId={selectedClientId}
                setStatus={setStatus}
              />
            )
          case 'admin':
            return (
              <section className="page workspace-admin-page">
                <h2 className="client-chart-tab-heading">Admin</h2>
                <SchedulePage
                  clients={clients}
                  setStatus={setStatus}
                  lockedClientId={selectedClientId}
                  embedded
                  onAfterCreateSessionNote={async (noteId) => {
                    setActiveChartTabId('sessions')
                    setActiveNotesSection('all')
                    await loadSessionNoteById(noteId)
                  }}
                />
              </section>
            )
          default:
            return null
        }
      case 'session':
        return renderWithCompassPanel(buildNotesWorkspace('chart'), {
          notesContextRail: true,
        })
      case 'appointment-detail': {
        const appt = appointmentDetail
        if (!appt?.id) {
          return (
            <section className="page">
              <p className="field-help">No appointment selected.</p>
              <button type="button" className="soft-btn" onClick={() => setActivePage('schedule')}>
                Back to schedule
              </button>
            </section>
          )
        }
        const clientName = getClientDisplayName(appt.client_id)
        const start = new Date(appt.start_time * 1000)
        const end = new Date(appt.end_time * 1000)
        return (
          <section className="page appointment-detail-page">
            <div className="page-title-row">
              <img src="/icons/schedule.png" alt="" className="page-title-icon" />
              <h1>Appointment</h1>
            </div>
            <article className="card">
              <h2>{appt.title.trim() || 'Session'}</h2>
              <ul className="simple-list compact">
                <li>
                  <strong>Client:</strong> {clientName}
                </li>
                <li>
                  <strong>When:</strong> {start.toLocaleString()} — {end.toLocaleString()}
                </li>
                <li>
                  <strong>Type:</strong> {appt.appointment_type.trim() || '—'}
                </li>
                <li>
                  <strong>Location:</strong> {appt.location.trim() || '—'}
                </li>
                <li>
                  <strong>Status:</strong> {appt.status}
                </li>
              </ul>
              {appt.memo.trim() ? (
                <p className="field-help">
                  <strong>Memo:</strong> {appt.memo}
                </p>
              ) : null}
              <div className="button-row">
                <button
                  type="button"
                  className="soft-btn primary-btn"
                  onClick={() => void openSessionForClient(appt.client_id, { appointment: appt })}
                >
                  Open session
                </button>
                <button
                  type="button"
                  className="soft-btn"
                  onClick={() => {
                    openClientChart(appt.client_id, 'overview')
                  }}
                >
                  Open client chart
                </button>
                <button
                  type="button"
                  className="soft-btn"
                  onClick={() => {
                    setAppointmentDetail(null)
                    setActivePage('schedule')
                  }}
                >
                  Back to schedule
                </button>
              </div>
            </article>
          </section>
        )
      }
      case 'clinical-compass':
        return (
          <section className="page">
            <div className="page-title-row">
              <img src="/icons/clinical-compass.png" alt="" className="page-title-icon" />
              <h1>Clinical Compass</h1>
            </div>
            <p className="page-intro">
              Clinical Compass now appears as a contextual side panel beside notes, treatment plan,
              and client chart views.
            </p>
            <article className="card">
              <p className="field-help">
                Open a client chart, notes workspace, or treatment plan to use the contextual
                assistant panel.
              </p>
              <button
                type="button"
                className="soft-btn"
                onClick={() => {
                  setCompassFocusTopicId(null)
                  setActivePage('clients')
                }}
              >
                Go to Clients
              </button>
            </article>
          </section>
        )
      case 'forms-library':
        return (
          <FormsLibraryPage
            setStatus={setStatus}
            onAuditRefresh={() => void loadAuditLogs()}
          />
        )
      case 'insurance-billing':
        return (
          <InsuranceBillingPage
            clients={clients}
            setStatus={setStatus}
          />
        )
      case 'settings':
        return (
          <section className="page">
            <div className="page-title-row">
              <img src="/icons/settings.png" alt="" className="page-title-icon" />
              <h1>Settings</h1>
            </div>
            <p className="page-intro">
              Basic app preferences and local-only configuration.
            </p>
            <div className="grid">
              <article className="card">
                <h2>Forms Library</h2>
                <p className="field-help">
                  Manage reusable form templates for consent, intake, billing, and other practice
                  paperwork. Stored only in your local database.
                </p>
                <div className="button-row">
                  <button
                    type="button"
                    className="soft-btn primary-btn"
                    onClick={() => {
                      setActiveToolId('forms-library')
                      setActivePage('forms-library')
                    }}
                  >
                    Open Forms Library
                  </button>
                </div>
              </article>
              <article className="card">
                <h2>Billing</h2>
                <p className="field-help">
                  Sessions to bill, claims, and insurance payments — from the billing workbench.
                </p>
                <div className="button-row">
                  <button
                    type="button"
                    className="soft-btn primary-btn"
                    onClick={() => {
                      setActiveToolId('insurance-billing')
                      setActivePage('insurance-billing')
                    }}
                  >
                    Open billing workbench
                  </button>
                </div>
              </article>
              <article className="card">
                <h2>Billing integrations</h2>
                <p className="field-help">
                  Clearinghouse connection for claim submission and eligibility (test/stub mode in
                  this build).
                </p>
                <BillingIntegrationsSettings setStatus={setStatus} />
              </article>
              <article className="card">
                <h2>Therapist signature</h2>
                <p className="field-help">
                  Script-style name shown when you sign a session note, with the
                  sign time from the note record. Stored only in this
                  browser&apos;s local storage on this device.
                </p>
                {therapistSignature?.text?.trim() ? (
                  <div className="therapist-signature-preview-wrap">
                    <p
                      className="therapist-signature-preview-script"
                      style={{
                        fontFamily: signatureFontFamily(therapistSignature.fontKey),
                      }}
                    >
                      {therapistSignature.text.trim()}
                    </p>
                  </div>
                ) : (
                  <p className="field-help">No signature saved yet.</p>
                )}
                <div className="button-row">
                  <button
                    type="button"
                    className="soft-btn primary-btn"
                    onClick={() => {
                      setSignatureModalNonce((n) => n + 1)
                      setSignatureModalOpen(true)
                    }}
                  >
                    {therapistSignature?.text?.trim()
                      ? 'Create or change signature'
                      : 'Create signature'}
                  </button>
                  <button
                    type="button"
                    className="soft-btn"
                    disabled={!therapistSignature?.text?.trim()}
                    onClick={() => {
                      if (
                        !window.confirm(
                          'Remove the saved signature from this device?',
                        )
                      ) {
                        return
                      }
                      clearTherapistSignatureFromStorage()
                      setTherapistSignature(null)
                      setStatus('Signature cleared from this device.')
                    }}
                  >
                    Clear signature
                  </button>
                </div>
              </article>
              <PracticeAppearanceSettings setStatus={setStatus} />
              <article className="card">
                <h2>Privacy mode</h2>
                <p className="field-help">
                  This MVP stores data only on this device through Tauri + SQLite.
                  No cloud services, external APIs, or remote DB connections.
                </p>
              </article>
              <article className="card">
                <h2>Advanced Smart Notes</h2>
                <p className="field-help">
                  Setup and technical troubleshooting for Smart Notes.
                </p>
                <LocalAISetupManager onReadyChange={setSmartNotesReady} defaultExpanded />
              </article>
              <article className="card">
                <h2>Recent audit log</h2>
                <div className="button-row">
                  <button
                    type="button"
                    className="soft-btn"
                    onClick={() => void loadAuditLogs()}
                  >
                    Refresh log
                  </button>
                </div>
                {auditLogs.length === 0 ? (
                  <p className="field-help">No audit entries yet.</p>
                ) : (
                  <div className="audit-table">
                    <div className="audit-head">
                      <span>Time</span>
                      <span>Entity</span>
                      <span>Action</span>
                      <span>Details</span>
                    </div>
                    {auditLogs.slice(0, 25).map((entry) => (
                      <div className="audit-row" key={entry.id}>
                        <span>{new Date(entry.created_at * 1000).toLocaleString()}</span>
                        <span>{entry.entity_type}</span>
                        <span>{entry.action}</span>
                        <span>{entry.details}</span>
                      </div>
                    ))}
                  </div>
                )}
              </article>
              <article className="card">
                <h2>Data Safety</h2>
                <p className="field-help">
                  Local-only backup and restore. Files stay on this device.
                </p>
                <ul className="simple-list compact">
                  <li>Database path: {dbInfo?.db_path ?? 'Loading...'}</li>
                  <li>Backup folder: {dbInfo?.backup_dir ?? 'Loading...'}</li>
                  <li>
                    Database size:{' '}
                    {dbInfo ? `${Math.round(dbInfo.db_size_bytes / 1024)} KB` : 'Loading...'}
                  </li>
                </ul>
                <div className="button-row">
                  <button
                    type="button"
                    className="soft-btn"
                    onClick={() => void createLocalBackup()}
                  >
                    Backup now
                  </button>
                  <button
                    type="button"
                    className="soft-btn"
                    onClick={() => void loadDbSafetyData()}
                  >
                    Refresh backups
                  </button>
                </div>
                <label className="field">
                  <span>Restore from backup</span>
                  <select
                    value={selectedBackupPath}
                    onChange={(event) => setSelectedBackupPath(event.target.value)}
                    className="text-input"
                  >
                    <option value="">Select a backup file...</option>
                    {backups.map((backup) => (
                      <option key={backup.file_path} value={backup.file_path}>
                        {backup.file_name} ({Math.round(backup.size_bytes / 1024)} KB)
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="soft-btn"
                  onClick={() => {
                    if (!selectedBackupPath) {
                      setStatus('Select a backup to restore.')
                      return
                    }
                    setIsRestoreConfirmOpen(true)
                  }}
                >
                  Restore selected backup
                </button>
              </article>
            </div>
          </section>
        )
      default:
        return null
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar toolbox ${isToolboxCollapsed ? 'collapsed' : ''}`}>
        <div className="brand">
          <p className="eyebrow">nonlinear ehr</p>
          {!isToolboxCollapsed ? (
            <>
              <h2>Therapist Toolbox</h2>
              <p className="field-help toolbox-brand-client">
                Selected client:{' '}
                {selectedClient ? selectedClient.preferred_name || selectedClient.name : 'None'}
              </p>
            </>
          ) : null}
        </div>
        <button
          type="button"
          className="soft-btn toolbox-collapse-btn"
          onClick={() => setIsToolboxCollapsed((v) => !v)}
          aria-label={isToolboxCollapsed ? 'Expand toolbox' : 'Collapse toolbox'}
        >
          {isToolboxCollapsed ? '>>' : '<<'}
        </button>
        <nav className="toolbox-nav">
          {toolboxSections.map((section) => (
            <div key={section.id} className="toolbox-section">
              {!isToolboxCollapsed ? (
                <p className="toolbox-section-label">{section.label}</p>
              ) : null}
              <div className="toolbox-tools">
                {section.tools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    className={`nav-item toolbox-tool ${highlightedToolId === tool.id ? 'active' : ''}`}
                    onClick={() => handleToolboxSelect(tool)}
                    title={tool.label}
                  >
                    <span className="toolbox-icon" aria-hidden="true">
                      <img
                        src={tool.iconPath}
                        alt=""
                        className="toolbox-icon-img"
                        onError={(event) => {
                          event.currentTarget.style.display = 'none'
                          const fallback = event.currentTarget.nextElementSibling
                          if (fallback instanceof HTMLElement) {
                            fallback.style.display = 'inline'
                          }
                        }}
                      />
                      <span className="toolbox-icon-fallback">{tool.icon}</span>
                    </span>
                    {!isToolboxCollapsed ? <span>{tool.label}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="global-search" ref={globalSearchWrapRef}>
          <label className="visually-hidden" htmlFor="global-search-input">
            Global search
          </label>
          <input
            id="global-search-input"
            ref={globalSearchInputRef}
            type="search"
            className="global-search-input"
            placeholder="Search... (Ctrl/Cmd+K)"
            autoComplete="off"
            value={globalSearchQuery}
            onChange={(e) => {
              setGlobalSearchQuery(e.target.value)
              setGlobalSearchOpen(true)
            }}
            onFocus={() => setGlobalSearchOpen(true)}
          />
          <label className="global-search-toggle">
            <input
              type="checkbox"
              checked={globalSearchIncludeArchived}
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                setGlobalSearchIncludeArchived(e.target.checked)
                setGlobalSearchOpen(true)
              }}
            />
            <span>Include archived/deleted</span>
          </label>
          {globalSearchOpen && globalSearchQuery.trim().length > 0 ? (
            <div className="global-search-panel" role="region" aria-label="Search results">
              {globalSearchLoading ? (
                <p className="global-search-muted">Searching…</p>
              ) : globalSearchHits.length === 0 ? (
                <p className="global-search-muted">No matches.</p>
              ) : (
                GLOBAL_SEARCH_GROUP_ORDER.map((kind) => {
                  const inGroup = globalSearchHits.filter((h) => h.kind === kind)
                  if (inGroup.length === 0) return null
                  const groupTitle =
                    {
                      client: 'Clients',
                      intake: 'Intake',
                      note: 'Notes',
                      treatment_plan: 'Treatment plans',
                      goal: 'Goals',
                      objective: 'Objectives',
                      intervention: 'Interventions',
                      compass: 'Clinical Compass',
                    }[kind] ?? kind
                  return (
                    <div className="global-search-group" key={kind}>
                      <div className="global-search-group-title">{groupTitle}</div>
                      <ul className="global-search-list">
                        {inGroup.map((hit) => (
                          <li key={`${hit.kind}-${hit.id}`}>
                            <button
                              type="button"
                              className="global-search-hit"
                              onClick={() => handleGlobalSearchResultClick(hit)}
                            >
                              <span className="global-search-hit-title">{hit.title}</span>
                              {hit.snippet.trim() ? (
                                <span className="global-search-hit-snippet">{hit.snippet}</span>
                              ) : null}
                              <span className="global-search-hit-meta">
                                <span className="global-search-hit-type">{hit.source_type}</span>
                                {formatSearchDate(hit.updated_at) ? (
                                  <span className="global-search-hit-date">
                                    {formatSearchDate(hit.updated_at)}
                                  </span>
                                ) : null}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })
              )}
            </div>
          ) : null}
        </div>
      </aside>
      <main className="content toolbox-main">
        <div
          className={`status-banner ${
            /failed|error|unable/i.test(status)
              ? 'status-banner--error'
              : /^ready$/i.test(status.trim())
                ? 'status-banner--idle'
                : /saved|created|updated|restored|loaded|selected|applied/i.test(status)
                  ? 'status-banner--success'
                  : 'status-banner--info'
          }`}
          role="status"
        >
          {status}
        </div>
        {isClientChartOpen ? (
          <section className="client-chart-shell">
            <div className="client-chart-head">
              <h2>
                {selectedClient ? selectedClient.preferred_name || selectedClient.name : 'Client'}
              </h2>
              <div className="button-row inline">
                <button
                  type="button"
                  className="soft-btn pill-btn"
                  onClick={() => {
                    const c = clients.find((x) => x.id === selectedClientId)
                    if (!c) {
                      setStatus('No client selected.')
                      return
                    }
                    startEditClient(c)
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="soft-btn pill-btn"
                  onClick={() => setActivePage('clients')}
                >
                  ← Clients
                </button>
              </div>
            </div>
            <div className="client-chart-tabs">
              {clientChartTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`soft-btn ${activeChartTabId === tab.id ? 'active' : ''}`}
                  onClick={() => {
                    setActiveChartTabId(tab.id)
                  }}
                >
                  {tab.iconPath ? (
                    <img src={tab.iconPath} alt="" className="client-chart-tab-icon" />
                  ) : null}
                  {tab.label}
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <div className="workspace-panel">{pageContent()}</div>
      </main>
      {isRestoreConfirmOpen ? (
        <div className="modal-overlay" role="presentation">
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm restore backup"
          >
            <h2>Confirm restore</h2>
            <p className="field-help">
              Restoring will replace the current local database with the selected
              backup file.
            </p>
            <p className="field-help">Selected backup: {selectedBackupPath}</p>
            <div className="button-row">
              <button
                type="button"
                className="soft-btn"
                ref={cancelRestoreButtonRef}
                onClick={() => setIsRestoreConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="soft-btn danger-btn"
                onClick={() => void restoreSelectedBackup()}
              >
                Yes, restore backup
              </button>
            </div>
          </section>
        </div>
      ) : null}
      <NotesLinkAppointmentModal
        open={linkAppointmentOpen}
        appointments={clientAppointments}
        linkedAppointmentId={noteLinkedAppointmentId}
        onClose={() => setLinkAppointmentOpen(false)}
        onSelect={(id) => void linkAppointmentToNote(id)}
      />
      <NotesBillingModal
        open={billingModalOpen}
        snapshot={activeLinkedBilling}
        onClose={() => setBillingModalOpen(false)}
        onSaved={(row) => {
          setLinkedApptBilling(row)
          setStatus('Billing updated for this appointment.')
        }}
      />
      {selectedClientId.trim() ? (
        <AppointmentBillingPicker
          open={apptBillingPickerOpen}
          clientId={selectedClientId}
          clientName={getClientDisplayName(selectedClientId)}
          allowedActions={apptBillingPickerActions}
          onClose={() => setApptBillingPickerOpen(false)}
          onComplete={(msg) => setStatus(msg)}
        />
      ) : null}
      <TherapistSignatureModal
        key={signatureModalNonce}
        isOpen={signatureModalOpen}
        onClose={() => setSignatureModalOpen(false)}
        initialSignature={therapistSignature}
        onSaved={(sig) => {
          try {
            saveTherapistSignatureToStorage(sig)
          } catch {
            /* quota or private mode */
          }
          setTherapistSignature(sig)
          setSignatureModalOpen(false)
          setStatus('Signature saved on this device.')
        }}
      />
      {isUnlockConfirmOpen ? (
        <div className="modal-overlay" role="presentation">
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm unlock note"
          >
            <h2>Unlock signed note?</h2>
            <p className="field-help">
              Unlocking will allow edits to a finalized note. This action is
              tracked in the audit log.
            </p>
            <div className="button-row">
              <button
                type="button"
                className="soft-btn"
                onClick={() => setIsUnlockConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="soft-btn danger-btn"
                onClick={() => void unlockCurrentNote()}
              >
                Unlock note
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {isProgressFromNotePromptOpen ? (
        <div className="modal-overlay" role="presentation">
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Update progress on linked goals and objectives"
          >
            <h2>Update progress on linked goals/objectives?</h2>
            <p className="field-help">
              Optional step after save/sign. Nothing updates unless you apply.
            </p>
            <div className="grid">
              {linkedGoalIds.map((goalId) => {
                const goal = planLinkTargets.goals.find((g) => g.id === goalId)
                const draft = goalProgressDrafts[goalId] ?? {
                  progress_status: 'in_progress',
                  progress_notes: '',
                }
                return (
                  <article className="card" key={`goal-progress-${goalId}`}>
                    <h3>{goal?.title ?? 'Linked goal'}</h3>
                    <label className="field">
                      <span>Status</span>
                      <select
                        className="text-input"
                        value={draft.progress_status}
                        onChange={(event) =>
                          setGoalProgressDrafts((prev) => ({
                            ...prev,
                            [goalId]: {
                              ...draft,
                              progress_status: event.target.value,
                            },
                          }))
                        }
                      >
                        {[
                          'not_started',
                          'in_progress',
                          'improving',
                          'maintained',
                          'completed',
                          'discontinued',
                        ].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Progress note</span>
                      <textarea
                        className="text-area small"
                        rows={2}
                        value={draft.progress_notes}
                        onChange={(event) =>
                          setGoalProgressDrafts((prev) => ({
                            ...prev,
                            [goalId]: {
                              ...draft,
                              progress_notes: event.target.value,
                            },
                          }))
                        }
                      />
                    </label>
                  </article>
                )
              })}
              {linkedObjectiveIds.map((objectiveId) => {
                const objective = planLinkTargets.objectives.find((o) => o.id === objectiveId)
                const draft = objectiveProgressDrafts[objectiveId] ?? {
                  progress_status: 'in_progress',
                  progress_notes: '',
                }
                return (
                  <article className="card" key={`objective-progress-${objectiveId}`}>
                    <h3>{objective?.title ?? 'Linked objective'}</h3>
                    <label className="field">
                      <span>Status</span>
                      <select
                        className="text-input"
                        value={draft.progress_status}
                        onChange={(event) =>
                          setObjectiveProgressDrafts((prev) => ({
                            ...prev,
                            [objectiveId]: {
                              ...draft,
                              progress_status: event.target.value,
                            },
                          }))
                        }
                      >
                        {[
                          'not_started',
                          'in_progress',
                          'improving',
                          'maintained',
                          'completed',
                          'discontinued',
                        ].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Progress note</span>
                      <textarea
                        className="text-area small"
                        rows={2}
                        value={draft.progress_notes}
                        onChange={(event) =>
                          setObjectiveProgressDrafts((prev) => ({
                            ...prev,
                            [objectiveId]: {
                              ...draft,
                              progress_notes: event.target.value,
                            },
                          }))
                        }
                      />
                    </label>
                  </article>
                )
              })}
            </div>
            <div className="button-row">
              <button
                type="button"
                className="soft-btn"
                onClick={() => {
                  setIsProgressFromNotePromptOpen(false)
                  setPendingProgressNoteId(null)
                }}
              >
                Skip for now
              </button>
              <button
                type="button"
                className="soft-btn"
                onClick={() => void applyProgressUpdatesFromNote()}
              >
                Apply progress updates
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  )
}

export default App
