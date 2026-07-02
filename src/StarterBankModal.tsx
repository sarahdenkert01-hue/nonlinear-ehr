import { startTransition, useEffect, useMemo, useState } from 'react'
import {
  TREATMENT_PLAN_STARTER_BANK,
  type StarterBankCategory,
  type StarterBankItem,
} from './treatmentPlanStarterBank'

type BankMode = 'goal' | 'objective' | 'intervention'

type FlatRow = {
  category: StarterBankCategory
  item: StarterBankItem
  kind: BankMode
}

function flattenForMode(mode: BankMode): FlatRow[] {
  const out: FlatRow[] = []
  for (const cat of TREATMENT_PLAN_STARTER_BANK) {
    const list =
      mode === 'goal'
        ? cat.goals
        : mode === 'objective'
          ? cat.objectives
          : cat.interventions
    for (const item of list) {
      out.push({ category: cat, item, kind: mode })
    }
  }
  return out
}

function modeLabel(mode: BankMode): string {
  if (mode === 'goal') return 'Goal'
  if (mode === 'objective') return 'Objective'
  return 'Intervention'
}

/** Snapshot of where the bank insert should attach (goal / objective / intervention). */
export type StarterBankInsertContext = {
  mode: BankMode
  goalId?: string
  objectiveId?: string | null
}

export type StarterBankModalProps = {
  open: boolean
  mode: BankMode
  /** Shown under title, e.g. which goal/objective this attaches to */
  contextHint?: string
  /** Where to attach the new item — read at insert time inside the modal (avoids stale parent closures). */
  bankContext: StarterBankInsertContext
  /** Active treatment plan id for goal inserts. */
  treatmentPlanId: string
  onClose: () => void
  onInsert: (
    editedTitle: string,
    starterBankDetail: string,
    treatmentPlanId: string,
    bankContext: StarterBankInsertContext,
  ) => Promise<void>
}

export function StarterBankModal({
  open,
  mode,
  contextHint,
  bankContext,
  treatmentPlanId,
  onClose,
  onInsert,
}: StarterBankModalProps) {
  const [categoryId, setCategoryId] = useState<string>('')
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState('')
  const [selected, setSelected] = useState<FlatRow | null>(null)
  const [inserting, setInserting] = useState(false)
  const [insertError, setInsertError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const initialRows = flattenForMode(mode)
    const first = initialRows[0] ?? null
    startTransition(() => {
      setCategoryId('')
      setSearch('')
      setSelected(first)
      setPreview(first?.item.title ?? '')
      setInsertError(null)
    })
  }, [open, mode])

  const rows = useMemo(() => flattenForMode(mode), [mode])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (categoryId && row.category.id !== categoryId) return false
      if (!q) return true
      const blob = `${row.category.label} ${row.item.title}`.toLowerCase()
      return blob.includes(q)
    })
  }, [rows, categoryId, search])

  if (!open) return null

  const pickRow = (row: FlatRow) => {
    setSelected(row)
    setPreview(row.item.title)
  }

  const buildDetail = (row: FlatRow, finalTitle: string) =>
    `Starter bank · ${row.category.label} · ${modeLabel(mode)} · ${finalTitle.slice(0, 200)}`

  const handleInsert = async (opts?: { titleOverride?: string; rowOverride?: FlatRow | null }) => {
    const rowForDetail =
      opts?.rowOverride !== undefined ? opts.rowOverride : selected
    const fromOverride = opts?.titleOverride?.trim() ?? ''
    const fromPreview = preview.trim()
    const fromSelected = rowForDetail?.item.title.trim() ?? ''
    const title = fromOverride || fromPreview || fromSelected
    if (!title) {
      setInsertError('Choose a line or enter text in the preview before inserting.')
      return
    }
    setInsertError(null)
    const planIdSnapshot = treatmentPlanId
    const bankSnapshot: StarterBankInsertContext = { ...bankContext, mode }
    setInserting(true)
    try {
      const detail = rowForDetail
        ? buildDetail(rowForDetail, title)
        : `Starter bank · edited · ${modeLabel(mode)} · ${title.slice(0, 200)}`
      await onInsert(title, detail, planIdSnapshot, bankSnapshot)
      setSearch('')
      setCategoryId('')
      setPreview('')
      setSelected(null)
      onClose()
    } catch (e) {
      console.error('Starter bank insert failed', e)
      setInsertError(e instanceof Error ? e.message : String(e))
    } finally {
      setInserting(false)
    }
  }

  return (
    <div className="starter-bank-overlay" role="presentation" onMouseDown={onClose}>
      <div
        className="starter-bank-panel card"
        role="dialog"
        aria-labelledby="starter-bank-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="starter-bank-head">
          <h2 id="starter-bank-title">Add from starter bank</h2>
          <button type="button" className="soft-btn" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="field-help">
          Suggestions are generic prompts only — not a treatment plan by themselves. Edit the
          preview if you want, then use Insert into plan. Double-click a line to insert it quickly.{' '}
          {contextHint ? ` ${contextHint}` : ''}
        </p>
        <p className="field-help">
          {rows.length} starter option{rows.length === 1 ? '' : 's'} available.
        </p>
        <div className="field-row starter-bank-filters">
          <label className="field">
            <span>Category</span>
            <select
              className="text-input"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">All categories</option>
              {TREATMENT_PLAN_STARTER_BANK.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field grow">
            <span>Search</span>
            <input
              className="text-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by keyword…"
            />
          </label>
        </div>
        <div className="starter-bank-columns">
          <div className="starter-bank-list">
            <h3 className="tp-subheading">Pick a line</h3>
            {filtered.length === 0 ? (
              <p className="field-help">No matches. Try another category or search.</p>
            ) : (
              <ul className="starter-bank-ul">
                {filtered.map((row) => (
                  <li key={`${row.category.id}-${row.item.id}`}>
                    <button
                      type="button"
                      className={`starter-bank-row ${selected?.item.id === row.item.id && selected?.category.id === row.category.id ? 'active' : ''}`}
                      onClick={() => pickRow(row)}
                      onDoubleClick={() => {
                        pickRow(row)
                        void handleInsert({ titleOverride: row.item.title, rowOverride: row })
                      }}
                    >
                      <span className="starter-bank-cat">{row.category.label}</span>
                      <span className="starter-bank-line">{row.item.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="starter-bank-preview">
            <h3 className="tp-subheading">Preview / edit</h3>
            <textarea
              className="text-area starter-bank-preview-input"
              rows={8}
              value={preview}
              onChange={(e) => setPreview(e.target.value)}
              placeholder="Select a starter line, then edit here before inserting."
              aria-label="Preview and edit text before insert"
            />
          </div>
        </div>
        {insertError ? (
          <p className="starter-bank-insert-error" role="alert">
            {insertError}
          </p>
        ) : null}
        <div className="starter-bank-footer">
          <button
            type="button"
            className="soft-btn starter-bank-insert-btn"
            disabled={
              inserting ||
              !(preview.trim() || (selected?.item.title?.trim() ?? '').length)
            }
            onClick={() => void handleInsert()}
          >
            {inserting ? 'Inserting…' : 'Insert into plan'}
          </button>
          <button type="button" className="soft-btn" onClick={onClose} disabled={inserting}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
