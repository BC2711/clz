import { useMemo, useState } from 'react'
import { ArrowUpRight, Search, ShoppingCart } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function PurchaseOrdersPage() {
  const { purchaseOrders } = useProcurement()
  const { items } = useInventory()
  const [outstandingOnly, setOutstandingOnly] = useState(true)
  const [search, setSearch] = useState('')
  const outstanding = purchaseOrders.filter((order) => order.status !== 'Received')
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return purchaseOrders.filter((order) => {
      const matchesSearch =
        !query ||
        order.reference.toLocaleLowerCase().includes(query) ||
        order.supplier.toLocaleLowerCase().includes(query) ||
        order.purchaseRequestReference.toLocaleLowerCase().includes(query)
      const matchesOutstanding = !outstandingOnly || order.status !== 'Received'
      return matchesSearch && matchesOutstanding
    })
  }, [purchaseOrders, search, outstandingOnly])

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PROCUREMENT</div>
          <h1>Purchase orders</h1>
          <p>Compare supplier quotations and follow outstanding supplier deliveries.</p>
        </div>
        <span className="workflow-demo-label">DEMO PURCHASE ORDERS</span>
      </div>
      <PageState
        kind="success"
        title="Order tracking is not goods receiving"
        description="Tracking notes update the demo order status only. An order is marked received and stock is updated only through a confirmed Goods Received Note."
      />
      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Outstanding orders</span>
          <strong>{outstanding.length}</strong>
          <small>Excludes fully received sample orders</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Quotation records</span>
          <strong>{purchaseOrders.reduce((sum, order) => sum + order.quotations.length, 0)}</strong>
          <small>Illustrative supplier quotations</small>
        </div>
      </div>
      <section className="transaction-panel procurement-toolbar">
        <label className="procurement-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search purchase orders</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO, supplier, or PR reference" />
        </label>
        <label className="low-stock-filter">
          <input type="checkbox" checked={outstandingOnly} onChange={(event) => setOutstandingOnly(event.target.checked)} />
          <span>Outstanding only</span>
        </label>
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">PURCHASE ORDER REGISTER</span>
            <h2>{outstandingOnly ? 'Outstanding orders' : 'All purchase orders'} ({filtered.length})</h2>
            <p>Supplier dispatch is tracked here; receipt confirmation remains in Goods Receiving.</p>
          </div>
        </div>
        {filtered.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table purchase-order-table">
              <thead>
                <tr>
                  <th scope="col">PURCHASE ORDER</th>
                  <th scope="col">SUPPLIER</th>
                  <th scope="col">REQUEST</th>
                  <th scope="col">STORE</th>
                  <th scope="col">EXPECTED DELIVERY</th>
                  <th scope="col">LINES</th>
                  <th scope="col">STATUS</th>
                  <th scope="col">ACTION</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((order) => (
                  <tr key={order.id}>
                    <td><strong>{order.reference}</strong><br /><small>{order.supplierReference}</small></td>
                    <td>{order.supplier}</td>
                    <td>{order.purchaseRequestReference}</td>
                    <td>{order.store}</td>
                    <td>{formatDate(order.expectedDeliveryDate)}</td>
                    <td>{order.lines.reduce((sum, line) => sum + line.quantity, 0)} units</td>
                    <td><ProcurementStatusBadge status={order.status} /></td>
                    <td>
                      <Link className="workflow-table-action" to={`/purchase-orders/${order.id}`}>
                        <ArrowUpRight size={14} /> Details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState kind="empty" title="No matching purchase orders" description="Change your search or turn off the outstanding-only filter." />
        )}
      </section>
      <div className="stocktake-quick-links">
        <Link to="/purchase-requests"><ShoppingCart size={14} /> Purchase requests</Link>
      </div>
      {filtered.some((order) => order.lines.some((line) => !items.some((item) => item.id === line.itemId))) && (
        <PageState kind="error" title="Some order lines reference unavailable demo items" description="Review the order detail and reconcile the illustrative catalogue records." />
      )}
    </div>
  )
}
