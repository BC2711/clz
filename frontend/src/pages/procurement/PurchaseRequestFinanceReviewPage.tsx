import { useState } from 'react'
import { ArrowLeft, CheckCheck } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'

export function PurchaseRequestFinanceReviewPage() {
  const { purchaseRequestId } = useParams()
  const navigate = useNavigate()
  const { purchaseRequests, recordFinanceReview } = useProcurement()
  const { items } = useInventory()
  const { can } = useDemoRole()
  const [reviewer, setReviewer] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const request = purchaseRequests.find((record) => record.id === purchaseRequestId)

  if (!request) {
    return <div className="page workflow-page procurement-page"><PageState kind="error" title="Purchase request not found" /><Link className="inventory-button inventory-button--secondary" to="/purchase-requests">Request register</Link></div>
  }
  if (!can('purchaseRequests:financeReview')) {
    return <div className="page workflow-page procurement-page"><PageState kind="error" title="Finance review permission required" description="Switch to the Finance demo role to perform this review action." /></div>
  }

  const total = request.lines.reduce(
    (sum, line) => sum + line.quantity * line.estimatedUnitCostZmw,
    0,
  )
  const review = () => {
    setError('')
    const result = recordFinanceReview(request.id, reviewer, notes)
    if (!result.ok) {
      setError(result.error)
      return
    }
    navigate(`/purchase-requests/${request.id}`, {
      state: { message: 'Finance review recorded. Procurement is now responsible for the request decision.' },
    })
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">FINANCE · REVIEW</div>
          <h1>{request.reference}</h1>
          <p>{request.department} · Submitted by {request.requestedBy}</p>
        </div>
        <ProcurementStatusBadge status={request.status} />
      </div>
      <PageState
        kind="success"
        title="Finance review does not approve the request"
        description="Record the financial review and notes. The request returns to Procurement for its separate approval decision."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {request.status !== 'Pending Finance Review' ? (
        <section className="transaction-panel">
          <PageState kind="empty" title="No Finance review action is pending" description="This request has already moved past Finance review or is still a draft." />
          <Link className="inventory-button inventory-button--secondary" to={`/purchase-requests/${request.id}`}>Open request details</Link>
        </section>
      ) : (
        <>
          <section className="transaction-panel">
            <div className="transaction-panel-heading">
              <div><span className="transaction-kicker">ESTIMATE REVIEW</span><h2>Request summary</h2></div>
            </div>
            <p className="procurement-business-need">{request.businessNeed}</p>
            <div className="procurement-summary-stats">
              <div><span>Department</span><strong>{request.department}</strong></div>
              <div><span>Requester</span><strong>{request.requestedBy}</strong></div>
              <div><span>Estimated total</span><strong>ZMW {total.toLocaleString()}</strong></div>
              <div><span>Items</span><strong>{request.lines.length}</strong></div>
            </div>
            <div className="transaction-table-scroll">
              <table className="transaction-table purchase-request-lines-table">
                <thead><tr><th scope="col">ITEM</th><th scope="col">QUANTITY</th><th scope="col">EST. UNIT COST</th><th scope="col">EST. TOTAL</th></tr></thead>
                <tbody>
                  {request.lines.map((line) => {
                    const item = items.find((record) => record.id === line.itemId)
                    return <tr key={line.id}><td>{item?.partNumber ?? 'Item unavailable'} · {item?.description ?? '—'}</td><td>{line.quantity} {item?.unit ?? ''}</td><td>ZMW {line.estimatedUnitCostZmw.toLocaleString()}</td><td>ZMW {(line.quantity * line.estimatedUnitCostZmw).toLocaleString()}</td></tr>
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <section className="transaction-panel">
            <div className="transaction-panel-heading">
              <div><span className="transaction-kicker">FINANCE REVIEW RECORD</span><h2>Reviewer and notes</h2></div>
            </div>
            <div className="transaction-form-grid">
              <label className="workflow-field"><span>Finance reviewer <b>*</b></span><input value={reviewer} onChange={(event) => setReviewer(event.target.value)} /></label>
              <label className="workflow-field"><span>Review notes</span><textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Record the outcome or supporting rationale" /></label>
            </div>
            <div className="transaction-form-footer">
              <p>This action records review only; it does not approve funding or issue an order.</p>
              <div>
                <Link className="inventory-button inventory-button--secondary" to={`/purchase-requests/${request.id}`}><ArrowLeft size={14} /> Cancel</Link>
                <button className="inventory-button inventory-button--primary" type="button" onClick={review}><CheckCheck size={14} /> Record Finance review</button>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
