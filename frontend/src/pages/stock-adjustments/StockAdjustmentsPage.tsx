import { ArrowRight, ClipboardList, FileClock, Plus } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useStockAdjustments } from '../../context/useStockAdjustments'
import { useInventory } from '../../context/useInventory'
import { usePermissions } from '../../context/usePermissions'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function StockAdjustmentsPage() {
  const location = useLocation()
  const { adjustments, isLoading, error: adjustmentsError } = useStockAdjustments()
  const { items, error: inventoryError } = useInventory()
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('stock_adjustments:manage')
  const state = location.state
  const message =
    state && typeof state === 'object' && 'message' in state &&
    typeof state.message === 'string'
      ? state.message
      : ''
  const pending = adjustments.filter((record) => record.status === 'Pending Approval').length
  const approved = adjustments.filter((record) => record.status === 'Approved').length
  const posted = adjustments.filter((record) => record.status === 'Posted').length

  if (isLoading) {
    return <PageState kind="loading" title="Loading stock adjustment records" />
  }
  if (adjustmentsError) {
    return (
      <PageState
        kind="error"
        title="Stock adjustment records could not be loaded"
        description={adjustmentsError.message}
      />
    )
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY CONTROL</div>
          <h1>Stock adjustments</h1>
          <p>Prepare, review, approve, and explicitly post proposed stock balance changes.</p>
        </div>
        {canManage && (
          <Link className="inventory-button inventory-button--primary" to="/stock-adjustments/new">
            <Plus size={15} /> Prepare adjustment
          </Link>
        )}
      </div>
      <PageState
        kind="success"
        title="Approval is required before posting"
        description="A posted adjustment is recorded in the stock ledger. Approval alone never changes inventory."
      />
      {message && <div className="workflow-success" role="status">{message}</div>}
      {inventoryError && (
        <div className="workflow-error" role="alert">
          {inventoryError.message}
        </div>
      )}
      <div className="workflow-metric-grid">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Pending approval</span>
          <strong>{pending}</strong>
          <small>Awaiting an authorised approver</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Approved, not posted</span>
          <strong>{approved}</strong>
          <small>Balance unchanged until explicitly posted</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Posted records</span>
          <strong>{posted}</strong>
          <small>Recorded in the stock ledger</small>
        </div>
      </div>
      <div className="stocktake-quick-links stock-adjustment-links">
        {canManage && <Link to="/stock-adjustments/new"><Plus size={15} /> Prepare adjustment</Link>}
        {canManage && <Link to="/stock-adjustments/review"><ClipboardList size={15} /> Review queue</Link>}
        <Link to="/stock-adjustments/approvals"><ArrowRight size={15} /> Approvals and posting</Link>
        <Link to="/stock-adjustments/history"><FileClock size={15} /> Adjustment history</Link>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">ADJUSTMENT REGISTER</span>
            <h2>Requests and recorded history</h2>
            <p>{adjustments.length} records from the CLZ API</p>
          </div>
        </div>
        {adjustments.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table transaction-register-table">
              <thead>
                <tr>
                  <th scope="col">REFERENCE</th>
                  <th scope="col">ITEM</th>
                  <th scope="col">PREVIOUS → PROPOSED</th>
                  <th scope="col">PREPARED BY</th>
                  <th scope="col">PREPARED</th>
                  <th scope="col">STATUS</th>
                  <th scope="col">ACTION</th>
                </tr>
              </thead>
              <tbody>
                {adjustments.map((adjustment) => {
                  const item = items.find((record) => record.id === adjustment.item_id)
                  const actionPath =
                    adjustment.status === 'Pending Approval'
                      ? '/stock-adjustments/review'
                      : adjustment.status === 'Approved'
                        ? '/stock-adjustments/approvals'
                        : '/stock-adjustments/history'
                  return (
                    <tr key={adjustment.id}>
                      <td><strong>{adjustment.reference}</strong></td>
                      <td>{item?.partNumber ?? adjustment.item_id}<br /><small>{item?.description ?? '—'}</small></td>
                      <td>{adjustment.previous_balance ?? '—'} → <strong>{adjustment.proposed_balance ?? '—'}</strong></td>
                      <td>{adjustment.prepared_by_display_name}</td>
                      <td>{formatDate(adjustment.created_at)}</td>
                      <td><StockAdjustmentStatusBadge status={adjustment.status} /></td>
                      <td>
                        <Link className="workflow-table-action" to={actionPath}>
                          Open <ArrowRight size={14} />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState kind="empty" title="No adjustment requests" description="Prepare a request when a verified stock balance needs a proposed correction." />
        )}
      </section>
    </div>
  )
}
