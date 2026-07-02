import type { ReactNode } from 'react'

type Props = {
  title: string
  action?: ReactNode
  children: ReactNode
}

export function RightRailCard({ title, action, children }: Props) {
  return (
    <section className="right-rail-card">
      <div className="section-header">
        <h2 className="right-rail-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
