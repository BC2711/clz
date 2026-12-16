import type { RequisitionStatus } from '../../data/mockRequisitions'

const toneByStatus: Record<RequisitionStatus, string> = {
  Draft: 'neutral',
  Submitted: 'blue',
  'Pending Approval': 'amber',
  Approved: 'green',
  Rejected: 'red',
  'Partially Issued': 'amber',
  Issued: 'green',
  Completed: 'green',
  Cancelled: 'neutral',
}

export function RequisitionStatusBadge({
  status,
}: {
  status: RequisitionStatus
}) {
  return (
    <span className={`workflow-status-badge workflow-status-badge--${toneByStatus[status]}`}>
      <i aria-hidden="true" />
      {status}
    </span>
  )
}
