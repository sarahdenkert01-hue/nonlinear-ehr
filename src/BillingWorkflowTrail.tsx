const STEP_LABELS: Record<string, string> = {
  ready_to_bill: 'Ready to bill',
  invoice_created: 'Invoice created',
  claim_ready: 'Claim ready',
  claim_submitted: 'Claim submitted',
  payment_received: 'Payment received',
  client_balance_updated: 'Client balance updated',
}

type Props = {
  steps: string[]
  activeKey: string
}

export function BillingWorkflowTrail({ steps, activeKey }: Props) {
  const normalized = steps.length > 0 ? steps : Object.values(STEP_LABELS)
  const activeIndex = normalized.findIndex(
    (s) => s.toLowerCase().includes((STEP_LABELS[activeKey] ?? activeKey).toLowerCase().slice(0, 8)),
  )

  return (
    <ol className="bw-workflow-trail" aria-label="Billing progress">
      {normalized.map((label, index) => {
        const done = activeIndex >= 0 && index < activeIndex
        const active = activeIndex === index
        return (
          <li
            key={label}
            className={`bw-workflow-step${done ? ' is-done' : ''}${active ? ' is-active' : ''}`}
          >
            <span className="bw-workflow-dot" aria-hidden="true" />
            <span>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}
