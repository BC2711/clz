import { useState } from 'react'
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function PurchaseRequestDetailPage() {
  const location = useLocation()
  const { purchaseRequestId } = useParams()
  const { purchaseRequests, submitPurchaseRequest, decidePurchaseRequest } = useProcurement()
  const { items } = useInventory()
  const { role, can } = useDemoRole()
  const [approver, setApprover] = useState('')
  const [reason, setReason] = useState('')
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const request = purchaseRequests.find((record) => record.id === purchaseRequestId)

  if (!request) {
    return <div className="page workflow-page procurement-page"><PageState kind="error" title="Purchase request not found" description="Return to the request register and select an available record." /><Link className="inventory-button inventory-button--secondary" to="/purchase-requests">Request register</Link></div>
  }

  const total = request.lines.reduce(
    (sum, line) => sum + line.quantity * line.estimatedUnitCostZmw,
    0,
  )
  const routeMessage =
    location.state &&
    typeof location.state === 'object' &&
    'message' in location.state &&
    typeof location.state.message === 'string'
      ? location.state.message
      : ''

  const submit = () => {
    setError('')
    const result = submitPurchaseRequest(request.id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setFeedback('Submitted for Finance review. No purchase order has been created.')
  }

  const decide = (decision: 'Approved' | 'Rejected') => {
    setError('')
    const result = decidePurchaseRequest(request.id, approver, decision, reason)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setFeedback(`Purchase request ${decision.toLocaleLowerCase()} by Procurement.`)
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PURCHASE REQUEST DETAILS</div>
          <h1>{request.reference}</h1>
          <p>{request.department} · Requested by {request.requestedBy}</p>
        </div>
        <ProcurementStatusBadge status={request.status} />
      </div>
      <PageState
        kind="success"
        title="Demo request record"
        description={`Current preview role: ${role}. Status changes are temporary and do not create a supplier order.`}
      />
      {feedback && <div className="workflow-success" role="status">{feedback}</div>}
      {routeMessage && <div className="workflow-success" role="status">{routeMessage}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <div className="procurement-detail-grid">
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div><span className="transaction-kicker">REQUEST SUMMARY</span><h2>Business need</h2></div>
          </div>
          <p className="procurement-business-need">{request.businessNeed}</p>
          <div className="procurement-summary-stats">
            <div><span>Department</span><strong>{request.department}</strong></div>
            <div><span>Requester</span><strong>{request.requestedBy}</strong></div>
            <div><span>Estimated total</span><strong>ZMW {total.toLocaleString()}</strong></div>
            <div><span>Created</span><strong>{formatDate(request.createdAt)}</strong></div>
          </div>
        </section>
        <section className="transaction-panel procurement-review-summary">
          <div className="transaction-panel-heading">
            <div><span className="transaction-kicker">FINANCE REVIEW</span><h2>Review status</h2></div>
          </div>
          <p><strong>{request.financeReviewer ? 'Reviewed' : 'Not reviewed'}</strong></p>
          {request.financeReviewer && <p>Reviewer: {request.financeReviewer}<br />{request.financeReviewedAt ? formatDate(request.financeReviewedAt) : ''}</p>}
          <p>{request.financeReviewNotes || 'No Finance review note recorded.'}</p>
          {can('purchaseRequests:financeReview') && request.status === 'Pending Finance Review' && (
            <Link className="inventory-button inventory-button--secondary" to={`/purchase-requests/${request.id}/finance-review`}>
              Open Finance review <ArrowRight size={14} />
            </Link>
          )}
        </section>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">REQUEST LINES</span><h2>Items ({request.lines.length})</h2></div>
        </div>
        <div className="transaction-table-scroll">
          <table className="transaction-table purchase-request-lines-table">
            <thead><tr><th scope="col">PART NUMBER</th><th scope="col">DESCRIPTION</th><th scope="col">QUANTITY</th><th scope="col">EST. UNIT COST</th><th scope="col">EST. LINE TOTAL</th></tr></thead>
            <tbody>
              {request.lines.map((line) => {
                const item = items.find((record) => record.id === line.itemId)
                return (
                  <tr key={line.id}>
                    <td><strong>{item?.partNumber ?? 'Item unavailable'}</strong></td>
                    <td>{item?.description ?? '—'}</td>
                    <td>{line.quantity} {item?.unit ?? ''}</td>
                    <td>ZMW {line.estimatedUnitCostZmw.toLocaleString()}</td>
                    <td>ZMW {(line.quantity * line.estimatedUnitCostZmw).toLocaleString()}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="transaction-panel procurement-timeline-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">STATUS HISTORY</span><h2>Approval timeline</h2></div>
        </div>
        <ol className="procurement-timeline">
          {request.timeline.map((event) => (
            <li key={event.id}>
              <span className="procurement-timeline-dot" />
              <div><strong>{event.description}</strong><span>{event.actor} · {formatDate(event.date)}</span></div>
              <ProcurementStatusBadge status={event.status} />
            </li>
          ))}
        </ol>
      </section>
      {can('purchaseRequests:manage') && request.status === 'Draft' && (
        <div className="procurement-action-bar">
          <span>Submitting sends this request to Finance review; it does not create a purchase order.</span>
          <button className="inventory-button inventory-button--primary" type="button" onClick={submit}>Submit for Finance review</button>
        </div>
      )}
      {can('purchaseRequests:manage') && request.status === 'Pending Procurement Approval' && (
        <section className="transaction-panel procurement-decision-panel">
          <div className="transaction-panel-heading">
            <div><span className="transaction-kicker">PROCUREMENT DECISION</span><h2>Approve or reject request</h2></div>
            <ShieldCheck size={18} />
          </div>
          <div className="transaction-form-grid">
            <label className="workflow-field"><span>Decision maker <b>*</b></span><input value={approver} onChange={(event) => setApprover(event.target.value)} /></label>
            <label className="workflow-field procurement-decision-reason"><span>Decision note{request.status === 'Pending Procurement Approval' ? ' / rejection reason' : ''}</span><textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          </div>
          <div className="procurement-action-bar">
            <span>Only Procurement can record the final request decision.</span>
            <div>
              <button className="inventory-button inventory-button--danger" type="button" onClick={() => decide('Rejected')}>Reject request</button>
              <button className="inventory-button inventory-button--primary" type="button" onClick={() => decide('Approved')}>Approve request</button>
            </div>
          </div>
        </section>
      )}
      <div className="stocktake-quick-links">
        <Link to="/purchase-requests"><ArrowLeft size={14} /> Request register</Link>
        {request.status === 'Approved' && <Link to="/purchase-orders">View purchase orders</Link>}
      </div>
    </div>
  )
}
