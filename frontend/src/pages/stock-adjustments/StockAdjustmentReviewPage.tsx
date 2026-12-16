import { ArrowRight, ClipboardList } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockAdjustments } from '../../context/useStockAdjustments'

export function StockAdjustmentReviewPage() {
  const {
    adjustments,
    isLoading,
    error: adjustmentsError,
  } = useStockAdjustments()
  const { items, error: inventoryError } = useInventory()
  const pending = adjustments.filter((record) => record.status === 'Pending Approval')

  if (isLoading) {
    return <PageState kind="loading" title="Loading adjustment review queue" />
  }
  if (adjustmentsError || inventoryError) {
    const error = adjustmentsError ?? inventoryError
    return (
      <PageState
        kind="error"
        title="Adjustment review data could not be loaded"
        description={error?.message}
      />
    )
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · REVIEW</div>
          <h1>Adjustment review queue</h1>
          <p>Inspect backend-recorded reasons and proposed balances before authorisation.</p>
        </div>
      </div>
      <PageState
        kind="success"
        title="Review is separate from approval"
        description="Review does not change stock. Only an authorised account can approve, followed by a separate posting action."
      />
      <div className="stocktake-quick-links stock-adjustment-links">
        <Link to="/stock-adjustments"><ClipboardList size={15} /> All adjustments</Link>
        <Link to="/stock-adjustments/approvals"><ArrowRight size={15} /> Approval and posting screen</Link>
      </div>
      {pending.length === 0 ? (
        <section className="transaction-panel">
          <PageState kind="empty" title="No requests awaiting approval" description="Submitted adjustment requests will appear here." />
        </section>
      ) : (
        <div className="stock-adjustment-review-list">
          {pending.map((adjustment) => {
            const item = items.find((record) => record.id === adjustment.item_id)
            const storeName =
              item?.locations?.find((location) => location.storeId === adjustment.store_id)?.storeName ??
              adjustment.store_id
            return (
              <article className="transaction-panel stock-adjustment-review-card" key={adjustment.id}>
                <div className="stock-adjustment-review-heading">
                  <div>
                    <span className="transaction-kicker">{adjustment.reference}</span>
                    <h2>{item?.partNumber ?? adjustment.item_id} · {item?.description ?? 'Item unavailable'}</h2>
                  </div>
                  <StockAdjustmentStatusBadge status={adjustment.status} />
                </div>
                <div className="stock-adjustment-review-values">
                  <div><span>Previous balance</span><strong>{adjustment.previous_balance ?? '—'}</strong></div>
                  <div><span>Proposed new balance</span><strong>{adjustment.proposed_balance ?? '—'}</strong></div>
                  <div><span>Change</span><strong>{Number(adjustment.quantity_delta) > 0 ? '+' : ''}{adjustment.quantity_delta}</strong></div>
                </div>
                <dl className="stock-adjustment-review-details">
                  <div><dt>Store</dt><dd>{storeName}</dd></div>
                  <div><dt>Bin</dt><dd>{item?.locations?.find((location) => location.binLocationId === adjustment.bin_location_id)?.binLocationCode ?? 'No bin'}</dd></div>
                  <div><dt>Reason</dt><dd>{adjustment.reason}</dd></div>
                  <div><dt>Supporting remarks</dt><dd>{adjustment.notes || 'None provided'}</dd></div>
                  <div><dt>Prepared by</dt><dd>{adjustment.prepared_by_display_name} · {new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(adjustment.created_at))}</dd></div>
                  {adjustment.supporting_document && (
                    <div><dt>Supporting document reference</dt><dd>{adjustment.supporting_document}</dd></div>
                  )}
                </dl>
                <div className="stock-adjustment-review-footer">
                  <span>Reviewing this request does not reserve or modify inventory.</span>
                  <Link className="inventory-button inventory-button--primary" to="/stock-adjustments/approvals">
                    Open approval screen <ArrowRight size={15} />
                  </Link>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
