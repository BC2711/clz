import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Send } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import { getPurchaseOrderHistory } from '../../services/api/procurement'

export function PurchaseOrderDetailPage() {
  const { purchaseOrderId } = useParams()
  const { purchaseOrders, placePurchaseOrder } = useProcurement()
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canManage = hasPermission('purchase_orders:manage')
  const canRead = hasAnyPermission(['purchase_orders:read', 'purchase_orders:manage'])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const order = purchaseOrders.find((record) => record.id === purchaseOrderId)
  const historyQuery = useQuery({
    queryKey: ['procurement', 'purchase-orders', purchaseOrderId, 'history'],
    queryFn: ({ signal }) => getPurchaseOrderHistory(purchaseOrderId!, signal),
    enabled: Boolean(purchaseOrderId && order && canRead),
  })

  if (!canRead) return <PageState kind="error" title="Purchase-order permission required" />
  if (!order) {
    return <div className="page workflow-page procurement-page"><PageState kind="error" title="Purchase order not found" description="Return to the order register and select an available record." /><Link className="inventory-button inventory-button--secondary" to="/purchase-orders">Order register</Link></div>
  }
  const orderedValue = order.items.reduce((sum, line) => sum + Number(line.quantity_ordered) * Number(line.unit_price ?? 0), 0)
  const place = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await placePurchaseOrder(order.id)
      setNotice('Purchase order placed. Inventory remains unchanged until Stores posts a GRN.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The purchase order could not be placed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div><div className="eyebrow">PURCHASE ORDER DETAILS</div><h1>{order.reference}</h1><p>{order.supplier_name}</p></div>
        <ProcurementStatusBadge status={order.status} />
      </div>
      <PageState kind="success" title="Goods receipt controls stock" description="Order placement creates a purchasing commitment only. Stores must confirm and post physical receipt before stock balances are updated." />
      {notice && <div className="workflow-success" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <div className="procurement-summary-stats">
        <div><span>Supplier</span><strong>{order.supplier_name}</strong></div>
        <div><span>Purchase request</span><strong>{order.purchase_request_id ?? 'Not linked'}</strong></div>
        <div><span>Order value</span><strong>{order.items.some((line) => line.unit_price === null) ? 'Unavailable' : `${order.items[0]?.currency_code ?? ''} ${orderedValue.toLocaleString()}`}</strong></div>
        <div><span>Order date</span><strong>{order.ordered_at ? new Date(order.ordered_at).toLocaleString() : 'Not placed'}</strong></div>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">ORDER LINES</span><h2>Items ({order.items.length})</h2></div></div>
        {order.items.length ? <div className="transaction-table-scroll"><table className="transaction-table purchase-request-lines-table"><thead><tr><th>LINE</th><th>DESCRIPTION</th><th>ORDERED</th><th>RECEIVED</th><th>OUTSTANDING</th><th>UNIT PRICE</th></tr></thead><tbody>{order.items.map((line) => <tr key={line.id}><td>{line.line_number}</td><td>{line.description}</td><td>{line.quantity_ordered}</td><td>{line.quantity_received}</td><td>{line.quantity_outstanding}</td><td>{line.unit_price === null ? '—' : `${line.currency_code} ${line.unit_price}`}</td></tr>)}</tbody></table></div> : <PageState kind="empty" title="No order lines" />}
      </section>
      <section className="transaction-panel procurement-timeline-panel">
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">ORDER HISTORY</span><h2>Audit events</h2></div></div>
        {historyQuery.isPending ? <PageState kind="loading" title="Loading order history" /> :
          historyQuery.error ? <PageState kind="error" title="Order history could not be loaded" description={historyQuery.error.message} /> :
            (historyQuery.data ?? []).map((event) => <p key={event.id}><strong>{event.action}</strong> · {event.actor_id ?? 'System'} · {new Date(event.created_at).toLocaleString()}</p>)}
      </section>
      {order.status === 'Draft' && canManage && (
        <div className="procurement-action-bar"><span>Placement requires a linked Finance-approved request and complete order lines.</span><button className="inventory-button inventory-button--primary" disabled={busy || !order.items.length} onClick={() => void place()}><Send size={14} /> {busy ? 'Placing…' : 'Place purchase order'}</button></div>
      )}
      <div className="stocktake-quick-links"><Link to="/purchase-orders"><ArrowLeft size={14} /> Order register</Link>{order.purchase_request_id && <Link to={`/purchase-requests/${order.purchase_request_id}`}>View expenditure request</Link>}</div>
    </div>
  )
}
