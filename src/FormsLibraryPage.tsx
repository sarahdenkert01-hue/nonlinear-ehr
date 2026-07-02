import { useCallback, useEffect, useMemo, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { PacketLayoutChrome } from './PacketLayoutChrome'
import type { PacketBranding } from './packetBrandingStorage'
import {
  FORM_CATEGORIES,
  type FormCategory,
  type FormContent,
  type FormField,
  type FormFieldType,
  type FormPlaceholders,
  type FormPacketDetail,
  type FormPacketSummary,
  type FormSection,
  type FormTemplate,
  estimateFormCompletionMinutes,
  estimatePacketCompletionMinutes,
  formFieldTypeLabel,
  normalizeFormContent,
  parseFormContent,
  stringifyFormContent,
  withDefaultPlaceholders,
} from './formsTypes'
import { useFormPacketAssets } from './useFormPacketAssets'
import type { TherapistSignature } from './therapistSignatureStorage'

type Props = {
  setStatus: (s: string) => void
  onAuditRefresh?: () => void
}

type ClientListRow = {
  id: string
  full_name: string
  preferred_name: string | null
}

type LibraryTab = 'templates' | 'packets'

type AssignTarget =
  | { kind: 'template'; templateId: string }
  | { kind: 'packet'; packetId: string }
  | null

type PacketEditorState =
  | { mode: 'create' }
  | { mode: 'edit'; packetId: string }

function newFieldId(): string {
  return `f_${Math.random().toString(36).slice(2, 10)}`
}

function newSectionId(): string {
  return `s_${Math.random().toString(36).slice(2, 9)}`
}

function FormPacketPreview({
  title,
  content,
  branding,
  therapistSignature,
}: {
  title: string
  content: FormContent
  branding: PacketBranding
  therapistSignature: TherapistSignature | null
}) {
  const n = normalizeFormContent(withDefaultPlaceholders(content))
  const ph = n.placeholders ?? {}
  const anyLayout =
    ph.practice_logo ||
    ph.therapist_info ||
    ph.signature_area ||
    ph.contact_details ||
    ph.footer_disclaimer

  return (
    <div className="forms-packet-page">
      <div className="forms-packet-preview">
        <PacketLayoutChrome
          placeholders={ph}
          branding={branding}
          therapistSignature={therapistSignature}
          region="header"
          showEmptyHints
        />
        <header className="forms-packet-preview-header">
          <h2 className="forms-packet-preview-doc-title">{title.trim() || 'Untitled packet'}</h2>
          {n.disclaimer ? <p className="forms-packet-preview-disclaimer">{n.disclaimer}</p> : null}
        </header>
        <div className="forms-packet-preview-body">
          {n.sections.map((sec) => (
            <section key={sec.id} className="forms-packet-preview-section">
              <h3 className="forms-packet-preview-section-title">{sec.title}</h3>
              {sec.description?.trim() ? (
                <p className="forms-packet-preview-section-desc">{sec.description}</p>
              ) : null}
              <div className="forms-packet-preview-fields">
                {sec.fields.map((f) => (
                  <div key={f.id} className="forms-packet-preview-field">
                    <div className="forms-packet-preview-field-label">
                      {f.label}
                      {f.required ? <span className="forms-packet-preview-req"> *</span> : null}
                    </div>
                    <FormPacketPreviewFieldStub field={f} />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        <PacketLayoutChrome
          placeholders={ph}
          branding={branding}
          therapistSignature={therapistSignature}
          region="footer"
          showEmptyHints
        />
        {!anyLayout ? (
          <footer className="forms-packet-preview-footer">
            <p className="forms-packet-preview-footer-note">
              Turn on blocks under Customize → Packet layout to add logo, clinician line, signature area, contact, and
              footer text.
            </p>
          </footer>
        ) : null}
      </div>
    </div>
  )
}

function FormPacketPreviewFieldStub({ field }: { field: FormField }) {
  switch (field.type) {
    case 'checkbox':
      return (
        <label className="forms-packet-preview-check">
          <span className="forms-packet-preview-check-box" aria-hidden />
        </label>
      )
    case 'signature_ack':
      return (
        <div className="forms-packet-preview-signature">
          <div className="forms-packet-preview-signature-box" />
          <span className="forms-packet-preview-signature-caption">Sign and date</span>
        </div>
      )
    case 'yes_no':
      return (
        <div className="forms-packet-preview-yesno">
          <span className="forms-packet-preview-pill">Yes</span>
          <span className="forms-packet-preview-pill">No</span>
        </div>
      )
    case 'long_text':
      return <div className="forms-packet-preview-lines" />
    case 'date':
      return <div className="forms-packet-preview-date-line" />
    case 'dropdown':
      return <div className="forms-packet-preview-select-line" />
    case 'phone':
    case 'email':
      return <div className="forms-packet-preview-short-line" />
    case 'scale_10':
      return <div className="forms-packet-preview-scale" aria-hidden />
    case 'tag_multiselect':
      return (
        <div className="forms-packet-preview-tags">
          <span className="forms-packet-preview-tag" />
          <span className="forms-packet-preview-tag" />
        </div>
      )
    case 'emergency_contact_block':
    case 'insurance_info_block':
      return <div className="forms-packet-preview-block-lines" />
    default:
      return <div className="forms-packet-preview-short-line" />
  }
}

function insertFieldLabel(t: FormFieldType): string {
  const labels: Record<FormFieldType, string> = {
    short_text: 'Short answer',
    long_text: 'Long answer',
    date: 'Date',
    phone: 'Phone',
    email: 'Email',
    scale_10: 'Scale (0–10)',
    tag_multiselect: 'Tag / chip selector',
    checkbox: 'Checkbox',
    yes_no: 'Yes / No',
    dropdown: 'Multiple choice',
    signature_ack: 'Signature',
    emergency_contact_block: 'Emergency contact',
    insurance_info_block: 'Insurance',
  }
  return labels[t]
}

const FIELD_TYPES: FormFieldType[] = [
  'short_text',
  'long_text',
  'date',
  'phone',
  'email',
  'scale_10',
  'tag_multiselect',
  'checkbox',
  'yes_no',
  'dropdown',
  'signature_ack',
  'emergency_contact_block',
  'insurance_info_block',
]

export function FormsLibraryPage({ setStatus, onAuditRefresh }: Props) {
  const [templates, setTemplates] = useState<FormTemplate[]>([])
  const [packets, setPackets] = useState<FormPacketSummary[]>([])
  const [includeArchived, setIncludeArchived] = useState(false)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('templates')
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [selectedPacketId, setSelectedPacketId] = useState<string | null>(null)
  const [customizeMode, setCustomizeMode] = useState(false)
  const [packetDetail, setPacketDetail] = useState<FormPacketDetail | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editCategory, setEditCategory] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editRequired, setEditRequired] = useState(false)
  const [editActive, setEditActive] = useState(true)
  const [editContent, setEditContent] = useState<FormContent>({ sections: [] })
  const [bumpVersion, setBumpVersion] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newCategory, setNewCategory] = useState<FormCategory>(FORM_CATEGORIES[0])
  const [newDescription, setNewDescription] = useState('')
  const [addFieldType, setAddFieldType] = useState<FormFieldType>('short_text')
  const [addFieldSectionIndex, setAddFieldSectionIndex] = useState(0)
  const [assignTarget, setAssignTarget] = useState<AssignTarget>(null)
  const [clients, setClients] = useState<ClientListRow[]>([])
  const [packetEditor, setPacketEditor] = useState<PacketEditorState | null>(null)
  const [packetEditTitle, setPacketEditTitle] = useState('')
  const [packetEditDescription, setPacketEditDescription] = useState('')
  const [packetEditTemplateIds, setPacketEditTemplateIds] = useState<string[]>([])
  const [packetAddTemplateId, setPacketAddTemplateId] = useState<string>('')

  const packetAssets = useFormPacketAssets()

  const load = useCallback(async () => {
    if (!isTauri()) {
      await Promise.resolve()
      setStatus('Forms Library runs in the desktop app only.')
      return
    }
    try {
      const [rows, pk] = await Promise.all([
        invoke<FormTemplate[]>('list_form_templates', {
          payload: { include_archived: includeArchived },
        }),
        invoke<FormPacketSummary[]>('list_form_packets', {
          payload: { include_archived: includeArchived },
        }),
      ])
      setTemplates(rows)
      setPackets(pk)
    } catch (e) {
      setStatus(`Failed to load library: ${String(e)}`)
    }
  }, [includeArchived, setStatus])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => {
      if (!cancelled) void load()
    })
    return () => {
      cancelled = true
    }
  }, [load])

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId],
  )

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      if (!selectedPacketId || !isTauri()) {
        if (!cancelled) setPacketDetail(null)
        return
      }
      try {
        const d = await invoke<FormPacketDetail>('get_form_packet', { payload: { id: selectedPacketId } })
        if (!cancelled) setPacketDetail(d)
      } catch {
        if (!cancelled) setPacketDetail(null)
      }
    })
    return () => {
      cancelled = true
    }
  }, [selectedPacketId])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => {
      if (cancelled) return
      if (!selectedTemplate) {
        setEditTitle('')
        setEditCategory('')
        setEditDescription('')
        setEditRequired(false)
        setEditActive(true)
        setEditContent(withDefaultPlaceholders(normalizeFormContent({ fields: [] })))
        setAddFieldSectionIndex(0)
        return
      }
      setEditTitle(selectedTemplate.title)
      setEditCategory(selectedTemplate.category)
      setEditDescription(selectedTemplate.description)
      setEditRequired(selectedTemplate.is_required)
      setEditActive(selectedTemplate.is_active)
      setEditContent(withDefaultPlaceholders(normalizeFormContent(parseFormContent(selectedTemplate.content_json))))
      setBumpVersion(false)
      setAddFieldSectionIndex(0)
    })
    return () => {
      cancelled = true
    }
  }, [selectedTemplate])

  const normalizedEdit = useMemo(() => normalizeFormContent(editContent), [editContent])

  const safeAddFieldSectionIndex = useMemo(() => {
    const n = normalizedEdit.sections.length
    if (n <= 0) return 0
    return Math.min(Math.max(0, addFieldSectionIndex), n - 1)
  }, [normalizedEdit.sections.length, addFieldSectionIndex])

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase()
    return templates.filter((t) => {
      if (categoryFilter && t.category !== categoryFilter) return false
      if (!q) return true
      return (
        t.title.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      )
    })
  }, [templates, search, categoryFilter])

  const groupedTemplates = useMemo(() => {
    const order = new Map(FORM_CATEGORIES.map((c, i) => [c, i]))
    const byCat = new Map<string, FormTemplate[]>()
    for (const t of filteredTemplates) {
      const arr = byCat.get(t.category) ?? []
      arr.push(t)
      byCat.set(t.category, arr)
    }
    return [...byCat.entries()].sort((a, b) => {
      const ia = order.get(a[0] as FormCategory) ?? 500
      const ib = order.get(b[0] as FormCategory) ?? 500
      if (ia !== ib) return ia - ib
      return a[0].localeCompare(b[0])
    })
  }, [filteredTemplates])

  const browseContent = useMemo(() => {
    if (!selectedTemplate) return null
    return withDefaultPlaceholders(normalizeFormContent(parseFormContent(selectedTemplate.content_json)))
  }, [selectedTemplate])

  const browseMinutes = browseContent ? estimateFormCompletionMinutes(browseContent) : 0

  const filteredPackets = useMemo(() => {
    const q = search.trim().toLowerCase()
    return packets.filter((p) => {
      if (!q) return true
      return p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
    })
  }, [packets, search])

  const saveTemplate = async () => {
    if (!selectedTemplate || !isTauri()) return
    try {
      await invoke('update_form_template', {
        payload: {
          id: selectedTemplate.id,
          title: editTitle.trim(),
          category: editCategory.trim(),
          description: editDescription.trim(),
          content_json: stringifyFormContent(normalizedEdit),
          is_required: editRequired,
          is_active: editActive,
          bump_version: bumpVersion,
        },
      })
      setStatus('Form saved.')
      onAuditRefresh?.()
      await load()
    } catch (e) {
      setStatus(`Save failed: ${String(e)}`)
    }
  }

  const archiveTemplate = async () => {
    if (!selectedTemplate || !isTauri()) return
    if (!window.confirm(`Archive “${selectedTemplate.title}”? It will be hidden from new assignments.`)) return
    try {
      await invoke('archive_form_template', { payload: { id: selectedTemplate.id } })
      setStatus('Template archived.')
      setSelectedTemplateId(null)
      setCustomizeMode(false)
      onAuditRefresh?.()
      await load()
    } catch (e) {
      setStatus(`Archive failed: ${String(e)}`)
    }
  }

  const duplicateTemplate = async () => {
    if (!selectedTemplate || !isTauri()) return
    try {
      const dup = await invoke<FormTemplate>('duplicate_form_template', {
        payload: { source_id: selectedTemplate.id },
      })
      setStatus('Duplicate created.')
      onAuditRefresh?.()
      await load()
      setLibraryTab('templates')
      setSelectedTemplateId(dup.id)
      setCustomizeMode(false)
    } catch (e) {
      setStatus(`Duplicate failed: ${String(e)}`)
    }
  }

  const createTemplate = async () => {
    if (!isTauri()) return
    const title = newTitle.trim()
    if (!title) {
      setStatus('Title is required.')
      return
    }
    try {
      const created = await invoke<FormTemplate>('create_form_template', {
        payload: {
          title,
          category: newCategory,
          description: newDescription.trim(),
          content_json: '',
          is_required: false,
        },
      })
      setStatus('Template created.')
      setCreateOpen(false)
      setNewTitle('')
      setNewDescription('')
      onAuditRefresh?.()
      await load()
      setSelectedTemplateId(created.id)
      setCustomizeMode(true)
    } catch (e) {
      setStatus(`Create failed: ${String(e)}`)
    }
  }

  const openAssign = async (target: AssignTarget) => {
    if (!isTauri()) return
    setAssignTarget(target)
    try {
      const rows = await invoke<ClientListRow[]>('list_clients')
      setClients(rows)
    } catch (e) {
      setStatus(`Could not load clients: ${String(e)}`)
    }
  }

  const assignToClient = async (clientId: string) => {
    if (!assignTarget || !isTauri()) return
    try {
      if (assignTarget.kind === 'template') {
        await invoke('assign_client_form', {
          payload: { client_id: clientId, form_template_id: assignTarget.templateId },
        })
        setStatus('Form assigned to client.')
      } else {
        await invoke('assign_form_packet_to_client', {
          payload: { packet_id: assignTarget.packetId, client_id: clientId },
        })
        setStatus('Packet assigned to client.')
      }
      setAssignTarget(null)
      onAuditRefresh?.()
    } catch (e) {
      setStatus(`Assign failed: ${String(e)}`)
    }
  }

  const duplicatePacket = async () => {
    if (!packetDetail || !isTauri()) return
    try {
      await invoke<FormPacketDetail>('duplicate_form_packet', { payload: { source_id: packetDetail.id } })
      setStatus('Packet duplicated.')
      onAuditRefresh?.()
      await load()
    } catch (e) {
      setStatus(`Duplicate failed: ${String(e)}`)
    }
  }

  const openPacketEditor = (mode: PacketEditorState) => {
    if (mode.mode === 'create') {
      setPacketEditTitle('')
      setPacketEditDescription('')
      setPacketEditTemplateIds([])
      setPacketAddTemplateId(templates[0]?.id ?? '')
    } else {
      if (!packetDetail) return
      setPacketEditTitle(packetDetail.title)
      setPacketEditDescription(packetDetail.description)
      setPacketEditTemplateIds(packetDetail.items.map((i) => i.template.id))
      setPacketAddTemplateId(
        templates.find((t) => !packetDetail.items.some((i) => i.template.id === t.id))?.id ?? templates[0]?.id ?? '',
      )
    }
    setPacketEditor(mode)
  }

  const savePacketEditor = async () => {
    if (!isTauri() || !packetEditTitle.trim() || packetEditTemplateIds.length === 0) {
      setStatus('Packet needs a title and at least one form.')
      return
    }
    try {
      if (packetEditor?.mode === 'create') {
        const created = await invoke<FormPacketDetail>('create_form_packet', {
          payload: {
            title: packetEditTitle.trim(),
            description: packetEditDescription.trim(),
            template_ids: packetEditTemplateIds,
          },
        })
        setStatus('Packet created.')
        setPacketEditor(null)
        await load()
        setSelectedPacketId(created.id)
        setLibraryTab('packets')
      } else if (packetEditor?.mode === 'edit') {
        await invoke<FormPacketDetail>('update_form_packet', {
          payload: {
            id: packetEditor.packetId,
            title: packetEditTitle.trim(),
            description: packetEditDescription.trim(),
            template_ids: packetEditTemplateIds,
          },
        })
        setStatus('Packet updated.')
        setPacketEditor(null)
        await load()
        const d = await invoke<FormPacketDetail>('get_form_packet', { payload: { id: packetEditor.packetId } })
        setPacketDetail(d)
      }
      onAuditRefresh?.()
    } catch (e) {
      setStatus(`Packet save failed: ${String(e)}`)
    }
  }

  const addSection = () => {
    const sec: FormSection = {
      id: newSectionId(),
      title: 'New section',
      description: '',
      fields: [],
    }
    setEditContent((c) => {
      const n = normalizeFormContent(withDefaultPlaceholders(c))
      return { ...n, sections: [...n.sections, sec] }
    })
  }

  const updateSection = (index: number, patch: Partial<FormSection>) => {
    setEditContent((c) => {
      const n = normalizeFormContent(withDefaultPlaceholders(c))
      const sections = n.sections.map((s, i) => (i === index ? { ...s, ...patch } : s))
      return { ...n, sections }
    })
  }

  const removeSection = (index: number) => {
    setEditContent((c) => {
      const n = normalizeFormContent(withDefaultPlaceholders(c))
      if (n.sections.length <= 1) return n
      return { ...n, sections: n.sections.filter((_, i) => i !== index) }
    })
  }

  const addField = (type: FormFieldType, sectionIndex: number) => {
    const labelDefaults: Record<FormFieldType, string> = {
      short_text: 'Short answer',
      long_text: 'Long answer',
      date: 'Date',
      phone: 'Phone number',
      email: 'Email',
      scale_10: 'Scale (0–10)',
      tag_multiselect: 'Choose any that apply',
      checkbox: 'Checkbox',
      yes_no: 'Yes / No',
      dropdown: 'Select one',
      signature_ack: 'I have read and understand the above.',
      emergency_contact_block: 'Emergency contact',
      insurance_info_block: 'Insurance information',
    }
    const field: FormField = {
      id: newFieldId(),
      type,
      label: labelDefaults[type],
      required: false,
      options:
        type === 'dropdown'
          ? ['Option A', 'Option B']
          : type === 'tag_multiselect'
            ? ['Option A', 'Option B', 'Option C']
            : undefined,
    }
    setEditContent((c) => {
      const n = normalizeFormContent(withDefaultPlaceholders(c))
      const sections = n.sections.map((s, i) =>
        i === sectionIndex ? { ...s, fields: [...s.fields, field] } : s,
      )
      return { ...n, sections }
    })
  }

  const updateField = (sectionIndex: number, fieldIndex: number, patch: Partial<FormField>) => {
    setEditContent((c) => {
      const n = normalizeFormContent(withDefaultPlaceholders(c))
      const sections = n.sections.map((s, si) => {
        if (si !== sectionIndex) return s
        const fields = s.fields.map((f, fi) => (fi === fieldIndex ? { ...f, ...patch } : f))
        return { ...s, fields }
      })
      return { ...n, sections }
    })
  }

  const removeField = (sectionIndex: number, fieldIndex: number) => {
    setEditContent((c) => {
      const n = normalizeFormContent(withDefaultPlaceholders(c))
      const sections = n.sections.map((s, si) =>
        si === sectionIndex ? { ...s, fields: s.fields.filter((_, fi) => fi !== fieldIndex) } : s,
      )
      return { ...n, sections }
    })
  }

  const setPlaceholder = (key: keyof FormPlaceholders, value: boolean) => {
    setEditContent((c) => {
      const m = withDefaultPlaceholders(c)
      return { ...m, placeholders: { ...m.placeholders, [key]: value } }
    })
  }

  const selectTemplate = (id: string) => {
    setSelectedTemplateId(id)
    setSelectedPacketId(null)
    setCustomizeMode(false)
    setLibraryTab('templates')
  }

  const selectPacket = (id: string) => {
    setSelectedPacketId(id)
    setSelectedTemplateId(null)
    setCustomizeMode(false)
    setLibraryTab('packets')
  }

  return (
    <section className="page forms-library-page">
      <div className="page-title-row">
        <h1>Forms Library</h1>
      </div>
      <p className="page-intro forms-library-disclaimer">
        Curated onboarding documents and reusable packets. Preview before assigning to a client. Customize wording only
        when your practice needs it. This app does not provide legal compliance or jurisdiction-specific language.
      </p>

      <div className="forms-library-toolbar forms-library-toolbar--catalog">
        <label className="forms-library-search">
          <span className="visually-hidden">Search</span>
          <input
            type="search"
            className="text-input"
            placeholder={libraryTab === 'templates' ? 'Search forms…' : 'Search packets…'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {libraryTab === 'templates' ? (
          <select
            className="text-input forms-library-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {FORM_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        ) : (
          <span className="forms-library-toolbar-spacer" aria-hidden />
        )}
        <div className="forms-library-tabs" role="tablist" aria-label="Library scope">
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === 'templates'}
            className={`forms-library-tab ${libraryTab === 'templates' ? 'is-active' : ''}`}
            onClick={() => {
              setLibraryTab('templates')
              setSelectedPacketId(null)
            }}
          >
            Forms
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === 'packets'}
            className={`forms-library-tab ${libraryTab === 'packets' ? 'is-active' : ''}`}
            onClick={() => {
              setLibraryTab('packets')
              setSelectedTemplateId(null)
              setCustomizeMode(false)
            }}
          >
            Packets
          </button>
        </div>
        <label className="forms-library-check">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
          />
          Show archived
        </label>
        {libraryTab === 'templates' ? (
          <button type="button" className="soft-btn primary-btn" onClick={() => setCreateOpen(true)}>
            New form
          </button>
        ) : (
          <button type="button" className="soft-btn primary-btn" onClick={() => openPacketEditor({ mode: 'create' })}>
            New packet
          </button>
        )}
      </div>

      <div className="forms-library-split forms-library-split--catalog">
        <div
          className="forms-library-list"
          role="navigation"
          aria-label={libraryTab === 'templates' ? 'Form templates' : 'Onboarding packets'}
        >
          {libraryTab === 'templates' ? (
            filteredTemplates.length === 0 ? (
              <p className="field-help forms-library-list-empty">No forms match.</p>
            ) : (
              <ul className="forms-library-list-ul">
                {groupedTemplates.map(([cat, items]) => (
                  <li key={cat} className="forms-library-category-block">
                    <div className="forms-library-category-label">{cat}</div>
                    <ul className="forms-library-category-items">
                      {items.map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            className={`forms-library-list-item ${t.id === selectedTemplateId ? 'is-active' : ''}`}
                            onClick={() => selectTemplate(t.id)}
                          >
                            <span className="forms-library-list-title">{t.title}</span>
                            <span className="forms-library-list-meta">
                              <span className="forms-library-list-est">
                                ~{estimateFormCompletionMinutes(parseFormContent(t.content_json))} min
                              </span>
                              {t.is_archived ? <span className="forms-library-list-badge">Archived</span> : null}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )
          ) : filteredPackets.length === 0 ? (
            <p className="field-help forms-library-list-empty">No packets match.</p>
          ) : (
            <ul className="forms-library-list-ul">
              {filteredPackets.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`forms-library-list-item ${p.id === selectedPacketId ? 'is-active' : ''}`}
                    onClick={() => selectPacket(p.id)}
                  >
                    <span className="forms-library-list-title">{p.title}</span>
                    <span className="forms-library-list-meta">
                      <span className="forms-library-list-est">
                        {p.template_count} form{p.template_count === 1 ? '' : 's'}
                      </span>
                      {p.is_archived ? <span className="forms-library-list-badge">Archived</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="forms-library-detail forms-library-detail--catalog">
          {libraryTab === 'templates' && !selectedTemplate ? (
            <div className="forms-library-empty-state">
              <p className="forms-library-empty-title">Choose a form</p>
              <p className="forms-library-empty-copy">
                Browse the catalog on the left. You will see a calm preview first—customization stays one step away.
              </p>
            </div>
          ) : null}

          {libraryTab === 'templates' && selectedTemplate && !customizeMode ? (
            <div className="forms-library-browse">
              <header className="forms-library-browse-head">
                <div className="forms-library-browse-top">
                  <div>
                    <p className="forms-library-browse-eyebrow">{selectedTemplate.category}</p>
                    <h2 className="forms-library-browse-title">{selectedTemplate.title}</h2>
                    <p className="forms-library-browse-desc">{selectedTemplate.description || 'No description yet.'}</p>
                  </div>
                  <div className="forms-library-browse-actions">
                    <button type="button" className="soft-btn" onClick={() => void duplicateTemplate()}>
                      Duplicate
                    </button>
                    <button type="button" className="soft-btn primary-btn" onClick={() => setCustomizeMode(true)}>
                      Customize
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() => void openAssign({ kind: 'template', templateId: selectedTemplate.id })}
                    >
                      Assign to client
                    </button>
                  </div>
                </div>
                <div className="forms-library-meta-row" aria-label="Template metadata">
                  <span className="forms-library-meta-pill forms-library-meta-pill--quiet">~{browseMinutes} min</span>
                  <span className="forms-library-meta-pill forms-library-meta-pill--quiet">
                    Rev {selectedTemplate.version}
                  </span>
                  {selectedTemplate.is_archived ? (
                    <span className="forms-library-meta-pill forms-library-meta-pill--warn">Archived</span>
                  ) : selectedTemplate.is_active ? (
                    <span className="forms-library-meta-pill forms-library-meta-pill--ok">Active</span>
                  ) : (
                    <span className="forms-library-meta-pill forms-library-meta-pill--warn">Inactive</span>
                  )}
                  {selectedTemplate.is_required ? (
                    <span className="forms-library-meta-pill forms-library-meta-pill--accent">Onboarding</span>
                  ) : (
                    <span className="forms-library-meta-pill">Optional</span>
                  )}
                </div>
              </header>

              {browseContent ? (
                <section className="forms-library-browse-sections" aria-label="Included sections">
                  <h3 className="forms-library-browse-sections-title">Included in this form</h3>
                  <ul className="forms-library-browse-sections-list">
                    {(browseContent.sections ?? []).map((s) => (
                      <li key={s.id}>
                        <span className="forms-library-browse-sec-title">{s.title}</span>
                        <span className="forms-library-browse-sec-meta">
                          {s.fields.length} question{s.fields.length === 1 ? '' : 's'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <div className="forms-library-preview-shell forms-library-preview-shell--browse" id="form-library-preview">
                <FormPacketPreview
                  title={selectedTemplate.title}
                  content={browseContent ?? { sections: [] }}
                  branding={packetAssets.branding}
                  therapistSignature={packetAssets.therapistSignature}
                />
              </div>
            </div>
          ) : null}

          {libraryTab === 'templates' && selectedTemplate && customizeMode ? (
            <div className="forms-library-customize">
              <div className="forms-library-customize-bar">
                <button type="button" className="soft-btn" onClick={() => setCustomizeMode(false)}>
                  ← Back to preview
                </button>
                <div className="button-row">
                  <button
                    type="button"
                    className="soft-btn"
                    disabled={selectedTemplate.is_archived}
                    onClick={() => void archiveTemplate()}
                  >
                    Archive
                  </button>
                  <button type="button" className="soft-btn primary-btn" onClick={() => void saveTemplate()}>
                    Save changes
                  </button>
                </div>
              </div>
              <p className="forms-library-customize-lede">
                Advanced customization—adjust sections, wording, and required flags. Most practices only lightly edit
                catalog forms.
              </p>

              <details className="forms-library-region" open>
                <summary className="forms-library-region-summary">
                  <span className="forms-library-region-title">Form details</span>
                  <span className="forms-library-region-hint">Title, category, notes</span>
                </summary>
                <div className="forms-library-region-body">
                  <div className="forms-library-doc-grid">
                    <label className="field">
                      <span className="forms-library-label-quiet">Title</span>
                      <input className="text-input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    </label>
                    <label className="field">
                      <span className="forms-library-label-quiet">Category</span>
                      <select
                        className="text-input"
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value)}
                      >
                        {FORM_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field forms-library-field-span2">
                      <span className="forms-library-label-quiet">Description</span>
                      <textarea
                        className="text-area small"
                        rows={3}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                      />
                    </label>
                    <label className="field inline-field">
                      <input type="checkbox" checked={editRequired} onChange={(e) => setEditRequired(e.target.checked)} />
                      <span className="forms-library-inline-hint">Mark as onboarding-relevant (informational)</span>
                    </label>
                    <label className="field inline-field">
                      <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} />
                      <span className="forms-library-inline-hint">Available for new assignments</span>
                    </label>
                    <label className="field inline-field">
                      <input type="checkbox" checked={bumpVersion} onChange={(e) => setBumpVersion(e.target.checked)} />
                      <span className="forms-library-inline-hint">Bump revision on save</span>
                    </label>
                  </div>
                </div>
              </details>

              <details className="forms-library-region">
                <summary className="forms-library-region-summary">
                  <span className="forms-library-region-title">Packet layout</span>
                  <span className="forms-library-region-hint">Logo, clinician, footer</span>
                </summary>
                <div className="forms-library-region-body">
                  <p className="forms-library-region-intro">
                    Shown in preview and on client forms. Content comes from Practice appearance and Therapist signature
                    settings.
                  </p>
                  <div className="forms-library-placeholders-grid">
                    {(
                      [
                        ['practice_logo', 'Practice logo'],
                        ['therapist_info', 'Clinician line'],
                        ['signature_area', 'Signature area'],
                        ['footer_disclaimer', 'Footer note'],
                        ['contact_details', 'Contact block'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="field inline-field forms-library-placeholder-row">
                        <input
                          type="checkbox"
                          checked={!!editContent.placeholders?.[key]}
                          onChange={(e) => setPlaceholder(key, e.target.checked)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </details>

              <details className="forms-library-region forms-library-region--primary" open>
                <summary className="forms-library-region-summary">
                  <span className="forms-library-region-title">Sections & wording</span>
                  <span className="forms-library-region-hint">
                    {normalizedEdit.sections.length} section{normalizedEdit.sections.length === 1 ? '' : 's'}
                  </span>
                </summary>
                <div className="forms-library-region-body">
                  <div className="forms-library-section-toolbar">
                    <p className="forms-library-section-lede">Add or remove sections; edit labels and required flags.</p>
                    <button type="button" className="soft-btn forms-library-btn-quiet" onClick={addSection}>
                      + Add section
                    </button>
                  </div>
                  <div className="forms-library-insert-row forms-library-insert-row--global">
                    <span className="forms-library-insert-label">Add question to</span>
                    <select
                      className="text-input forms-library-add-field-select"
                      value={safeAddFieldSectionIndex}
                      onChange={(e) => setAddFieldSectionIndex(Number(e.target.value))}
                      aria-label="Section"
                    >
                      {normalizedEdit.sections.map((s, i) => (
                        <option key={s.id} value={i}>
                          {s.title || `Section ${i + 1}`}
                        </option>
                      ))}
                    </select>
                    <select
                      className="text-input forms-library-add-field-select"
                      value={addFieldType}
                      onChange={(e) => setAddFieldType(e.target.value as FormFieldType)}
                      aria-label="Question type"
                    >
                      {FIELD_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {insertFieldLabel(ft)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="soft-btn forms-library-btn-quiet"
                      onClick={() => addField(addFieldType, safeAddFieldSectionIndex)}
                    >
                      Add
                    </button>
                  </div>
                  <div className="forms-library-sections">
                    {normalizedEdit.sections.map((sec, si) => (
                      <div key={sec.id} className="forms-library-section-card">
                        <div className="forms-library-section-card-head">
                          <div className="forms-library-section-fields-grow">
                            <label className="field">
                              <span className="forms-library-label-quiet">Section title</span>
                              <input
                                className="text-input forms-library-section-title-input"
                                value={sec.title}
                                onChange={(e) => updateSection(si, { title: e.target.value })}
                              />
                            </label>
                            <label className="field">
                              <span className="forms-library-label-quiet">Optional description</span>
                              <textarea
                                className="text-area small"
                                rows={2}
                                value={sec.description ?? ''}
                                onChange={(e) => updateSection(si, { description: e.target.value })}
                              />
                            </label>
                          </div>
                          <button
                            type="button"
                            className="forms-library-icon-btn forms-library-icon-btn--section"
                            disabled={normalizedEdit.sections.length <= 1}
                            title="Remove section"
                            aria-label="Remove section"
                            onClick={() => removeSection(si)}
                          >
                            ×
                          </button>
                        </div>
                        <div className="forms-library-field-stack">
                          {sec.fields.map((f, fi) => (
                            <div key={f.id} className="forms-library-field-card">
                              <div className="forms-library-field-card-top">
                                <span className="forms-library-field-kind">{formFieldTypeLabel(f.type)}</span>
                                <button
                                  type="button"
                                  className="forms-library-icon-btn forms-library-icon-btn--field"
                                  title="Remove question"
                                  aria-label="Remove question"
                                  onClick={() => removeField(si, fi)}
                                >
                                  ×
                                </button>
                              </div>
                              <label className="field">
                                <span className="forms-library-label-quiet">Label</span>
                                <input
                                  className="text-input"
                                  value={f.label}
                                  onChange={(e) => updateField(si, fi, { label: e.target.value })}
                                />
                              </label>
                              <label className="field inline-field">
                                <input
                                  type="checkbox"
                                  checked={!!f.required}
                                  onChange={(e) => updateField(si, fi, { required: e.target.checked })}
                                />
                                <span className="forms-library-inline-hint">Required</span>
                              </label>
                              {f.type === 'dropdown' ? (
                                <label className="field">
                                  <span className="forms-library-label-quiet">Choices (one per line)</span>
                                  <textarea
                                    className="text-area small"
                                    rows={3}
                                    value={(f.options ?? []).join('\n')}
                                    onChange={(e) =>
                                      updateField(si, fi, {
                                        options: e.target.value
                                          .split('\n')
                                          .map((s) => s.trim())
                                          .filter(Boolean),
                                      })
                                    }
                                  />
                                </label>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </details>

              <details className="forms-library-region">
                <summary className="forms-library-region-summary">
                  <span className="forms-library-region-title">Print preview</span>
                </summary>
                <div className="forms-library-region-body forms-library-region-body--preview">
                  <div className="forms-library-preview-shell">
                    <FormPacketPreview
                      title={editTitle || selectedTemplate.title}
                      content={normalizedEdit}
                      branding={packetAssets.branding}
                      therapistSignature={packetAssets.therapistSignature}
                    />
                  </div>
                </div>
              </details>

              <details className="forms-library-region forms-library-region--advanced">
                <summary className="forms-library-region-summary">
                  <span className="forms-library-region-title">Advanced</span>
                  <span className="forms-library-region-hint">Raw JSON</span>
                </summary>
                <div className="forms-library-region-body">
                  <textarea
                    className="text-area forms-library-json"
                    readOnly
                    value={stringifyFormContent(normalizedEdit)}
                    rows={8}
                    spellCheck={false}
                  />
                </div>
              </details>
            </div>
          ) : null}

          {libraryTab === 'packets' && !selectedPacketId ? (
            <div className="forms-library-empty-state">
              <p className="forms-library-empty-title">Choose a packet</p>
              <p className="forms-library-empty-copy">
                Packets bundle multiple forms for onboarding—assign the whole set to a client in one step.
              </p>
            </div>
          ) : null}

          {libraryTab === 'packets' && packetDetail ? (
            <div className="forms-library-browse forms-library-browse--packet">
              <header className="forms-library-browse-head">
                <div className="forms-library-browse-top">
                  <div>
                    <p className="forms-library-browse-eyebrow">Onboarding packet</p>
                    <h2 className="forms-library-browse-title">{packetDetail.title}</h2>
                    <p className="forms-library-browse-desc">{packetDetail.description || 'No description yet.'}</p>
                  </div>
                  <div className="forms-library-browse-actions">
                    <button type="button" className="soft-btn" onClick={() => void duplicatePacket()}>
                      Duplicate packet
                    </button>
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() => void openAssign({ kind: 'packet', packetId: packetDetail.id })}
                    >
                      Assign to client
                    </button>
                    <button
                      type="button"
                      className="soft-btn primary-btn"
                      onClick={() => openPacketEditor({ mode: 'edit', packetId: packetDetail.id })}
                    >
                      Edit packet
                    </button>
                  </div>
                </div>
                <div className="forms-library-meta-row">
                  <span className="forms-library-meta-pill forms-library-meta-pill--quiet">
                    ~{estimatePacketCompletionMinutes(packetDetail)} min total
                  </span>
                  <span className="forms-library-meta-pill forms-library-meta-pill--quiet">
                    {packetDetail.items.length} forms
                  </span>
                </div>
              </header>
              <ol className="forms-library-packet-form-list">
                {packetDetail.items.map((it) => (
                  <li key={`${it.sort_order}-${it.template.id}`}>
                    <span className="forms-library-packet-form-title">{it.template.title}</span>
                    <span className="forms-library-packet-form-meta">{it.template.category}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      </div>

      {createOpen ? (
        <div className="modal-overlay" role="presentation" onClick={() => setCreateOpen(false)}>
          <div
            className="modal-card forms-library-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="forms-new-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="forms-new-title">New form</h2>
            <label className="field">
              <span>Title</span>
              <input className="text-input" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
            </label>
            <label className="field">
              <span>Category</span>
              <select
                className="text-input"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as FormCategory)}
              >
                {FORM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Description</span>
              <textarea
                className="text-area small"
                rows={3}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
              />
            </label>
            <div className="button-row">
              <button type="button" className="soft-btn primary-btn" onClick={() => void createTemplate()}>
                Create
              </button>
              <button type="button" className="soft-btn" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {assignTarget ? (
        <div className="modal-overlay" role="presentation" onClick={() => setAssignTarget(null)}>
          <div
            className="modal-card forms-library-modal forms-library-modal--wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="assign-title">Assign to client</h2>
            <p className="field-help">Choose who should receive this in their client record.</p>
            <ul className="forms-library-client-pick">
              {clients.map((c) => (
                <li key={c.id}>
                  <button type="button" className="forms-library-client-pick-btn" onClick={() => void assignToClient(c.id)}>
                    <span className="forms-library-client-name">{c.full_name}</span>
                    {c.preferred_name ? (
                      <span className="forms-library-client-pref">“{c.preferred_name}”</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
            <div className="button-row">
              <button type="button" className="soft-btn" onClick={() => setAssignTarget(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {packetEditor ? (
        <div className="modal-overlay" role="presentation" onClick={() => setPacketEditor(null)}>
          <div
            className="modal-card forms-library-modal forms-library-modal--wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="packet-editor-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="packet-editor-title">{packetEditor.mode === 'create' ? 'New packet' : 'Edit packet'}</h2>
            <label className="field">
              <span>Title</span>
              <input className="text-input" value={packetEditTitle} onChange={(e) => setPacketEditTitle(e.target.value)} />
            </label>
            <label className="field">
              <span>Description</span>
              <textarea
                className="text-area small"
                rows={2}
                value={packetEditDescription}
                onChange={(e) => setPacketEditDescription(e.target.value)}
              />
            </label>
            <p className="forms-library-packet-edit-heading forms-library-label-quiet">Forms in order</p>
            <ol className="forms-library-packet-edit-list">
              {packetEditTemplateIds.map((tid, idx) => {
                const t = templates.find((x) => x.id === tid)
                return (
                  <li key={`${tid}-${idx}`}>
                    <span className="forms-library-packet-edit-title">{t?.title ?? tid}</span>
                    <button
                      type="button"
                      className="forms-library-icon-btn"
                      aria-label="Remove from packet"
                      onClick={() =>
                        setPacketEditTemplateIds((ids) => ids.filter((_, i) => i !== idx))
                      }
                    >
                      ×
                    </button>
                  </li>
                )
              })}
            </ol>
            <div className="forms-library-packet-add-row">
              <select
                className="text-input"
                value={packetAddTemplateId}
                onChange={(e) => setPacketAddTemplateId(e.target.value)}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="soft-btn"
                onClick={() => {
                  if (!packetAddTemplateId) return
                  setPacketEditTemplateIds((ids) => [...ids, packetAddTemplateId])
                }}
              >
                Add form
              </button>
            </div>
            <div className="button-row">
              <button type="button" className="soft-btn primary-btn" onClick={() => void savePacketEditor()}>
                Save packet
              </button>
              <button type="button" className="soft-btn" onClick={() => setPacketEditor(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
