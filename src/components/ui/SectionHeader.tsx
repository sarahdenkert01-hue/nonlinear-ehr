import type { ReactNode } from 'react'

type Props = {
  title: string
  action?: ReactNode
  as?: 'h2' | 'h3'
}

export function SectionHeader({ title, action, as: Tag = 'h2' }: Props) {
  return (
    <div className="section-header">
      <Tag>{title}</Tag>
      {action}
    </div>
  )
}
