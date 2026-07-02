type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

type Props = {
  label: string
  tone?: Tone
}

export function StatusPill({ label, tone = 'neutral' }: Props) {
  return <span className={`status-pill status-pill--${tone}`}>{label}</span>
}
