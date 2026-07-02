import type { FormPlaceholders } from './formsTypes'
import type { PacketBranding } from './packetBrandingStorage'
import type { TherapistSignature } from './therapistSignatureStorage'
import { signatureFontFamily } from './therapistSignatureStorage'

type Props = {
  placeholders: FormPlaceholders
  branding: PacketBranding
  therapistSignature: TherapistSignature | null
  region: 'header' | 'footer'
  /** Softer empty-state hints in the builder preview only. */
  showEmptyHints?: boolean
}

export function PacketLayoutChrome({
  placeholders,
  branding,
  therapistSignature,
  region,
  showEmptyHints,
}: Props) {
  if (region === 'header') {
    const showLogo = placeholders.practice_logo === true
    const showTherapist = placeholders.therapist_info === true
    if (!showLogo && !showTherapist) return null

    return (
      <div className="packet-chrome packet-chrome--header">
        {showLogo ? (
          <div className="packet-chrome-logo-wrap">
            {branding.logo_data_url ? (
              <img
                src={branding.logo_data_url}
                alt=""
                className="packet-chrome-logo-img"
              />
            ) : (
              <div className="packet-chrome-logo-fallback">
                {showEmptyHints ? (
                  <span className="packet-chrome-hint">Add a logo under Settings → Practice appearance on forms.</span>
                ) : (
                  <span className="packet-chrome-hint">Practice logo</span>
                )}
              </div>
            )}
          </div>
        ) : null}
        {showTherapist ? (
          <div className="packet-chrome-provider">
            {branding.practice_name.trim() ? (
              <p className="packet-chrome-practice-name">{branding.practice_name.trim()}</p>
            ) : showEmptyHints ? (
              <p className="packet-chrome-hint">Add your practice name under Settings → Practice appearance on forms.</p>
            ) : null}
            {branding.practice_tagline.trim() ? (
              <p className="packet-chrome-tagline">{branding.practice_tagline.trim()}</p>
            ) : null}
            <div className="packet-chrome-clinician">
              <span className="packet-chrome-clinician-label">Clinician</span>
              {therapistSignature?.text?.trim() ? (
                <p
                  className="packet-chrome-clinician-script"
                  style={{ fontFamily: signatureFontFamily(therapistSignature.fontKey) }}
                >
                  {therapistSignature.text.trim()}
                </p>
              ) : (
                <p className="packet-chrome-hint">
                  {showEmptyHints
                    ? 'Set your script signature under Settings → Therapist signature.'
                    : '—'}
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  const showSig = placeholders.signature_area === true
  const showContact = placeholders.contact_details === true
  const showFooter = placeholders.footer_disclaimer === true
  if (!showSig && !showContact && !showFooter) return null

  return (
    <div className="packet-chrome packet-chrome--footer">
      {showSig ? (
        <div className="packet-chrome-signature-block">
          <p className="packet-chrome-signature-label">Client / guardian signature</p>
          <div className="packet-chrome-signature-line" aria-hidden />
          <p className="packet-chrome-signature-date">Date</p>
          <div className="packet-chrome-signature-date-line" aria-hidden />
        </div>
      ) : null}
      {showContact ? (
        <div className="packet-chrome-contact">
          <p className="packet-chrome-block-title">Contact</p>
          {branding.contact_details.trim() ? (
            <p className="packet-chrome-contact-body">{branding.contact_details.trim()}</p>
          ) : (
            <p className="packet-chrome-hint">
              {showEmptyHints
                ? 'Add contact details under Settings → Practice appearance on forms.'
                : '—'}
            </p>
          )}
        </div>
      ) : null}
      {showFooter ? (
        <div className="packet-chrome-footer-disclaimer">
          {branding.footer_disclaimer.trim() ? (
            <p className="packet-chrome-footer-body">{branding.footer_disclaimer.trim()}</p>
          ) : (
            <p className="packet-chrome-hint">
              {showEmptyHints
                ? 'Add a footer note under Settings → Practice appearance on forms.'
                : '—'}
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}
