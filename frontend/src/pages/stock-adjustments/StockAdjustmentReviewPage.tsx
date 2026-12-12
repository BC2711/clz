import { ArrowRight, ClipboardList } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockAdjustments } from '../../context/useStockAdjustments'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function StockAdjustmentReviewPage() {
  const { adjustments } = useStockAdjustments()
  const { items } = useInventory()
  const pending = adjustments.filter((record) => record.status === 'Pending Approval')

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · REVIEW</div>
          <h1>Adjustment review queue</h1>
          <p>Inspect the supporting information and proposed balance changes before authorisation.</p>
        </div>
        <span className="workflow-demo-label">REVIEW ONLY</span>
      </div>
      <PageState
        kind="success"
        title="Review is separate from approval"
        description="This queue displays requests for review. Review does not change stock; only the named approver can approve, followed by a separate posting confirmation."
      />
      <div className="stocktake-quick-links stock-adjustment-links">
        <Link to="/stock-adjustments"><ClipboardList size={15} /> All adjustments</Link>
        <Link to="/stock-adjustments/approvals"><ArrowRight size={15} /> Approval and posting screen</Link>
      </div>
      {pending.length === 0 ? (
        <section className="transaction-panel">
          <PageState kind="empty" title="No requests awaiting review" description="Submitted adjustment requests will appear here." />
        </section>
      ) : (
        <div className="stock-adjustment-review-list">
          {pending.map((adjustment) => {
            const item = items.find((record) => record.id === adjustment.itemId)
            return (
              <article className="transaction-panel stock-adjustment-review-card" key={adjustment.id}>
                <div className="stock-adjustment-review-heading">
                  <div>
                    <span className="transaction-kicker">{adjustment.reference}</span>
                    <h2>{item?.partNumber ?? 'Item unavailable'} · {item?.description ?? '—'}</h2>
                  </div>
                  <StockAdjustmentStatusBadge status={adjustment.status} />
                </div>
                <div className="stock-adjustment-review-values">
                  <div><span>Previous balance</span><strong>{adjustment.previousBalance}</strong></div>
                  <div><span>Proposed new balance</span><strong>{adjustment.proposedBalance}</strong></div>
                  <div><span>Change</span><strong>{adjustment.proposedBalance - adjustment.previousBalance > 0 ? '+' : ''}{adjustment.proposedBalance - adjustment.previousBalance}</strong></div>
                </div>
                <dl className="stock-adjustment-review-details">
                  <div><dt>Reason</dt><dd>{adjustment.reason}</dd></div>
                  <div><dt>Supporting remarks</dt><dd>{adjustment.supportingRemarks || 'None provided'}</dd></div>
                  <div><dt>Prepared by</dt><dd>{adjustment.preparedBy} · {formatDate(adjustment.preparedAt)}</dd></div>
                  <div><dt>Authorised approver</dt><dd>{adjustment.authorisedApprover}</dd></div>
                  <div>
                    <dt>Supporting documents</dt>
                    <dd>{adjustment.supportingDocuments.length ? adjustment.supportingDocuments.join(', ') : 'None attached'}</dd>
                  </div>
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
