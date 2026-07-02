import {
  startTransition,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  SMART_NOTES_RECOMMENDED_MODEL,
  translateSmartNotesTechnicalError,
} from './smartNotesSetup'

export type LocalAiStatusPayload = {
  status: 'not_installed' | 'not_running' | 'no_model' | 'ready'
  ollama_host: string
  configured_model: string
  installed_models: string[]
  binary_found: boolean
}

type SetupPhase =
  | 'idle'
  | 'checking'
  | 'starting_engine'
  | 'downloading_model'
  | 'verifying'
  | 'testing'
  | 'done'
  | 'error'

type StepVisualState = 'done' | 'current' | 'pending'

const OLLAMA_DOWNLOAD = 'https://ollama.com/download'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export type LocalAISetupManagerProps = {
  onReadyChange?: (ready: boolean) => void
  defaultExpanded?: boolean
  /** Increment from parent to expand this panel (e.g. “Set up Smart Notes” from the note workspace). */
  expandRequest?: number
}

function friendlyPullOrModelError(raw: string): string {
  const t = raw.toLowerCase()
  if (t.includes('network') || t.includes('download') || t.includes('model')) {
    return 'Smart Notes still needs its one-time download for drafting. Try again in a moment.'
  }
  return translateSmartNotesTechnicalError(raw)
}

function ChecklistItem({
  stepNumber,
  title,
  description,
  state,
  isAriaCurrentStep,
  children,
}: {
  stepNumber: number
  title: string
  description?: string
  state: StepVisualState
  isAriaCurrentStep: boolean
  children?: ReactNode
}) {
  return (
    <li
      className={`local-ai-setup-checklist__item local-ai-setup-checklist__item--${state}`}
      aria-current={isAriaCurrentStep ? 'step' : undefined}
    >
      <div className="local-ai-setup-checklist__marker" aria-hidden>
        {state === 'done' ? '✓' : String(stepNumber)}
      </div>
      <div className="local-ai-setup-checklist__content">
        <div className="local-ai-setup-checklist__title">{title}</div>
        {description ? (
          <p className="local-ai-setup-checklist__desc">{description}</p>
        ) : null}
        {children ? <div className="local-ai-setup-checklist__actions">{children}</div> : null}
      </div>
    </li>
  )
}

export function LocalAISetupManager({
  onReadyChange,
  defaultExpanded = true,
  expandRequest = 0,
}: LocalAISetupManagerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [aiStatus, setAiStatus] = useState<LocalAiStatusPayload | null>(null)
  const [phase, setPhase] = useState<SetupPhase>('idle')
  const [friendlyError, setFriendlyError] = useState<string | null>(null)
  const [awaitingManualInstall, setAwaitingManualInstall] = useState(false)
  const [advHost, setAdvHost] = useState('')
  const [advModel, setAdvModel] = useState('')
  const [lastTestOutput, setLastTestOutput] = useState<string | null>(null)
  const [lastTestRawError, setLastTestRawError] = useState<string | null>(null)
  const [advancedSaving, setAdvancedSaving] = useState(false)

  const runCheck = useCallback(async () => {
    setFriendlyError(null)
    setPhase('checking')
    try {
      const s = await invoke<LocalAiStatusPayload>('check_local_ai_status')
      setAiStatus(s)
      setAdvHost(s.ollama_host)
      setAdvModel(s.configured_model || SMART_NOTES_RECOMMENDED_MODEL)
      setPhase('idle')
      onReadyChange?.(s.status === 'ready')
      if (s.status !== 'not_installed') {
        setAwaitingManualInstall(false)
      }
      return s
    } catch {
      setPhase('error')
      setFriendlyError('Could not check Smart Notes status. Try again in a moment.')
      onReadyChange?.(false)
      return null
    }
  }, [onReadyChange])

  useEffect(() => {
    startTransition(() => {
      void runCheck()
    })
  }, [runCheck])

  useEffect(() => {
    if (expandRequest > 0) {
      queueMicrotask(() => setExpanded(true))
    }
  }, [expandRequest])

  const openDownloadPage = () => {
    void invoke('open_ai_engine_download_page').catch(() => {
      try {
        window.open(OLLAMA_DOWNLOAD, '_blank', 'noopener,noreferrer')
      } catch {
        /* ignore */
      }
    })
    setAwaitingManualInstall(true)
    setFriendlyError(null)
  }

  const handleCheckAgain = async () => {
    setFriendlyError(null)
    setPhase('checking')
    try {
      const snap = await invoke<LocalAiStatusPayload>('check_local_ai_status')
      setAiStatus(snap)
      if (snap.status === 'not_running') {
        setPhase('starting_engine')
        try {
          await invoke('try_start_ollama_engine')
        } catch {
          /* still poll */
        }
        for (let i = 0; i < 8; i += 1) {
          await sleep(1200)
          const next = await invoke<LocalAiStatusPayload>('check_local_ai_status')
          setAiStatus(next)
          if (next.status === 'ready' || next.status === 'no_model') {
            break
          }
        }
      }
    } catch {
      /* fall through to runCheck */
    }
    await runCheck()
  }

  const setupSmartNotes = async () => {
    setFriendlyError(null)
    setPhase('checking')
    try {
      let status = await invoke<LocalAiStatusPayload>('check_local_ai_status')
      setAiStatus(status)

      if (status.status === 'not_installed') {
        setPhase('error')
        setFriendlyError(
          'Finish installing the local AI engine using step 1, then use “I installed it — check again.”',
        )
        setExpanded(true)
        return
      }

      if (status.status === 'not_running') {
        setPhase('starting_engine')
        try {
          await invoke('try_start_ollama_engine')
        } catch {
          /* still try polling */
        }
        for (let i = 0; i < 12; i += 1) {
          await sleep(1500)
          status = await invoke<LocalAiStatusPayload>('check_local_ai_status')
          setAiStatus(status)
          if (status.status === 'ready' || status.status === 'no_model') {
            break
          }
        }
        if (status.status === 'not_running') {
          setPhase('error')
          setFriendlyError(
            'The local AI engine is not open yet. Open the engine app on your computer, then try “I installed it — check again.”',
          )
          return
        }
      }

      if (status.status === 'no_model') {
        setPhase('downloading_model')
        await invoke('set_local_ai_model', { model: SMART_NOTES_RECOMMENDED_MODEL })
        status = await invoke<LocalAiStatusPayload>('check_local_ai_status')
        setAiStatus(status)
        try {
          await invoke('pull_local_ai_model')
        } catch (e) {
          setPhase('error')
          setFriendlyError(friendlyPullOrModelError(String(e)))
          onReadyChange?.(false)
          return
        }
        status = await invoke<LocalAiStatusPayload>('check_local_ai_status')
        setAiStatus(status)
      }

      if (status.status !== 'ready') {
        setPhase('error')
        setFriendlyError(
          'Smart Notes still needs its one-time download for drafting. Try “Set up Smart Notes” again in a moment.',
        )
        onReadyChange?.(false)
        return
      }

      setPhase('verifying')
      try {
        await invoke('verify_local_ai')
      } catch (e) {
        setPhase('error')
        setFriendlyError(translateSmartNotesTechnicalError(String(e)))
        onReadyChange?.(false)
        return
      }

      setPhase('done')
      onReadyChange?.(true)
      await sleep(600)
      setPhase('idle')
      await runCheck()
    } catch (e) {
      setPhase('error')
      setFriendlyError(translateSmartNotesTechnicalError(String(e)))
      onReadyChange?.(false)
    }
  }

  const handleTestSmartNotes = async () => {
    setFriendlyError(null)
    setLastTestRawError(null)
    setPhase('testing')
    try {
      const out = await invoke<string>('test_smart_notes_engine')
      setLastTestOutput(out.trim())
      setPhase('idle')
      await runCheck()
    } catch (e) {
      const raw = String(e)
      setLastTestRawError(raw)
      setFriendlyError(translateSmartNotesTechnicalError(raw))
      setPhase('error')
    }
  }

  const saveAdvancedPrefs = async () => {
    setAdvancedSaving(true)
    setFriendlyError(null)
    try {
      await invoke('update_local_ai_prefs', {
        payload: { host: advHost, model: advModel },
      })
      await runCheck()
    } catch (e) {
      setFriendlyError(translateSmartNotesTechnicalError(String(e)))
    } finally {
      setAdvancedSaving(false)
    }
  }

  const ready = aiStatus?.status === 'ready'
  const engineReachable = aiStatus?.status === 'ready' || aiStatus?.status === 'no_model'
  const engineMissing = aiStatus?.status === 'not_installed'
  const busy =
    phase === 'checking' ||
    phase === 'starting_engine' ||
    phase === 'downloading_model' ||
    phase === 'verifying' ||
    phase === 'testing'

  const stepState = (step: 1 | 2 | 3 | 4): StepVisualState => {
    if (!aiStatus) {
      return 'pending'
    }
    if (step === 1) {
      if (!engineMissing) {
        return 'done'
      }
      return awaitingManualInstall ? 'done' : 'current'
    }
    if (step === 2) {
      if (!engineMissing) {
        return 'done'
      }
      return awaitingManualInstall ? 'current' : 'pending'
    }
    if (step === 3) {
      if (aiStatus.status === 'no_model' || aiStatus.status === 'ready') {
        return 'done'
      }
      if (aiStatus.status === 'not_running' || engineMissing) {
        return 'current'
      }
      return 'pending'
    }
    if (step === 4) {
      if (ready) {
        return 'done'
      }
      if (aiStatus.status === 'no_model') {
        return 'current'
      }
      return 'pending'
    }
    return 'pending'
  }

  const headlineState = (() => {
    if (ready && phase === 'idle') {
      return 'Ready'
    }
    if (phase === 'downloading_model') {
      return 'Downloading draft support'
    }
    if (phase === 'verifying' || phase === 'testing') {
      return 'Testing Smart Notes'
    }
    if (engineReachable && phase === 'idle') {
      return 'Engine found'
    }
    if (engineMissing && awaitingManualInstall) {
      return 'Continue setup'
    }
    if (engineMissing) {
      return 'Guided setup'
    }
    return 'Almost there'
  })()

  const phaseDetail =
    phase === 'checking'
      ? 'Checking your device…'
      : phase === 'starting_engine'
        ? 'Starting the local AI engine…'
        : phase === 'downloading_model'
          ? 'Downloading what Smart Notes needs for drafting. This may take a few minutes the first time.'
          : phase === 'verifying' || phase === 'testing'
            ? 'Running a quick Smart Notes check…'
            : phase === 'done'
              ? 'Almost done…'
              : null

  const showGuidedChecklist = !ready && aiStatus != null

  const currentSteps = ([1, 2, 3, 4] as const).filter((n) => stepState(n) === 'current')
  const primaryCurrentStep =
    currentSteps.length > 0 ? Math.max(...currentSteps) : null

  return (
    <div className="local-ai-setup">
      <button
        type="button"
        className="local-ai-setup__header"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span className="local-ai-setup__title">Smart Notes</span>
        <span className={`local-ai-setup__badge ${ready ? 'local-ai-setup__badge--ok' : ''}`}>
          {headlineState}
        </span>
        <span className="local-ai-setup__chevron">{expanded ? '▼' : '▶'}</span>
      </button>
      {expanded ? (
        <div className="local-ai-setup__body">
          <p className="local-ai-setup__tagline">
            <strong>Smart Notes runs privately on this device.</strong> Your session notes are not sent to
            the cloud for drafting.
          </p>
          <p className="field-help local-ai-setup__hint">
            Smart Notes uses a small <strong>local AI engine</strong> that runs on this computer. The app
            cannot install that engine for you yet, but you can follow the steps below—we stay on this
            screen with you the whole way.
          </p>

          {ready ? (
            <p className="field-help local-ai-setup__ok">
              Smart Notes is ready. You can generate and refine session note drafts on this device.
            </p>
          ) : null}

          {friendlyError ? <p className="local-ai-setup__error">{friendlyError}</p> : null}
          {phaseDetail ? <p className="local-ai-setup__progress">{phaseDetail}</p> : null}

          {!ready && showGuidedChecklist ? (
            <div className="local-ai-setup-checklist-wrap">
              <p className="local-ai-setup-checklist-intro">
                {engineMissing
                  ? 'Follow these steps in order. You can always come back here—we keep your place.'
                  : 'Pick up where you left off:'}
              </p>
              <ol className="local-ai-setup-checklist" aria-label="Smart Notes setup steps">
                <ChecklistItem
                  stepNumber={1}
                  title="Install Local AI Engine"
                  description={
                    engineMissing
                      ? 'Use the official installer in your browser. When it finishes, continue with step 2.'
                      : 'The installer is already on this computer.'
                  }
                  state={stepState(1)}
                  isAriaCurrentStep={primaryCurrentStep === 1}
                >
                  {engineMissing ? (
                    <button type="button" className="soft-btn primary-btn" onClick={openDownloadPage}>
                      Get the AI Engine
                    </button>
                  ) : null}
                </ChecklistItem>

                <ChecklistItem
                  stepNumber={2}
                  title="Return to this app"
                  description="Switch back here when the installer is done. This window stays open for you."
                  state={stepState(2)}
                  isAriaCurrentStep={primaryCurrentStep === 2}
                />

                <ChecklistItem
                  stepNumber={3}
                  title="Check connection"
                  description={
                    aiStatus.status === 'not_running'
                      ? 'We will try to open the engine and reconnect. If nothing happens, open the engine app yourself, then try again.'
                      : 'Tell Smart Notes to look again for the engine on this device.'
                  }
                  state={stepState(3)}
                  isAriaCurrentStep={primaryCurrentStep === 3}
                >
                  <button
                    type="button"
                    className="soft-btn primary-btn"
                    disabled={busy}
                    onClick={() => void handleCheckAgain()}
                  >
                    I installed it — check again
                  </button>
                </ChecklistItem>

                <ChecklistItem
                  stepNumber={4}
                  title="Set up Smart Notes"
                  description={
                    aiStatus.status === 'no_model'
                      ? 'One-time download so drafting works offline on this device.'
                      : 'Available after the connection check succeeds.'
                  }
                  state={stepState(4)}
                  isAriaCurrentStep={primaryCurrentStep === 4}
                >
                  {engineReachable && aiStatus.status === 'no_model' ? (
                    <button
                      type="button"
                      className="soft-btn primary-btn"
                      disabled={busy}
                      onClick={() => void setupSmartNotes()}
                    >
                      {busy ? 'Working…' : 'Set up Smart Notes'}
                    </button>
                  ) : null}
                </ChecklistItem>
              </ol>
            </div>
          ) : null}

          {ready ? (
            <div className="local-ai-setup__actions">
              <button
                type="button"
                className="soft-btn primary-btn"
                disabled={busy}
                onClick={() => void handleTestSmartNotes()}
              >
                {phase === 'testing' ? 'Testing…' : 'Test Smart Notes'}
              </button>
            </div>
          ) : null}

          <div className="local-ai-setup__secondary-row">
            <button type="button" className="soft-btn" disabled={busy} onClick={() => void runCheck()}>
              Refresh status
            </button>
          </div>

          <details className="local-ai-setup-advanced">
            <summary>Advanced settings</summary>
            <div className="local-ai-setup-advanced__body">
              <p className="field-help">
                Optional connection URL and engine tag for troubleshooting. Desktop Smart Notes uses{' '}
                <span className="local-ai-setup__technical">Ollama</span> under the hood.
              </p>
              <label className="field">
                <span>Engine URL (Ollama)</span>
                <input
                  className="text-input"
                  value={advHost}
                  onChange={(e) => setAdvHost(e.target.value)}
                  placeholder="http://127.0.0.1:11434"
                  autoComplete="off"
                />
              </label>
              <label className="field">
                <span>Engine tag (Ollama)</span>
                <input
                  className="text-input"
                  value={advModel}
                  onChange={(e) => setAdvModel(e.target.value)}
                  placeholder={SMART_NOTES_RECOMMENDED_MODEL}
                  autoComplete="off"
                />
              </label>
              <div className="button-row">
                <button
                  type="button"
                  className="soft-btn primary-btn"
                  disabled={advancedSaving || busy}
                  onClick={() => void saveAdvancedPrefs()}
                >
                  {advancedSaving ? 'Saving…' : 'Save advanced settings'}
                </button>
              </div>
              <label className="field">
                <span>Last test output / errors (technical)</span>
                <textarea
                  className="text-input local-ai-setup-advanced__raw"
                  readOnly
                  rows={6}
                  value={
                    [
                      lastTestOutput ? `Test reply: ${lastTestOutput}` : '',
                      lastTestRawError ? `Error: ${lastTestRawError}` : '',
                    ]
                      .filter(Boolean)
                      .join('\n\n') || 'Run “Test Smart Notes” to capture output here.'
                  }
                />
              </label>
            </div>
          </details>
        </div>
      ) : null}
    </div>
  )
}
