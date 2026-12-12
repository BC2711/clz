import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockAdjustments } from '../../context/useStockAdjustments'

function formatDate(value: string | undefined): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function StockAdjustmentHistoryPage() {
  const { adjustments } = useStockAdjustments()
  const { items } = useInventory()

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · HISTORY</div>
          <h1>Adjustment history</h1>
          <p>Review request preparation, approval, and posting records.</p>
        </div>
        <span className="workflow-demo-label">ILLUSTRATIVE + CURRENT-TAB DEMO</span>
      </div>
      <PageState
        kind="success"
        title="Posted examples are illustrative"
        description="Sample historical records are not applied to starting inventory. Only an adjustment explicitly posted in this current tab changes the in-memory demo balance."
      />
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">AUDIT TRAIL</span>
            <h2>Adjustment records</h2>
            <p>{adjustments.length} records · approvals and posting times are shown where available</p>
          </div>
          <Link className="inventory-button inventory-button--secondary" to="/stock-adjustments">
            <ArrowLeft size={15} /> Adjustments
          </Link>
        </div>
        {adjustments.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table transaction-register-table stock-adjustment-history-table">
              <thead>
                <tr>
                  <th scope="col">REFERENCE / ITEM</th>
                  <th scope="col">PREVIOUS → PROPOSED</th>
                  <th scope="col">REASON</th>
                  <th scope="col">PREPARED</th>
                  <th scope="col">APPROVED</th>
                  <th scope="col">POSTED</th>
                  <th scope="col">STATUS</th>
                </tr>
              </thead>
              <tbody>
                {adjustments.map((adjustment) => {
                  const item = items.find((record) => record.id === adjustment.itemId)
                  return (
                    <tr key={adjustment.id}>
                      <td><strong>{adjustment.reference}</strong><br />{item?.partNumber ?? 'Item unavailable'} · {item?.description ?? '—'}</td>
                      <td>{adjustment.previousBalance} → <strong>{adjustment.proposedBalance}</strong></td>
                      <td>{adjustment.reason}<br /><small>{adjustment.supportingRemarks || 'No supporting remarks'}</small></td>
                      <td>{adjustment.preparedBy}<br /><small>{formatDate(adjustment.preparedAt)}</small></td>
                      <td>{adjustment.approvedBy ?? '—'}<br /><small>{formatDate(adjustment.approvedAt)}</small></td>
                      <td>{formatDate(adjustment.postedAt)}</td>
                      <td><StockAdjustmentStatusBadge status={adjustment.status} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState kind="empty" title="No adjustment records" description="Prepared requests will be listed here." />
        )}
      </section>
    </div>
  )
}
