type Variant = 'gold' | 'blue' | 'lavender' | 'mint'

type Props = {
  label: string
  value: string | number
  variant?: Variant
}

export function MetricCard({ label, value, variant = 'gold' }: Props) {
  return (
    <div className={`metric-card metric-card--${variant}`}>
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
    </div>
  )
}
