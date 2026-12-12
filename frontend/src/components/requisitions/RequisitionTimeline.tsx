import { CircleCheck, CircleDot, CircleX } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { RequisitionEvent } from '../../data/mockRequisitions'

function formatTimelineDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function getEventIcon(event: RequisitionEvent): LucideIcon {
  if (event.status === 'Rejected') return CircleX
  if (['Approved', 'Issued', 'Completed'].includes(event.status)) return CircleCheck
  return CircleDot
}

export function RequisitionTimeline({
  events,
}: {
  events: RequisitionEvent[]
}) {
  return (
    <ol className="requisition-timeline">
      {[...events].reverse().map((event) => {
        const Icon = getEventIcon(event)
        return (
          <li className="requisition-timeline__event" key={event.id}>
            <span className={`requisition-timeline__icon requisition-timeline__icon--${event.status.toLowerCase().replace(/ /g, '-')}`}>
              <Icon size={15} aria-hidden="true" />
            </span>
            <div className="requisition-timeline__copy">
              <div>
                <strong>{event.status}</strong>
                <time dateTime={event.date}>{formatTimelineDate(event.date)}</time>
              </div>
              <p>{event.description}</p>
              <span>{event.actor}</span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
