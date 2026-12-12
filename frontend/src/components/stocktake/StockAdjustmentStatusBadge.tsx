import { CircleCheck, Clock3, FileEdit, ShieldCheck, XCircle } from 'lucide-react'
import type { AdjustmentStatus } from '../../data/mockStockControls'

const statusClass: Record<AdjustmentStatus, string> = {
  Draft: 'draft',
  'Pending Approval': 'pending',
  Approved: 'approved',
  Rejected: 'rejected',
  Posted: 'completed',
}

const statusIcon = {
  Draft: FileEdit,
  'Pending Approval': Clock3,
  Approved: ShieldCheck,
  Rejected: XCircle,
  Posted: CircleCheck,
} satisfies Record<AdjustmentStatus, typeof FileEdit>

export function StockAdjustmentStatusBadge({
  status,
}: {
  status: AdjustmentStatus
}) {
  const Icon = statusIcon[status]
  return (
    <span className={`workflow-status-badge workflow-status-badge--${statusClass[status]}`}>
      <Icon size={12} aria-hidden="true" />
      {status}
    </span>
  )
}
