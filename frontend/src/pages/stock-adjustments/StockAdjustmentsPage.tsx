import { useState } from 'react'
import { ArrowRight, ClipboardList, FileClock, Plus } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useStockAdjustments } from '../../context/useStockAdjustments'
import { useInventory } from '../../context/useInventory'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function StockAdjustmentsPage() {
  const location = useLocation()
  const { adjustments, submitDraftAdjustment } = useStockAdjustments()
  const { items } = useInventory()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const pending = adjustments.filter((record) => record.status === 'Pending Approval').length
  const approved = adjustments.filter((record) => record.status === 'Approved').length
  const posted = adjustments.filter((record) => record.status === 'Posted').length
  const routeMessage =
    location.state &&
    typeof location.state === 'object' &&
    'message' in location.state &&
    typeof location.state.message === 'string'
      ? location.state.message
      : ''

  const submitDraft = (id: string) => {
    setError('')
    setMessage('')
    const result = submitDraftAdjustment(id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setMessage('Draft submitted for authorised approval. No stock balance has changed.')
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY CONTROL</div>
          <h1>Stock adjustments</h1>
          <p>Prepare, review, approve, and explicitly post proposed stock balance changes.</p>
        </div>
        <span className="workflow-demo-label">DEMO · CURRENT TAB ONLY</span>
      </div>
      <PageState
        kind="success"
        title="Approval is required before posting"
        description="Stocktakes never alter stock. A proposed adjustment changes a demo balance only after approval by the named approver and a separate explicit post action."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {message && <div className="workflow-success" role="status">{message}</div>}
      {routeMessage && <div className="workflow-success" role="status">{routeMessage}</div>}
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
          <small>Includes illustrative history</small>
        </div>
      </div>
      <div className="stocktake-quick-links stock-adjustment-links">
        <Link to="/stock-adjustments/new"><Plus size={15} /> Prepare adjustment</Link>
        <Link to="/stock-adjustments/review"><ClipboardList size={15} /> Review queue</Link>
        <Link to="/stock-adjustments/approvals"><ArrowRight size={15} /> Approvals and posting</Link>
        <Link to="/stock-adjustments/history"><FileClock size={15} /> Adjustment history</Link>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">ADJUSTMENT REGISTER</span>
            <h2>Requests and recorded history</h2>
            <p>{adjustments.length} records · examples are illustrative, new changes reset after reload</p>
          </div>
          <Link className="inventory-button inventory-button--primary" to="/stock-adjustments/new">
            <Plus size={15} /> Prepare adjustment
          </Link>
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
                  const item = items.find((record) => record.id === adjustment.itemId)
                  const actionPath = adjustment.status === 'Pending Approval'
                    ? '/stock-adjustments/review'
                    : adjustment.status === 'Approved'
                      ? '/stock-adjustments/approvals'
                      : adjustment.status === 'Posted' || adjustment.status === 'Rejected'
                        ? '/stock-adjustments/history'
                        : undefined
                  return (
                    <tr key={adjustment.id}>
                      <td><strong>{adjustment.reference}</strong></td>
                      <td>{item?.partNumber ?? 'Item unavailable'}<br /><small>{item?.description ?? '—'}</small></td>
                      <td>{adjustment.previousBalance} → <strong>{adjustment.proposedBalance}</strong></td>
                      <td>{adjustment.preparedBy}</td>
                      <td>{formatDate(adjustment.preparedAt)}</td>
                      <td><StockAdjustmentStatusBadge status={adjustment.status} /></td>
                      <td>
                        {adjustment.status === 'Draft' ? (
                          <button className="workflow-table-action" type="button" onClick={() => submitDraft(adjustment.id)}>
                            Submit <ArrowRight size={14} />
                          </button>
                        ) : actionPath ? (
                          <Link className="workflow-table-action" to={actionPath}>
                            Open <ArrowRight size={14} />
                          </Link>
                        ) : '—'}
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
