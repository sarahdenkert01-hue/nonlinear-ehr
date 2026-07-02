import type { ChangeEvent } from 'react'
import { useCallback, useState } from 'react'
import {
  EMPTY_PACKET_BRANDING,
  PACKET_LOGO_MAX_BYTES,
  loadPacketBranding,
  savePacketBranding,
  type PacketBranding,
} from './packetBrandingStorage'

type Props = {
  setStatus: (s: string) => void
}

const LOGO_CANVAS_MAX_EDGE = 520

function isLikelyImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true
  return /\.(png|apng|jpe?g|gif|webp|svg|bmp|heic|heif|avif|tiff?)$/i.test(file.name)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '')
    }
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(file)
  })
}

function canvasHasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const { data } = ctx.getImageData(0, 0, w, h)
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true
  }
  return false
}

let webpExportSupported: boolean | null = null
function canvasSupportsWebpExport(): boolean {
  if (webpExportSupported !== null) return webpExportSupported
  try {
    const c = document.createElement('canvas')
    c.width = 1
    c.height = 1
    const u = c.toDataURL('image/webp', 0.01)
    webpExportSupported = u.startsWith('data:image/webp')
  } catch {
    webpExportSupported = false
  }
  return webpExportSupported
}

/**
 * Raster logos: opaque images → JPEG (small). Images with transparency → WebP or PNG so alpha is kept.
 * Size is capped by shrinking the canvas until the data URL fits `maxBytes`.
 */
async function rasterFileToLogoDataUrl(file: File, maxBytes: number): Promise<string> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error(
      'This image could not be opened in the browser. Try exporting as PNG or JPEG (HEIC sometimes needs conversion).',
    )
  }
  try {
    let maxEdge = LOGO_CANVAS_MAX_EDGE
    while (maxEdge >= 40) {
      const scale = Math.min(1, maxEdge / bitmap.width, maxEdge / bitmap.height)
      const w = Math.max(1, Math.round(bitmap.width * scale))
      const h = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { alpha: true })
      if (!ctx) {
        throw new Error('Could not prepare logo preview.')
      }
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(bitmap, 0, 0, w, h)
      const hasAlpha = canvasHasTransparency(ctx, w, h)
      if (!hasAlpha) {
        let q = 0.9
        while (q >= 0.42) {
          const dataUrl = canvas.toDataURL('image/jpeg', q)
          if (dataUrl.length <= maxBytes) {
            return dataUrl
          }
          q -= 0.06
        }
      } else {
        if (canvasSupportsWebpExport()) {
          let q = 0.92
          while (q >= 0.35) {
            const dataUrl = canvas.toDataURL('image/webp', q)
            if (dataUrl.startsWith('data:image/webp') && dataUrl.length <= maxBytes) {
              return dataUrl
            }
            q -= 0.05
          }
        }
        const png = canvas.toDataURL('image/png')
        if (png.length <= maxBytes) {
          return png
        }
      }
      maxEdge = Math.round(maxEdge * 0.72)
    }
    throw new Error('Logo could not be compressed enough for on-device storage. Try a simpler image.')
  } finally {
    bitmap.close()
  }
}

async function fileToStoredLogoDataUrl(file: File, maxBytes: number): Promise<string> {
  const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')
  if (isSvg) {
    const dataUrl = await readFileAsDataUrl(file)
    if (!dataUrl.startsWith('data:image/')) {
      throw new Error('Could not read that SVG.')
    }
    if (dataUrl.length > maxBytes) {
      throw new Error('SVG is too large for storage. Use a smaller file or a PNG/JPEG.')
    }
    return dataUrl
  }
  return rasterFileToLogoDataUrl(file, maxBytes)
}

export function PracticeAppearanceSettings({ setStatus }: Props) {
  const [form, setForm] = useState<PacketBranding>(() => loadPacketBranding())

  const persist = useCallback(
    (next: PacketBranding) => {
      try {
        savePacketBranding(next)
        setForm(loadPacketBranding())
        setStatus('Practice appearance saved to this device.')
      } catch (err) {
        setStatus(
          `Could not save practice appearance (storage may be full): ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    },
    [setStatus],
  )

  const onLogoFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !isLikelyImageFile(file)) {
      setStatus('Choose an image file (PNG, JPEG, WebP, SVG, or similar).')
      return
    }
    void (async () => {
      try {
        setStatus('Processing logo…')
        const dataUrl = await fileToStoredLogoDataUrl(file, PACKET_LOGO_MAX_BYTES)
        setForm((prev) => {
          const next = { ...prev, logo_data_url: dataUrl }
          try {
            savePacketBranding(next)
          } catch (err) {
            queueMicrotask(() =>
              setStatus(
                `Could not save logo (storage may be full): ${err instanceof Error ? err.message : String(err)}`,
              ),
            )
            return prev
          }
          queueMicrotask(() => setStatus('Practice appearance saved to this device.'))
          return loadPacketBranding()
        })
      } catch (err) {
        setStatus(err instanceof Error ? err.message : `Could not use that image: ${String(err)}`)
      }
    })()
  }

  const saveTextFields = () => {
    persist({ ...form })
  }

  const removeLogo = () => {
    persist({ ...form, logo_data_url: null })
  }

  return (
    <article className="card">
      <h2>Practice appearance on forms</h2>
      <p className="field-help">
        Used when a form template enables packet layout blocks (logo, clinician line, signature area, contact,
        footer). Stored only in this browser&apos;s local storage on this device. Logos with a transparent
        background (PNG, WebP, SVG) stay transparent on forms; opaque photos are saved as JPEG to save space.
      </p>

      <label className="field">
        <span>Practice or organization name</span>
        <input
          className="text-input"
          value={form.practice_name}
          onChange={(e) => setForm((f) => ({ ...f, practice_name: e.target.value }))}
        />
      </label>
      <label className="field">
        <span>Tagline (optional)</span>
        <input
          className="text-input"
          value={form.practice_tagline}
          onChange={(e) => setForm((f) => ({ ...f, practice_tagline: e.target.value }))}
        />
      </label>

      <div className="field">
        <span>Practice logo (optional)</span>
        {form.logo_data_url ? (
          <div className="packet-branding-logo-preview">
            <img src={form.logo_data_url} alt="" className="packet-branding-logo-preview-img" />
            <div className="button-row">
              <label className="soft-btn">
                Replace logo
                <input type="file" accept="image/*" className="visually-hidden" onChange={onLogoFile} />
              </label>
              <button type="button" className="soft-btn" onClick={removeLogo}>
                Remove logo
              </button>
            </div>
          </div>
        ) : (
          <label className="soft-btn">
            Upload logo
            <input type="file" accept="image/*" className="visually-hidden" onChange={onLogoFile} />
          </label>
        )}
      </div>

      <label className="field">
        <span>Contact block (shown when “Contact details” is enabled on a form)</span>
        <textarea
          className="text-area small"
          rows={4}
          value={form.contact_details}
          onChange={(e) => setForm((f) => ({ ...f, contact_details: e.target.value }))}
          placeholder="Phone, email, address, hours…"
        />
      </label>
      <label className="field">
        <span>Footer note (shown when “Footer disclaimer” is enabled)</span>
        <textarea
          className="text-area small"
          rows={3}
          value={form.footer_disclaimer}
          onChange={(e) => setForm((f) => ({ ...f, footer_disclaimer: e.target.value }))}
          placeholder="Optional closing text for packets…"
        />
      </label>

      <div className="button-row">
        <button type="button" className="soft-btn primary-btn" onClick={saveTextFields}>
          Save practice text
        </button>
        <button
          type="button"
          className="soft-btn"
          onClick={() => {
            if (!window.confirm('Clear all practice appearance fields and logo from this device?')) return
            setForm(EMPTY_PACKET_BRANDING)
            persist(EMPTY_PACKET_BRANDING)
          }}
        >
          Clear all practice fields
        </button>
      </div>
    </article>
  )
}
