import type {
  StockTransactionSource,
  StockTransactionStatus,
} from '../../data/mockStockTransactions'

export function TransactionStatusBadge({
  status,
  source,
}: {
  status: StockTransactionStatus
  source: StockTransactionSource
}) {
  const label =
    status === 'Confirmed'
      ? `Confirmed (${source === 'api' ? 'live' : source})`
      : status
  const statusClass =
    status === 'Confirmed'
      ? 'confirmed'
      : status === 'Pending confirmation'
        ? 'pending'
        : 'draft'

  return (
    <span className={`transaction-status transaction-status--${statusClass}`}>
      {label}
    </span>
  )
}
