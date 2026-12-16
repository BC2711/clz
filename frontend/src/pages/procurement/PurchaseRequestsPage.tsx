import { useState } from 'react'
import { ClipboardList, Eye, Plus, Search } from 'lucide-react'
import { useQueries } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'
import { getDepartment } from '../../services/api/departments'

const requestStatuses = [
  'Draft',
  'Pending Finance Approval',
  'Finance Approved',
  'Finance Rejected',
]

export function PurchaseRequestsPage() {
  const { purchaseRequests, requestsLoading, requestsError } = useProcurement()
  const { items } = useInventory()
  const { user } = useAuth()
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canManage = hasPermission('purchase_requests:manage')
  const canReviewFinance = hasPermission('expenditure_requests:review')
  const canExportFinance = hasPermission('finance_reports:read')
  const canRead = hasAnyPermission([
    'purchase_requests:manage',
    'expenditure_requests:read',
    'expenditure_requests:review',
  ])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const departmentQueries = useQueries({
    queries: [...new Set(purchaseRequests.map((record) => record.department_id).filter((id): id is string => Boolean(id)))].map((id) => ({
      queryKey: ['departments', id],
      queryFn: ({ signal }: { signal: AbortSignal }) => getDepartment(id, signal),
    })),
  })
  const departmentName = (id: string | null) =>
    departmentQueries.find((query) => query.data?.id === id)?.data?.name ?? ''
  const filtered = purchaseRequests.filter((request) => {
    const query = search.trim().toLocaleLowerCase()
      const department = departmentName(request.department_id)
      const requester = request.requested_by_id === user?.id ? user.display_name : request.requested_by_id
      const matchesSearch =
        !query ||
        request.reference.toLocaleLowerCase().includes(query) ||
        department.toLocaleLowerCase().includes(query) ||
        requester.toLocaleLowerCase().includes(query)
    return matchesSearch && (!status || request.status === status)
  })
  const pendingFinance = purchaseRequests.filter(
    (request) => request.status === 'Pending Finance Approval',
  ).length
  const totalEstimated = (requestId: string) => {
    const request = purchaseRequests.find((record) => record.id === requestId)
    if (!request) return 0
    return request.items.reduce(
      (sum, line) => sum + Number(line.quantity_requested) * Number(line.estimated_unit_price ?? 0),
      0,
    )
  }
  const exportExpenditureReport = () => {
    const rows = [
      ['Reference', 'Department ID', 'Requester ID', 'Status', 'Requested at', 'Item', 'Quantity', 'Estimated unit price', 'Currency'],
      ...filtered.flatMap((request) =>
        request.items.map((line) => [
          request.reference,
          request.department_id ?? '',
          request.requested_by_id,
          request.status,
          request.requested_at,
          line.description,
          line.quantity_requested,
          line.estimated_unit_price ?? '',
          line.currency_code ?? '',
        ]),
      ),
    ]
    const csv = rows.map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    link.download = 'clz-purchasing-expenditure-report.csv'
    link.click()
    URL.revokeObjectURL(link.href)
  }

  if (!canRead) {
    return <PageState kind="error" title="Purchasing access required" description="Your account cannot view purchasing expenditure requests." />
  }
  if (requestsLoading) return <PageState kind="loading" title="Loading purchase requests" />
  if (requestsError) {
    return <PageState kind="error" title="Purchase requests could not be loaded" description={requestsError.message} />
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PROCUREMENT · FINANCE EXPENDITURE</div>
          <h1>Purchase requests</h1>
          <p>Track purchasing expenditure requests and Finance approval decisions.</p>
        </div>
        {canManage && (
          <Link className="inventory-button inventory-button--primary" to="/purchase-requests/new">
            <Plus size={15} /> New request
          </Link>
        )}
      </div>
      <PageState
        kind="success"
        title="Finance expenditure approvals are independent"
        description="These purchasing expenditure decisions use expenditure permissions and do not approve or issue departmental stock requisitions."
      />
      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting Finance approval</span>
          <strong>{pendingFinance}</strong>
          <small>{canReviewFinance ? 'Open requests for an authorised decision' : 'Visible to authorised Finance reviewers'}</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Finance-approved amount</span>
          <strong>{purchaseRequests.filter((request) => request.status === 'Finance Approved').reduce((sum, request) => sum + totalEstimated(request.id), 0).toLocaleString()}</strong>
          <small>Indicative estimate across approved expenditure requests</small>
        </div>
      </div>
      <section className="transaction-panel procurement-toolbar">
        <label className="procurement-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search purchase requests</span>
          <input type="search" placeholder="Search reference, department, or requester" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label className="workflow-field">
          <span>Status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {requestStatuses.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">PURCHASE REQUEST REGISTER</span><h2>Requests ({filtered.length})</h2><p>Estimates are supplied by requesters; quotation records remain linked to the request.</p></div>
          {canExportFinance && <button className="inventory-button inventory-button--secondary" type="button" onClick={exportExpenditureReport}>Export expenditure CSV</button>}
        </div>
        {filtered.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table purchase-request-table">
              <thead><tr><th>REFERENCE</th><th>DEPARTMENT / REQUESTER</th><th>ITEMS</th><th>ESTIMATED TOTAL</th><th>STATUS</th><th>CREATED</th><th>ACTION</th></tr></thead>
              <tbody>
                {filtered.map((request) => {
                  const requester = request.requested_by_id === user?.id ? user.display_name : request.requested_by_id
                  const lineText = request.items.map((line) => items.find((item) => item.id === line.item_id)?.partNumber ?? line.description).join(', ')
                  return (
                    <tr key={request.id}>
                      <td><strong>{request.reference}</strong></td>
                      <td>{departmentName(request.department_id) || 'Department not specified'}<br /><small>{requester}</small></td>
                      <td>{request.items.length}<br /><small>{lineText}</small></td>
                      <td>{request.items.some((line) => line.estimated_unit_price === null) ? 'Estimate incomplete' : `ZMW ${totalEstimated(request.id).toLocaleString()}`}</td>
                      <td><ProcurementStatusBadge status={request.status} /></td>
                      <td>{new Date(request.requested_at).toLocaleDateString()}</td>
                      <td className="procurement-row-actions">
                        <Link className="workflow-table-action" to={`/purchase-requests/${request.id}`}><Eye size={14} /> Details</Link>
                        {canReviewFinance && request.status === 'Pending Finance Approval' && (
                          <Link className="workflow-table-action" to={`/purchase-requests/${request.id}/finance-review`}><ClipboardList size={14} /> Decide</Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : <PageState kind="empty" title="No matching purchase requests" description="Change the search or status filter to see other records." />}
      </section>
    </div>
  )
}
