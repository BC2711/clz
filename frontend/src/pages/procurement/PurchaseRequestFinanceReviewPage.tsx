import { useState } from 'react'
import { ArrowLeft, CheckCheck } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'

export function PurchaseRequestFinanceReviewPage() {
  const { purchaseRequestId } = useParams()
  const navigate = useNavigate()
  const { purchaseRequests, decideExpenditure } = useProcurement()
  const { items } = useInventory()
  const { hasPermission } = usePermissions()
  const canReview = hasPermission('expenditure_requests:review')
  const [comments, setComments] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const request = purchaseRequests.find((record) => record.id === purchaseRequestId)

  if (!canReview) {
    return <PageState kind="error" title="Finance expenditure permission required" description="Ordinary stock requisition permissions do not grant access to purchasing expenditure approvals." />
  }
  if (!request) {
    return <div className="page workflow-page procurement-page"><PageState kind="error" title="Purchase request not found" /><Link className="inventory-button inventory-button--secondary" to="/purchase-requests">Request register</Link></div>
  }
  const total = request.items.reduce(
    (sum, line) => sum + Number(line.quantity_requested) * Number(line.estimated_unit_price ?? 0),
    0,
  )

  const decide = async (decision: 'Approved' | 'Rejected') => {
    setError('')
    if (decision === 'Rejected' && !comments.trim()) {
      setError('Enter a reason before rejecting this request.')
      return
    }
    setSaving(true)
    try {
      const updated = await decideExpenditure(request.id, decision, comments.trim() || null)
      navigate(`/purchase-requests/${request.id}`, {
        state: { message: `Finance ${decision.toLocaleLowerCase()} ${updated.reference}.` },
      })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The Finance decision could not be recorded.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div><div className="eyebrow">FINANCE · EXPENDITURE DECISION</div><h1>{request.reference}</h1><p>Purchasing expenditure approval · Department {request.department_id ?? 'not specified'}</p></div>
        <ProcurementStatusBadge status={request.status} />
      </div>
      <PageState kind="success" title="Finance decision is separate from stores requisitions" description="This decision authorises or rejects expenditure only. It does not issue stock, create a purchase order, or approve an ordinary departmental stock requisition." />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {request.status !== 'Pending Finance Approval' ? (
        <section className="transaction-panel">
          <PageState kind="empty" title="No Finance decision is pending" description={`This request is currently ${request.status}.`} />
          <Link className="inventory-button inventory-button--secondary" to={`/purchase-requests/${request.id}`}>Open request details</Link>
        </section>
      ) : (
        <>
          <section className="transaction-panel">
            <div className="transaction-panel-heading"><div><span className="transaction-kicker">EXPENDITURE SUMMARY</span><h2>{request.notes || 'No business justification entered'}</h2></div></div>
            <div className="procurement-summary-stats">
              <div><span>Requester</span><strong>{request.requested_by_id}</strong></div>
              <div><span>Estimated total</span><strong>{request.items.some((line) => line.estimated_unit_price === null) ? 'Incomplete estimate' : `ZMW ${total.toLocaleString()}`}</strong></div>
              <div><span>Items</span><strong>{request.items.length}</strong></div>
            </div>
            <div className="transaction-table-scroll">
              <table className="transaction-table purchase-request-lines-table">
                <thead><tr><th>ITEM / DESCRIPTION</th><th>QUANTITY</th><th>EST. UNIT PRICE</th><th>EST. LINE TOTAL</th></tr></thead>
                <tbody>{request.items.map((line) => {
                  const item = items.find((record) => record.id === line.item_id)
                  return <tr key={line.id}><td>{item?.partNumber ?? line.description} · {item?.description ?? ''}</td><td>{line.quantity_requested}</td><td>{line.estimated_unit_price === null ? '—' : `${line.currency_code} ${line.estimated_unit_price}`}</td><td>{line.estimated_unit_price === null ? '—' : `${line.currency_code} ${(Number(line.quantity_requested) * Number(line.estimated_unit_price)).toLocaleString()}`}</td></tr>
                })}</tbody>
              </table>
            </div>
          </section>
          <section className="transaction-panel">
            <label className="workflow-field"><span>Decision comments{comments.trim() ? '' : ' (required for rejection)'}</span><textarea rows={4} maxLength={2000} value={comments} onChange={(event) => setComments(event.target.value)} /></label>
            <div className="transaction-form-footer">
              <p>Finance approval remains distinct from Procurement purchase-order management.</p>
              <div>
                <Link className="inventory-button inventory-button--secondary" to={`/purchase-requests/${request.id}`}><ArrowLeft size={14} /> Cancel</Link>
                <button className="inventory-button inventory-button--danger" disabled={saving} onClick={() => void decide('Rejected')}>Reject expenditure</button>
                <button className="inventory-button inventory-button--primary" disabled={saving} onClick={() => void decide('Approved')}><CheckCheck size={14} /> {saving ? 'Recording…' : 'Approve expenditure'}</button>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
