import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Search, ShoppingCart } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import { getAllPurchasingCommitments } from '../../services/api/procurement'

export function PurchaseOrdersPage() {
  const { purchaseOrders, purchaseOrdersLoading, purchaseOrdersError } = useProcurement()
  const { hasAnyPermission, hasPermission } = usePermissions()
  const canRead = hasAnyPermission(['purchase_orders:read', 'purchase_orders:manage', 'purchase_orders:read_outstanding'])
  const canManage = hasPermission('purchase_orders:manage')
  const commitmentsQuery = useQuery({
    queryKey: ['procurement', 'commitments'],
    queryFn: ({ signal }) => getAllPurchasingCommitments(signal),
    enabled: hasAnyPermission(['purchase_orders:read', 'purchase_orders:manage']),
  })
  const [outstandingOnly, setOutstandingOnly] = useState(true)
  const [search, setSearch] = useState('')
  const outstanding = purchaseOrders.filter((order) => order.status !== 'Completed')
  const commitmentTotals = (commitmentsQuery.data ?? []).reduce(
    (totals, record) => {
      if (record.outstanding_amount === null || record.currency_code === null) return totals
      totals.set(
        record.currency_code,
        (totals.get(record.currency_code) ?? 0) + Number(record.outstanding_amount),
      )
      return totals
    },
    new Map<string, number>(),
  )
  const commitmentSummary = [...commitmentTotals]
    .map(([currency, amount]) => `${currency} ${amount.toLocaleString()}`)
    .join(' · ') || 'Unavailable'
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return purchaseOrders.filter((order) => {
      const matchesSearch = !query ||
        order.reference.toLocaleLowerCase().includes(query) ||
        order.supplier_name.toLocaleLowerCase().includes(query) ||
        (order.purchase_request_id ?? '').toLocaleLowerCase().includes(query)
      return matchesSearch && (!outstandingOnly || order.status !== 'Completed')
    })
  }, [purchaseOrders, search, outstandingOnly])

  if (!canRead) return <PageState kind="error" title="Purchase-order access required" />
  if (purchaseOrdersLoading) return <PageState kind="loading" title="Loading purchase orders" />
  if (purchaseOrdersError) return <PageState kind="error" title="Purchase orders could not be loaded" description={purchaseOrdersError.message} />

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div><div className="eyebrow">PROCUREMENT · FINANCIAL COMMITMENTS</div><h1>Purchase orders</h1><p>Track order placement and physical receipt progress from confirmed goods-received records.</p></div>
        {canManage && <Link className="inventory-button inventory-button--primary" to="/purchase-orders/new">Create purchase order</Link>}
      </div>
      <PageState kind="success" title="Receipt status comes from posted GRNs" description="Procurement actions do not update inventory. Received quantities and outstanding commitments are derived from goods-received notes posted by Stores." />
      {commitmentsQuery.error && <div className="workflow-error" role="alert">Financial commitments unavailable: {commitmentsQuery.error.message}</div>}
      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card"><span className="workflow-metric-card__label">Outstanding orders</span><strong>{outstanding.length}</strong><small>Based on backend order and receipt status</small></div>
        <div className="workflow-metric-card"><span className="workflow-metric-card__label">Outstanding financial commitments</span><strong>{commitmentSummary}</strong><small>{(commitmentsQuery.data ?? []).length} outstanding orders</small></div>
      </div>
      <section className="transaction-panel procurement-toolbar">
        <label className="procurement-search"><Search size={15} aria-hidden="true" /><span className="sr-only">Search purchase orders</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO or supplier" /></label>
        <label className="low-stock-filter"><input type="checkbox" checked={outstandingOnly} onChange={(event) => setOutstandingOnly(event.target.checked)} /><span>Outstanding only</span></label>
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">PURCHASE ORDER REGISTER</span><h2>{outstandingOnly ? 'Outstanding' : 'All'} orders ({filtered.length})</h2></div></div>
        {filtered.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table purchase-order-table">
              <thead><tr><th>PURCHASE ORDER</th><th>SUPPLIER</th><th>REQUEST</th><th>ORDERED</th><th>LINES / ORDERED</th><th>RECEIVED</th><th>OUTSTANDING</th><th>STATUS</th><th>ACTION</th></tr></thead>
              <tbody>{filtered.map((order) => (
                <tr key={order.id}>
                  <td><strong>{order.reference}</strong></td>
                  <td>{order.supplier_name}</td>
                  <td>{order.purchase_request_id ?? '—'}</td>
                  <td>{order.ordered_at ? new Date(order.ordered_at).toLocaleDateString() : 'Draft'}</td>
                  <td>{order.items.length} / {order.items.reduce((sum, line) => sum + Number(line.quantity_ordered), 0)}</td>
                  <td>{order.items.reduce((sum, line) => sum + Number(line.quantity_received), 0)}</td>
                  <td>{order.items.reduce((sum, line) => sum + Number(line.quantity_outstanding), 0)}</td>
                  <td><ProcurementStatusBadge status={order.status} /></td>
                  <td><Link className="workflow-table-action" to={`/purchase-orders/${order.id}`}><ArrowUpRight size={14} /> Details</Link></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <PageState kind="empty" title="No matching purchase orders" description="Change search or include completed orders." />}
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">FINANCE · COMMITMENTS</span><h2>Outstanding financial commitments</h2><p>Order value less posted receipts. A missing/mixed currency or missing unit price is reported by the API as unavailable.</p></div></div>
        {commitmentsQuery.isPending ? <PageState kind="loading" title="Loading commitments" /> :
          commitmentsQuery.data?.length ? <div className="transaction-table-scroll"><table className="transaction-table"><thead><tr><th>ORDER</th><th>SUPPLIER</th><th>STATUS</th><th>ORDERED AMOUNT</th><th>OUTSTANDING AMOUNT</th><th>CURRENCY</th></tr></thead><tbody>{commitmentsQuery.data.map((record) => <tr key={record.purchase_order_id}><td>{record.purchase_order_reference}</td><td>{record.supplier_name}</td><td>{record.status}</td><td>{record.ordered_amount ?? 'Unavailable'}</td><td>{record.outstanding_amount ?? 'Unavailable'}</td><td>{record.currency_code ?? '—'}</td></tr>)}</tbody></table></div> :
            <PageState kind="empty" title="No outstanding commitments" />}
      </section>
      <div className="stocktake-quick-links"><Link to="/purchase-requests"><ShoppingCart size={14} /> Purchase requests</Link></div>
    </div>
  )
}
