export type AgendaItem = {
  id: string
  title: string
  timeLabel: string
  onClick: () => void
}

type Props = {
  items: AgendaItem[]
}

export function AgendaList({ items }: Props) {
  return (
    <ul className="agenda-list">
      {items.map((item) => (
        <li key={item.id}>
          <button type="button" className="agenda-list__item" onClick={item.onClick}>
            <span className="agenda-list__body">
              <span className="agenda-list__title">{item.title}</span>
              <span className="agenda-list__time">{item.timeLabel}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
