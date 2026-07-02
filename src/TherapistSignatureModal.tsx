import { useState } from 'react'
import {
  SIGNATURE_FONT_OPTIONS,
  type TherapistSignature,
  type TherapistSignatureFontKey,
  signatureFontFamily,
} from './therapistSignatureStorage'

type TherapistSignatureModalProps = {
  isOpen: boolean
  onClose: () => void
  initialSignature: TherapistSignature | null
  onSaved: (sig: TherapistSignature) => void
}

export function TherapistSignatureModal({
  isOpen,
  onClose,
  initialSignature,
  onSaved,
}: TherapistSignatureModalProps) {
  const [text, setText] = useState(() => initialSignature?.text ?? '')
  const [fontKey, setFontKey] = useState<TherapistSignatureFontKey>(
    () => initialSignature?.fontKey ?? 'greatVibes',
  )

  const trimmed = text.trim()
  const canSave = trimmed.length > 0

  const saveSignature = () => {
    if (!canSave) {
      return
    }
    onSaved({ text: trimmed, fontKey })
  }

  if (!isOpen) {
    return null
  }

  return (
    <div className="modal-overlay signature-modal-overlay" role="presentation" onClick={onClose}>
      <section
        className="modal-card signature-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Therapist signature"
        onClick={(ev) => ev.stopPropagation()}
      >
        <h2>Therapist signature</h2>
        <p className="field-help">
          Type your name and pick a script style. It is stored only on this device and appears when
          you sign a note.
        </p>
        <label className="field">
          <span>Signature text</span>
          <input
            type="text"
            className="text-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Alex Morgan"
            autoComplete="name"
            maxLength={120}
          />
        </label>
        <label className="field">
          <span>Script style</span>
          <select
            className="text-input"
            value={fontKey}
            onChange={(e) =>
              setFontKey(e.target.value as TherapistSignatureFontKey)
            }
            aria-label="Signature font style"
          >
            {SIGNATURE_FONT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <div className="signature-modal-preview-label">Preview</div>
        <div className="signature-modal-preview-wrap">
          {trimmed ? (
            <p
              className="signature-modal-preview-text"
              style={{ fontFamily: signatureFontFamily(fontKey) }}
            >
              {trimmed}
            </p>
          ) : (
            <p className="signature-modal-preview-placeholder field-help">
              Your signature preview appears here.
            </p>
          )}
        </div>
        <div className="button-row signature-modal-actions">
          <button
            type="button"
            className="soft-btn"
            onClick={() => {
              setText('')
              setFontKey('greatVibes')
            }}
          >
            Clear
          </button>
          <button type="button" className="soft-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="soft-btn primary-btn"
            disabled={!canSave}
            onClick={saveSignature}
          >
            Save signature
          </button>
        </div>
      </section>
    </div>
  )
}
