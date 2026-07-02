export const THERAPIST_SIGNATURE_STORAGE_KEY = 'nonlinear_therapist_signature'
/** Dispatched after save/clear so form previews refresh without a full reload. */
export const THERAPIST_SIGNATURE_UPDATED_EVENT = 'nonlinear-therapist-signature-updated'
/** Legacy key from drawn-signature builds; cleared when saving a new typed signature. */
const LEGACY_SIGNATURE_STORAGE_KEY = 'nonlinear_therapist_signature_png'

export const SIGNATURE_FONT_OPTIONS = [
  {
    key: 'greatVibes' as const,
    label: 'Great Vibes',
    fontFamily: '"Great Vibes", cursive',
  },
  {
    key: 'dancingScript' as const,
    label: 'Dancing Script',
    fontFamily: '"Dancing Script", cursive',
  },
  {
    key: 'allura' as const,
    label: 'Allura',
    fontFamily: '"Allura", cursive',
  },
  {
    key: 'mrDafoe' as const,
    label: 'Mr Dafoe',
    fontFamily: '"Mr Dafoe", cursive',
  },
] as const

export type TherapistSignatureFontKey = (typeof SIGNATURE_FONT_OPTIONS)[number]['key']

export type TherapistSignature = {
  text: string
  fontKey: TherapistSignatureFontKey
}

const STORAGE_VERSION = 2 as const

type StoredPayload = {
  v: typeof STORAGE_VERSION
  text: string
  fontKey: string
}

function isFontKey(k: string): k is TherapistSignatureFontKey {
  return SIGNATURE_FONT_OPTIONS.some((o) => o.key === k)
}

export function signatureFontFamily(fontKey: TherapistSignatureFontKey): string {
  const opt = SIGNATURE_FONT_OPTIONS.find((o) => o.key === fontKey)
  return opt?.fontFamily ?? '"Great Vibes", cursive'
}

export function loadTherapistSignatureFromStorage(): TherapistSignature | null {
  try {
    const raw = localStorage.getItem(THERAPIST_SIGNATURE_STORAGE_KEY)
    if (!raw || !raw.trim().startsWith('{')) {
      return null
    }
    const parsed = JSON.parse(raw) as StoredPayload
    if (parsed.v !== STORAGE_VERSION || typeof parsed.text !== 'string') {
      return null
    }
    const t = parsed.text.trim()
    if (!t) {
      return null
    }
    const fk = parsed.fontKey
    if (typeof fk !== 'string' || !isFontKey(fk)) {
      return { text: t, fontKey: 'greatVibes' }
    }
    return { text: t, fontKey: fk }
  } catch {
    return null
  }
}

export function saveTherapistSignatureToStorage(sig: TherapistSignature): void {
  const payload: StoredPayload = {
    v: STORAGE_VERSION,
    text: sig.text.trim(),
    fontKey: sig.fontKey,
  }
  localStorage.setItem(THERAPIST_SIGNATURE_STORAGE_KEY, JSON.stringify(payload))
  try {
    window.dispatchEvent(new Event(THERAPIST_SIGNATURE_UPDATED_EVENT))
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(LEGACY_SIGNATURE_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

export function clearTherapistSignatureFromStorage(): void {
  try {
    localStorage.removeItem(THERAPIST_SIGNATURE_STORAGE_KEY)
    localStorage.removeItem(LEGACY_SIGNATURE_STORAGE_KEY)
    window.dispatchEvent(new Event(THERAPIST_SIGNATURE_UPDATED_EVENT))
  } catch {
    /* ignore */
  }
}
