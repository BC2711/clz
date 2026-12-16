import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import {
  getPurchaseOrder,
  getPurchaseRequestQuotations,
} from '../../services/api/procurement'

export function PurchaseOrderCreatePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const initialRequestId = searchParams.get('requestId') ?? ''
  const { suppliers, purchaseRequests, createPurchaseOrder, addPurchaseOrderItems } = useProcurement()
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('purchase_orders:manage')
  const [requestId, setRequestId] = useState(initialRequestId)
  const [supplierId, setSupplierId] = useState('')
  const [quotationId, setQuotationId] = useState('')
  const [unitPrices, setUnitPrices] = useState<Record<string, string>>({})
  const [draftOrderId, setDraftOrderId] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const eligibleRequests = purchaseRequests.filter((request) => request.status === 'Finance Approved')
  const request = eligibleRequests.find((record) => record.id === requestId)
  const quotationsQuery = useQuery({
    queryKey: ['procurement', 'purchase-requests', requestId, 'quotations'],
    queryFn: ({ signal }) => getPurchaseRequestQuotations(requestId, signal),
    enabled: Boolean(requestId),
  })
  const supplierQuotes = (quotationsQuery.data ?? []).filter((quote) => !supplierId || quote.supplier_id === supplierId)

  if (!canManage) return <PageState kind="error" title="Purchase-order management permission required" />

  const create = async () => {
    setError('')
    if (!request) return setError('Choose a Finance-approved purchase request.')
    if (!supplierId) return setError('Choose an active supplier.')
    const invalid = request.items.find((line) => {
      const value = unitPrices[line.id] ?? (line.estimated_unit_price === null ? '' : String(line.estimated_unit_price))
      return !value || !Number.isFinite(Number(value)) || Number(value) < 0
    })
    if (invalid) return setError('Enter an order unit price for every purchase-request line.')
    setSaving(true)
    try {
      const draftId = draftOrderId || (await createPurchaseOrder({
          supplier_id: supplierId,
          purchase_request_id: request.id,
          supplier_quotation_id: quotationId || null,
          notes: null,
        })).id
      setDraftOrderId(draftId)
      const existing = await getPurchaseOrder(draftId)
      if (existing.items.length) {
        navigate(`/purchase-orders/${existing.id}`)
        return
      }
      const created = await addPurchaseOrderItems(
        draftId,
        request.items.map((line) => ({
          purchase_request_item_id: line.id,
          item_id: line.item_id,
          description: line.description,
          quantity_ordered: Number(line.quantity_requested),
          unit_price: Number(unitPrices[line.id] ?? line.estimated_unit_price),
          currency_code: line.currency_code ?? 'ZMW',
          notes: null,
        })),
      )
      navigate(`/purchase-orders/${created.id}`)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The purchase-order draft could not be created.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading"><div><div className="eyebrow">PROCUREMENT · PURCHASE ORDER</div><h1>Create purchase order</h1><p>Orders must be linked to a Finance-approved expenditure request.</p></div></div>
      <PageState kind="success" title="Placing an order does not receive stock" description="Only confirmed Goods Received Notes update inventory. A draft can be placed only after Finance approves its linked request." />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <section className="transaction-panel">
        <div className="transaction-form-grid">
          <label className="workflow-field"><span>Finance-approved request</span><select value={requestId} disabled={Boolean(draftOrderId)} onChange={(event) => { setRequestId(event.target.value); setQuotationId(''); setDraftOrderId('') }}><option value="">Select request</option>{eligibleRequests.map((record) => <option key={record.id} value={record.id}>{record.reference} · {record.items.length} lines</option>)}</select></label>
          <label className="workflow-field"><span>Supplier</span><select value={supplierId} disabled={Boolean(draftOrderId)} onChange={(event) => { setSupplierId(event.target.value); setQuotationId('') }}><option value="">Select active supplier</option>{suppliers.filter((supplier) => supplier.is_active).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
          <label className="workflow-field"><span>Supplier quotation (optional)</span><select value={quotationId} onChange={(event) => setQuotationId(event.target.value)}><option value="">No linked quotation</option>{supplierQuotes.map((quote) => <option key={quote.id} value={quote.id}>{quote.quote_reference} · {quote.supplier_name}</option>)}</select></label>
        </div>
        {quotationsQuery.error && <div className="workflow-error" role="alert">{quotationsQuery.error.message}</div>}
        {request ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table purchase-request-lines-table">
              <thead><tr><th>REQUEST LINE</th><th>ORDER QTY</th><th>UNIT PRICE</th></tr></thead>
              <tbody>{request.items.map((line) => <tr key={line.id}><td>{line.description}</td><td>{line.quantity_requested}</td><td><label className="sr-only" htmlFor={`price-${line.id}`}>Unit price for {line.description}</label><input id={`price-${line.id}`} type="number" min="0" step="0.000001" value={unitPrices[line.id] ?? (line.estimated_unit_price === null ? '' : String(line.estimated_unit_price))} onChange={(event) => setUnitPrices((current) => ({ ...current, [line.id]: event.target.value }))} /></td></tr>)}</tbody>
            </table>
          </div>
        ) : <PageState kind="empty" title="No Finance-approved request selected" description="An order cannot be created until Finance approves a purchase request." />}
        <div className="transaction-form-footer"><p>Creating a PO or placing it does not change stock balances.</p><div><Link className="inventory-button inventory-button--secondary" to="/purchase-orders"><ArrowLeft size={14} /> Cancel</Link><button className="inventory-button inventory-button--primary" disabled={saving || !request} onClick={() => void create()}>{saving ? 'Saving…' : draftOrderId ? 'Retry adding order lines' : 'Create draft order'}</button></div></div>
      </section>
    </div>
  )
}
