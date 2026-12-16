function modifierFor(status: string): string {
  if (status.includes('Approved') || status === 'Completed' || status === 'Received') return 'green'
  if (status.includes('Rejected') || status === 'Delayed') return 'red'
  if (status.startsWith('Pending') || status === 'Partially Received') return 'amber'
  if (status === 'Acknowledged' || status === 'In Transit' || status === 'Ordered') return 'blue'
  return 'neutral'
}

export function ProcurementStatusBadge({
  status,
}: {
  status: string
}) {
  return (
    <span className={`workflow-status-badge workflow-status-badge--${modifierFor(status)}`}>
      {status}
    </span>
  )
}
