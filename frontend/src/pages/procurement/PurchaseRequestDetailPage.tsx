import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Plus } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'
import {
  getPurchaseRequest,
  getPurchaseRequestApprovals,
  getPurchaseRequestHistory,
  getPurchaseRequestQuotations,
} from '../../services/api/procurement'

export function PurchaseRequestDetailPage() {
  const location = useLocation()
  const { purchaseRequestId } = useParams()
  const { submitPurchaseRequest, createQuotation, suppliers } = useProcurement()
  const { items } = useInventory()
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canManage = hasPermission('purchase_requests:manage')
  const canQuote = hasPermission('supplier_quotations:manage')
  const canRead = hasAnyPermission(['purchase_requests:manage', 'expenditure_requests:read', 'expenditure_requests:review'])
  const [supplierId, setSupplierId] = useState('')
  const [quoteReference, setQuoteReference] = useState('')
  const [currency, setCurrency] = useState('ZMW')
  const [unitPrices, setUnitPrices] = useState<Record<string, string>>({})
  const [quoteError, setQuoteError] = useState('')
  const [quoteNotice, setQuoteNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const requestQuery = useQuery({
    queryKey: ['procurement', 'purchase-requests', purchaseRequestId, 'detail'],
    queryFn: ({ signal }) => getPurchaseRequest(purchaseRequestId!, signal),
    enabled: Boolean(purchaseRequestId && canRead),
  })
  const request = requestQuery.data
  const approvalsQuery = useQuery({
    queryKey: ['procurement', 'purchase-requests', purchaseRequestId, 'approvals'],
    queryFn: ({ signal }) => getPurchaseRequestApprovals(purchaseRequestId!, signal),
    enabled: Boolean(purchaseRequestId && request && canRead),
  })
  const historyQuery = useQuery({
    queryKey: ['procurement', 'purchase-requests', purchaseRequestId, 'history'],
    queryFn: ({ signal }) => getPurchaseRequestHistory(purchaseRequestId!, signal),
    enabled: Boolean(purchaseRequestId && request && canRead),
  })
  const quotationsQuery = useQuery({
    queryKey: ['procurement', 'purchase-requests', purchaseRequestId, 'quotations'],
    queryFn: ({ signal }) => getPurchaseRequestQuotations(purchaseRequestId!, signal),
    enabled: Boolean(purchaseRequestId && request && canRead),
  })

  if (!canRead) return <PageState kind="error" title="Purchasing access required" />
  if (requestQuery.isLoading) return <PageState kind="loading" title="Loading purchase request" />
  if (requestQuery.error) {
    return <PageState kind="error" title="Purchase request could not be loaded" description={requestQuery.error.message} />
  }
  if (!request) {
    return <div className="page workflow-page procurement-page"><PageState kind="error" title="Purchase request not found" description="Return to the request register and select an available record." /><Link className="inventory-button inventory-button--secondary" to="/purchase-requests">Request register</Link></div>
  }
  const total = request.items.reduce(
    (sum, line) => sum + Number(line.quantity_requested) * Number(line.estimated_unit_price ?? 0),
    0,
  )
  const routeMessage =
    location.state && typeof location.state === 'object' && 'message' in location.state && typeof location.state.message === 'string'
      ? location.state.message
      : ''
  const submit = async () => {
    setError('')
    setBusy(true)
    try {
      await submitPurchaseRequest(request.id)
      setFeedback('Submitted for Finance expenditure approval. No stock has changed.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The purchase request could not be submitted.')
    } finally {
      setBusy(false)
    }
  }
  const saveQuotation = async () => {
    setQuoteError('')
    setQuoteNotice('')
    if (!supplierId || !quoteReference.trim()) {
      setQuoteError('Choose a supplier and enter the quotation reference.')
      return
    }
    const invalidPrice = request.items.find((line) => {
      const value = unitPrices[line.id]
      return !value || !Number.isFinite(Number(value)) || Number(value) < 0
    })
    if (invalidPrice) {
      setQuoteError('Enter a non-negative quoted unit price for every request line.')
      return
    }
    setBusy(true)
    try {
      await createQuotation(request.id, {
        supplier_id: supplierId,
        quote_reference: quoteReference.trim(),
        received_at: new Date().toISOString(),
        valid_until: null,
        currency_code: currency,
        total_amount: request.items.reduce((sum, line) => sum + Number(line.quantity_requested) * Number(unitPrices[line.id]), 0),
        document_reference: null,
        notes: null,
        items: request.items.map((line) => ({
          purchase_request_item_id: line.id,
          description: line.description,
          quantity_quoted: Number(line.quantity_requested),
          unit_price: Number(unitPrices[line.id]),
          notes: null,
        })),
      })
      setQuoteNotice('Supplier quotation recorded against this request.')
      setQuoteReference('')
    } catch (requestError) {
      setQuoteError(requestError instanceof Error ? requestError.message : 'Quotation could not be recorded.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div><div className="eyebrow">PURCHASE REQUEST DETAILS</div><h1>{request.reference}</h1><p>Requester {request.requested_by_id} · Department {request.department_id ?? 'not specified'}</p></div>
        <ProcurementStatusBadge status={request.status} />
      </div>
      <PageState kind="success" title="Purchasing expenditure record" description="Finance decisions on this request do not approve ordinary stock requisitions or issue stock." />
      {routeMessage && <div className="workflow-success" role="status">{routeMessage}</div>}
      {feedback && <div className="workflow-success" role="status">{feedback}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <section className="transaction-panel">
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">REQUEST SUMMARY</span><h2>{request.notes || 'No business justification entered'}</h2></div></div>
        <div className="procurement-summary-stats">
          <div><span>Requester</span><strong>{request.requested_by_id}</strong></div>
          <div><span>Estimated total</span><strong>{request.items.some((line) => line.estimated_unit_price === null) ? 'Incomplete estimate' : `ZMW ${total.toLocaleString()}`}</strong></div>
          <div><span>Created</span><strong>{new Date(request.requested_at).toLocaleString()}</strong></div>
          <div><span>Department</span><strong>{request.department_id ?? 'Not specified'}</strong></div>
        </div>
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">REQUEST LINES</span><h2>Items ({request.items.length})</h2></div></div>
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
      <section className="transaction-panel procurement-timeline-panel">
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">FINANCE APPROVAL HISTORY</span><h2>Decisions</h2></div></div>
        {approvalsQuery.isPending ? <PageState kind="loading" title="Loading approval decisions" /> :
          approvalsQuery.error ? <PageState kind="error" title="Approval history could not be loaded" description={approvalsQuery.error.message} /> :
            (approvalsQuery.data ?? []).length ? <ol className="procurement-timeline">{approvalsQuery.data?.map((decision) => (
              <li key={decision.id}><span className="procurement-timeline-dot" /><div><strong>{decision.decision}</strong><span>{decision.approver_display_name} · {new Date(decision.decided_at).toLocaleString()}</span><p>{decision.comments ?? 'No comments recorded.'}</p></div><ProcurementStatusBadge status={`Finance ${decision.decision}`} /></li>
            ))}</ol> : <PageState kind="empty" title="No Finance decision recorded" description="A decision will appear after an authorised Finance reviewer approves or rejects the expenditure request." />}
        <h3>Audit timeline</h3>
        {historyQuery.isPending ? <PageState kind="loading" title="Loading request history" /> :
          historyQuery.error ? <PageState kind="error" title="Request history could not be loaded" description={historyQuery.error.message} /> :
            (historyQuery.data ?? []).map((event) => <p key={event.id}><strong>{event.action}</strong> · {event.actor_id ?? 'System'} · {new Date(event.created_at).toLocaleString()}</p>)}
      </section>
      {request.status === 'Draft' && canManage && (
        <div className="procurement-action-bar"><span>Submitting requests Finance expenditure approval; it does not create an order.</span><button className="inventory-button inventory-button--primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Submitting…' : 'Submit for Finance approval'}</button></div>
      )}
      {request.status === 'Finance Approved' && hasPermission('purchase_orders:manage') && (
        <div className="procurement-action-bar"><span>Finance approved. Procurement may now create a linked purchase order.</span><Link className="inventory-button inventory-button--primary" to={`/purchase-orders/new?requestId=${request.id}`}>Create purchase order <ArrowRight size={14} /></Link></div>
      )}
      {canQuote && request.status !== 'Finance Rejected' && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading"><div><span className="transaction-kicker">SUPPLIER QUOTATIONS</span><h2>Quotation comparison</h2></div></div>
          {quoteNotice && <div className="workflow-success" role="status">{quoteNotice}</div>}
          {quoteError && <div className="workflow-error" role="alert">{quoteError}</div>}
          {quotationsQuery.isError ? <PageState kind="error" title="Quotations could not be loaded" description={quotationsQuery.error.message} /> :
            (quotationsQuery.data ?? []).map((quote) => <div key={quote.id}><strong>{quote.supplier_name} · {quote.quote_reference}</strong><p>{quote.currency_code} {quote.total_amount ?? 'Total unavailable'} · Received {new Date(quote.received_at).toLocaleDateString()}</p></div>)}
          <div className="transaction-form-grid">
            <label className="workflow-field"><span>Supplier</span><select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}><option value="">Select supplier</option>{suppliers.filter((supplier) => supplier.is_active).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
            <label className="workflow-field"><span>Quotation reference</span><input value={quoteReference} onChange={(event) => setQuoteReference(event.target.value)} /></label>
            <label className="workflow-field"><span>Currency</span><input value={currency} maxLength={20} onChange={(event) => setCurrency(event.target.value.toUpperCase())} /></label>
          </div>
          {request.items.map((line) => (
            <label className="workflow-field" key={line.id}>
              <span>{line.description} · quoted unit price</span>
              <input type="number" min="0" step="0.000001" value={unitPrices[line.id] ?? ''} onChange={(event) => setUnitPrices((current) => ({ ...current, [line.id]: event.target.value }))} />
            </label>
          ))}
          <button className="inventory-button inventory-button--secondary" disabled={busy} onClick={() => void saveQuotation()}><Plus size={14} /> Record quotation</button>
        </section>
      )}
      <div className="stocktake-quick-links"><Link to="/purchase-requests"><ArrowLeft size={14} /> Request register</Link></div>
    </div>
  )
}
