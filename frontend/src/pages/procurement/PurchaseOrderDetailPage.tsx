import { useState } from 'react'
import { ArrowLeft, Plus, Truck } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'
import {
  isTrackingStatus,
  trackingStatuses,
  type TrackingStatus,
} from '../../context/ProcurementContextValue'
import { inventorySuppliers } from '../../data/mockInventory'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function PurchaseOrderDetailPage() {
  const { purchaseOrderId } = useParams()
  const { purchaseOrders, addQuotation, recordOrderTracking } = useProcurement()
  const { items } = useInventory()
  const { can } = useDemoRole()
  const [quotationSupplier, setQuotationSupplier] = useState(inventorySuppliers[0] ?? '')
  const [quotationReference, setQuotationReference] = useState('')
  const [quotationDate, setQuotationDate] = useState('')
  const [quotationTotal, setQuotationTotal] = useState('')
  const [validityDays, setValidityDays] = useState('')
  const [leadTimeDays, setLeadTimeDays] = useState('')
  const [trackingStatus, setTrackingStatus] = useState<TrackingStatus>('Acknowledged')
  const [trackingNote, setTrackingNote] = useState('')
  const [trackingActor, setTrackingActor] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const order = purchaseOrders.find((record) => record.id === purchaseOrderId)

  if (!order) {
    return <div className="page workflow-page procurement-page"><PageState kind="error" title="Purchase order not found" description="Return to the order register and select an available record." /><Link className="inventory-button inventory-button--secondary" to="/purchase-orders">Order register</Link></div>
  }

  const total = order.lines.reduce(
    (sum, line) => sum + line.quantity * line.unitPriceZmw,
    0,
  )

  const saveQuotation = () => {
    setError('')
    setNotice('')
    const result = addQuotation(order.id, {
      supplier: quotationSupplier,
      reference: quotationReference.trim(),
      quotedAt: quotationDate,
      totalZmw: Number(quotationTotal),
      validityDays: Number(validityDays),
      leadTimeDays: Number(leadTimeDays),
    })
    if (!result.ok) {
      setError(result.error)
      return
    }
    setQuotationReference('')
    setQuotationDate('')
    setQuotationTotal('')
    setValidityDays('')
    setLeadTimeDays('')
    setNotice('Quotation added to this current-tab demo order.')
  }

  const saveTracking = () => {
    setError('')
    setNotice('')
    const result = recordOrderTracking(
      order.id,
      trackingStatus,
      trackingNote,
      trackingActor,
    )
    if (!result.ok) {
      setError(result.error)
      return
    }
    setTrackingNote('')
    setNotice('Order tracking updated. No goods receipt or stock balance was recorded.')
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PURCHASE ORDER DETAILS</div>
          <h1>{order.reference}</h1>
          <p>{order.supplier} · Supplier reference {order.supplierReference}</p>
        </div>
        <ProcurementStatusBadge status={order.status} />
      </div>
      <PageState
        kind="success"
        title="Demo order record"
        description="Only Procurement can add quotations or tracking updates. Tracking does not confirm delivery or change inventory."
      />
      {notice && <div className="workflow-success" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <div className="procurement-summary-stats">
        <div><span>Purchase request</span><strong>{order.purchaseRequestReference}</strong></div>
        <div><span>Supplier</span><strong>{order.supplier}</strong></div>
        <div><span>Delivery store</span><strong>{order.store}</strong></div>
        <div><span>Expected delivery</span><strong>{order.expectedDeliveryDate}</strong></div>
        <div><span>Order total</span><strong>ZMW {total.toLocaleString()}</strong></div>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">ORDER LINES</span><h2>Items ({order.lines.length})</h2></div>
        </div>
        <div className="transaction-table-scroll">
          <table className="transaction-table purchase-request-lines-table">
            <thead><tr><th scope="col">PART NUMBER</th><th scope="col">DESCRIPTION</th><th scope="col">ORDERED QTY</th><th scope="col">UNIT PRICE</th><th scope="col">LINE TOTAL</th></tr></thead>
            <tbody>
              {order.lines.map((line) => {
                const item = items.find((record) => record.id === line.itemId)
                return <tr key={line.itemId}><td><strong>{item?.partNumber ?? 'Item unavailable'}</strong></td><td>{item?.description ?? '—'}</td><td>{line.quantity} {item?.unit ?? ''}</td><td>ZMW {line.unitPriceZmw.toLocaleString()}</td><td>ZMW {(line.quantity * line.unitPriceZmw).toLocaleString()}</td></tr>
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">SUPPLIER QUOTATIONS</span><h2>Quotation comparison</h2></div>
        </div>
        <div className="transaction-table-scroll">
          <table className="transaction-table purchase-request-lines-table">
            <thead><tr><th scope="col">SUPPLIER</th><th scope="col">QUOTE REF</th><th scope="col">QUOTED</th><th scope="col">TOTAL ZMW</th><th scope="col">VALID (DAYS)</th><th scope="col">LEAD TIME (DAYS)</th><th scope="col">SELECTION</th></tr></thead>
            <tbody>
              {order.quotations.map((quote) => (
                <tr key={quote.id}>
                  <td>{quote.supplier}</td><td>{quote.reference}</td><td>{quote.quotedAt}</td>
                  <td>ZMW {quote.totalZmw.toLocaleString()}</td><td>{quote.validityDays}</td><td>{quote.leadTimeDays}</td>
                  <td>{quote.selected ? <span className="workflow-status-badge workflow-status-badge--green">Selected</span> : 'Not selected'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {can('purchaseOrders:manage') && (
          <div className="procurement-inline-form">
            <div className="transaction-lines-heading"><h3>Add quotation <span>demo only</span></h3></div>
            <div className="transaction-form-grid">
              <label className="workflow-field"><span>Supplier</span><select value={quotationSupplier} onChange={(event) => setQuotationSupplier(event.target.value)}>{inventorySuppliers.map((supplier) => <option key={supplier}>{supplier}</option>)}</select></label>
              <label className="workflow-field"><span>Quotation reference</span><input value={quotationReference} onChange={(event) => setQuotationReference(event.target.value)} /></label>
              <label className="workflow-field"><span>Quote date</span><input type="date" value={quotationDate} onChange={(event) => setQuotationDate(event.target.value)} /></label>
              <label className="workflow-field"><span>Total (ZMW)</span><input type="number" min="0" step="0.01" value={quotationTotal} onChange={(event) => setQuotationTotal(event.target.value)} /></label>
              <label className="workflow-field"><span>Validity (days)</span><input type="number" min="0" step="1" value={validityDays} onChange={(event) => setValidityDays(event.target.value)} /></label>
              <label className="workflow-field"><span>Lead time (days)</span><input type="number" min="0" step="1" value={leadTimeDays} onChange={(event) => setLeadTimeDays(event.target.value)} /></label>
            </div>
            <button className="inventory-button inventory-button--secondary" type="button" onClick={saveQuotation}><Plus size={14} /> Add quotation</button>
          </div>
        )}
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">ORDER TRACKING</span><h2>Supplier progress</h2></div>
          <Truck size={18} />
        </div>
        <ol className="procurement-timeline">
          {order.tracking.map((event) => (
            <li key={event.id}>
              <span className="procurement-timeline-dot" />
              <div><strong>{event.note}</strong><span>{event.actor} · {formatDate(event.date)}</span></div>
              <ProcurementStatusBadge status={event.status} />
            </li>
          ))}
        </ol>
        {order.status === 'Received' ? (
          <PageState kind="success" title="Received order is read-only" description="This sample order is already received. Goods receipt records, not PO tracking, update stock." />
        ) : can('purchaseOrders:manage') ? (
          <div className="procurement-inline-form">
            <div className="transaction-lines-heading"><h3>Record supplier tracking update</h3></div>
            <div className="transaction-form-grid">
              <label className="workflow-field"><span>Status</span><select value={trackingStatus} onChange={(event) => { if (isTrackingStatus(event.target.value)) setTrackingStatus(event.target.value) }}>{trackingStatuses.map((status) => <option key={status}>{status}</option>)}</select></label>
              <label className="workflow-field"><span>Responsible officer</span><input value={trackingActor} onChange={(event) => setTrackingActor(event.target.value)} /></label>
              <label className="workflow-field"><span>Tracking note</span><textarea rows={2} value={trackingNote} onChange={(event) => setTrackingNote(event.target.value)} /></label>
            </div>
            <button className="inventory-button inventory-button--primary" type="button" onClick={saveTracking}>Save tracking update</button>
          </div>
        ) : null}
      </section>
      <div className="stocktake-quick-links"><Link to="/purchase-orders"><ArrowLeft size={14} /> Order register</Link></div>
    </div>
  )
}
