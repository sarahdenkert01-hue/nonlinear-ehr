import { useEffect, useMemo, useState } from 'react'
import { PACKET_BRANDING_UPDATED_EVENT, loadPacketBranding, type PacketBranding } from './packetBrandingStorage'
import {
  THERAPIST_SIGNATURE_UPDATED_EVENT,
  loadTherapistSignatureFromStorage,
  type TherapistSignature,
} from './therapistSignatureStorage'

export function useFormPacketAssets(): {
  branding: PacketBranding
  therapistSignature: TherapistSignature | null
} {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick((t) => t + 1)
    window.addEventListener(PACKET_BRANDING_UPDATED_EVENT, bump)
    window.addEventListener(THERAPIST_SIGNATURE_UPDATED_EVENT, bump)
    return () => {
      window.removeEventListener(PACKET_BRANDING_UPDATED_EVENT, bump)
      window.removeEventListener(THERAPIST_SIGNATURE_UPDATED_EVENT, bump)
    }
  }, [])
  return useMemo(() => {
    void tick
    return {
      branding: loadPacketBranding(),
      therapistSignature: loadTherapistSignatureFromStorage(),
    }
  }, [tick])
}
