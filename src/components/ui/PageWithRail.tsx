import type { ReactNode } from 'react'

type Props = {
  main: ReactNode
  rail: ReactNode
  className?: string
}

/** Main content column + sticky right context rail (340px). */
export function PageWithRail({ main, rail, className = '' }: Props) {
  return (
    <div className={`page-with-rail ${className}`.trim()}>
      <div className="page-with-rail__main">{main}</div>
      <aside className="page-with-rail__rail right-rail">{rail}</aside>
    </div>
  )
}
