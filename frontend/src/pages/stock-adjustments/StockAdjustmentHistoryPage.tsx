import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockAdjustments } from '../../context/useStockAdjustments'

function formatDate(value: string | null): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function StockAdjustmentHistoryPage() {
  const {
    adjustments,
    isLoading,
    error: adjustmentsError,
  } = useStockAdjustments()
  const { items, error: inventoryError } = useInventory()

  if (isLoading) {
    return <PageState kind="loading" title="Loading adjustment history" />
  }
  if (adjustmentsError || inventoryError) {
    const error = adjustmentsError ?? inventoryError
    return (
      <PageState
        kind="error"
        title="Adjustment history could not be loaded"
        description={error?.message}
      />
    )
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · HISTORY</div>
          <h1>Adjustment history</h1>
          <p>Review server-recorded preparation, approval, and posting information.</p>
        </div>
      </div>
      <PageState
        kind="success"
        title="Posted changes are in the stock ledger"
        description="Each posted adjustment has an authorised approver and a ledger transaction. Drafts and pending approvals do not change balances."
      />
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">AUDIT TRAIL</span>
            <h2>Adjustment records</h2>
            <p>{adjustments.length} records · approval and posting details from the CLZ API</p>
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
                  <th scope="col">REASON / NOTES</th>
                  <th scope="col">PREPARED</th>
                  <th scope="col">APPROVAL HISTORY</th>
                  <th scope="col">POSTED</th>
                  <th scope="col">STATUS</th>
                </tr>
              </thead>
              <tbody>
                {adjustments.map((adjustment) => {
                  const item = items.find((record) => record.id === adjustment.item_id)
                  return (
                    <tr key={adjustment.id}>
                      <td><strong>{adjustment.reference}</strong><br />{item?.partNumber ?? adjustment.item_id} · {item?.description ?? '—'}</td>
                      <td>{adjustment.previous_balance ?? '—'} → <strong>{adjustment.proposed_balance ?? '—'}</strong></td>
                      <td>{adjustment.reason}<br /><small>{adjustment.notes || 'No supporting remarks'}</small></td>
                      <td>{adjustment.prepared_by_display_name}<br /><small>{formatDate(adjustment.created_at)}</small></td>
                      <td>
                        {adjustment.approved_by_display_name ?? 'Not approved'}
                        <br />
                        <small>{formatDate(adjustment.approved_at)}</small>
                        {adjustment.approval_comments && <><br /><small>{adjustment.approval_comments}</small></>}
                      </td>
                      <td>{formatDate(adjustment.posted_at)}</td>
                      <td><StockAdjustmentStatusBadge status={adjustment.status} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState kind="empty" title="No adjustment records" description="Submitted requests will appear here." />
        )}
      </section>
    </div>
  )
}
