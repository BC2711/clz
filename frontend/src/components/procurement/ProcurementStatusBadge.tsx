import type {
  PurchaseOrderStatus,
  PurchaseRequestStatus,
} from '../../data/mockProcurement'

type ProcurementStatus =
  | PurchaseOrderStatus
  | PurchaseRequestStatus
  | 'Finance Reviewed'

function modifierFor(status: ProcurementStatus): string {
  if (status === 'Approved' || status === 'Received') return 'green'
  if (status === 'Rejected' || status === 'Delayed') return 'red'
  if (
    status === 'Pending Finance Review' ||
    status === 'Partially Received'
  ) return 'amber'
  if (
    status === 'Pending Procurement Approval' ||
    status === 'Finance Reviewed' ||
    status === 'Acknowledged' ||
    status === 'In Transit'
  ) return 'blue'
  return 'neutral'
}

export function ProcurementStatusBadge({
  status,
}: {
  status: ProcurementStatus
}) {
  return (
    <span className={`workflow-status-badge workflow-status-badge--${modifierFor(status)}`}>
      {status}
    </span>
  )
}
