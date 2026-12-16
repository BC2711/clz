import { CircleCheck, Clock3, ShieldCheck, XCircle } from 'lucide-react'
import type { StockAdjustmentRecord } from '../../services/api/stockControl'

type AdjustmentStatus = StockAdjustmentRecord['status']

const statusClass: Record<AdjustmentStatus, string> = {
  'Pending Approval': 'pending',
  Approved: 'approved',
  Rejected: 'rejected',
  Posted: 'completed',
}

const statusIcon = {
  'Pending Approval': Clock3,
  Approved: ShieldCheck,
  Rejected: XCircle,
  Posted: CircleCheck,
} satisfies Record<AdjustmentStatus, typeof Clock3>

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
