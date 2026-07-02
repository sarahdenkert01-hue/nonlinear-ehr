import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { ClearinghouseConfig } from './insuranceBillingUtils'

type Props = {
  setStatus: (msg: string) => void
}

export function BillingIntegrationsSettings({ setStatus }: Props) {
  const [config, setConfig] = useState<ClearinghouseConfig | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      try {
        const cfg = await invoke<ClearinghouseConfig>('get_clearinghouse_config')
        if (!cancelled) setConfig(cfg)
      } catch {
        if (!cancelled) setConfig(null)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const save = async () => {
    if (!config) return
    try {
      const cfg = await invoke<ClearinghouseConfig>('save_clearinghouse_config', {
        vendorName: config.vendorName,
        apiBaseUrl: config.apiBaseUrl,
        submitterId: config.submitterId,
        enabled: config.enabled,
        useStub: config.useStub,
        notes: config.notes,
      })
      setConfig(cfg)
      setStatus('Billing integration settings saved.')
    } catch (err) {
      setStatus(String(err))
    }
  }

  const testConnection = async () => {
    try {
      const result = await invoke<{ success: boolean; message: string }>(
        'test_clearinghouse_connection',
      )
      setStatus(result.message)
      const cfg = await invoke<ClearinghouseConfig>('get_clearinghouse_config')
      setConfig(cfg)
    } catch (err) {
      setStatus(String(err))
    }
  }

  if (loading) {
    return <p className="field-help">Loading billing integrations…</p>
  }

  if (!config) {
    return <p className="field-help">Billing integrations are unavailable in this environment.</p>
  }

  return (
    <div className="bw-integrations">
      <div className="bw-stub-banner" role="status">
        <strong>Test / stub mode.</strong> Billing integrations are not production-ready. Claims
        and eligibility use a local stub until you connect a real clearinghouse. All billing data
        stays on this device.
      </div>

      <label className="ib-check">
        <input
          type="checkbox"
          checked={config.enabled}
          onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
        />
        Enable billing integrations
      </label>

      <label className="ib-check">
        <input
          type="checkbox"
          checked={config.useStub}
          onChange={(e) => setConfig({ ...config, useStub: e.target.checked })}
        />
        Use stub mode (recommended until live API is configured)
      </label>

      <details className="bw-advanced-details">
        <summary>Advanced integration settings</summary>
        <label className="field-label">
          Vendor name
          <input
            className="text-input"
            value={config.vendorName}
            onChange={(e) => setConfig({ ...config, vendorName: e.target.value })}
          />
        </label>
        <label className="field-label">
          API base URL
          <input
            className="text-input"
            value={config.apiBaseUrl}
            onChange={(e) => setConfig({ ...config, apiBaseUrl: e.target.value })}
            placeholder="https://"
          />
        </label>
        <label className="field-label">
          Submitter ID
          <input
            className="text-input"
            value={config.submitterId}
            onChange={(e) => setConfig({ ...config, submitterId: e.target.value })}
          />
        </label>
        <label className="field-label">
          Notes
          <textarea
            className="text-input"
            rows={3}
            value={config.notes}
            onChange={(e) => setConfig({ ...config, notes: e.target.value })}
          />
        </label>
      </details>

      <div className="button-row">
        <button type="button" className="soft-btn primary-btn" onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="soft-btn" onClick={() => void testConnection()}>
          Test connection
        </button>
      </div>
    </div>
  )
}
