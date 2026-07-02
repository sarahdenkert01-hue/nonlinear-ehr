const STORAGE_KEY = 'nonlinear_packet_branding'
const STORAGE_VERSION = 1 as const

export const PACKET_BRANDING_UPDATED_EVENT = 'nonlinear-packet-branding-updated'

export type PacketBranding = {
  practice_name: string
  practice_tagline: string
  contact_details: string
  footer_disclaimer: string
  logo_data_url: string | null
}

export const EMPTY_PACKET_BRANDING: PacketBranding = {
  practice_name: '',
  practice_tagline: '',
  contact_details: '',
  footer_disclaimer: '',
  logo_data_url: null,
}

type StoredPayload = {
  v: typeof STORAGE_VERSION
  practice_name: string
  practice_tagline: string
  contact_details: string
  footer_disclaimer: string
  logo_data_url: string | null
}

function dispatchUpdated(): void {
  try {
    window.dispatchEvent(new Event(PACKET_BRANDING_UPDATED_EVENT))
  } catch {
    /* ignore */
  }
}

export function loadPacketBranding(): PacketBranding {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw?.trim().startsWith('{')) {
      return { ...EMPTY_PACKET_BRANDING }
    }
    const p = JSON.parse(raw) as StoredPayload
    if (p.v !== STORAGE_VERSION) {
      return { ...EMPTY_PACKET_BRANDING }
    }
    return {
      practice_name: typeof p.practice_name === 'string' ? p.practice_name : '',
      practice_tagline: typeof p.practice_tagline === 'string' ? p.practice_tagline : '',
      contact_details: typeof p.contact_details === 'string' ? p.contact_details : '',
      footer_disclaimer: typeof p.footer_disclaimer === 'string' ? p.footer_disclaimer : '',
      logo_data_url: typeof p.logo_data_url === 'string' || p.logo_data_url === null ? p.logo_data_url : null,
    }
  } catch {
    return { ...EMPTY_PACKET_BRANDING }
  }
}

export function savePacketBranding(b: PacketBranding): void {
  const payload: StoredPayload = {
    v: STORAGE_VERSION,
    practice_name: b.practice_name.trim(),
    practice_tagline: b.practice_tagline.trim(),
    contact_details: b.contact_details.trim(),
    footer_disclaimer: b.footer_disclaimer.trim(),
    logo_data_url: b.logo_data_url && b.logo_data_url.length > 0 ? b.logo_data_url : null,
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  dispatchUpdated()
}

export function clearPacketLogo(): void {
  const cur = loadPacketBranding()
  savePacketBranding({ ...cur, logo_data_url: null })
}

/** Max ~450KB base64 to stay within typical localStorage limits. */
export const PACKET_LOGO_MAX_BYTES = 450_000
