import { useMemo, useState } from 'react'
import { ClipboardList, Eye, Plus, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ProcurementStatusBadge } from '../../components/procurement/ProcurementStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'
import type { PurchaseRequestStatus } from '../../data/mockProcurement'

const requestStatuses: PurchaseRequestStatus[] = [
  'Draft',
  'Pending Finance Review',
  'Pending Procurement Approval',
  'Approved',
  'Rejected',
]

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function PurchaseRequestsPage() {
  const { purchaseRequests } = useProcurement()
  const { items } = useInventory()
  const { role, can } = useDemoRole()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return purchaseRequests.filter((request) => {
      const matchesSearch =
        !query ||
        request.reference.toLocaleLowerCase().includes(query) ||
        request.department.toLocaleLowerCase().includes(query) ||
        request.requestedBy.toLocaleLowerCase().includes(query)
      return matchesSearch && (!status || request.status === status)
    })
  }, [purchaseRequests, search, status])
  const pendingFinance = purchaseRequests.filter(
    (request) => request.status === 'Pending Finance Review',
  ).length
  const pendingProcurement = purchaseRequests.filter(
    (request) => request.status === 'Pending Procurement Approval',
  ).length
  const totalEstimated = (requestId: string) => {
    const request = purchaseRequests.find((record) => record.id === requestId)
    if (!request) return 0
    return request.lines.reduce(
      (sum, line) => sum + line.quantity * line.estimatedUnitCostZmw,
      0,
    )
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PROCUREMENT</div>
          <h1>Purchase requests</h1>
          <p>Review request status, estimates, Finance review, and Procurement decisions.</p>
        </div>
        {can('purchaseRequests:manage') && (
          <Link className="inventory-button inventory-button--primary" to="/purchase-requests/new">
            <Plus size={15} /> New request
          </Link>
        )}
      </div>
      <PageState
        kind="success"
        title={`${role} demo role`}
        description="Request data and workflow changes are illustrative, held in memory in this tab, and not sent to a procurement API."
      />
      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting Finance review</span>
          <strong>{pendingFinance}</strong>
          <small>Finance role can record a review</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting Procurement decision</span>
          <strong>{pendingProcurement}</strong>
          <small>Procurement role can approve or reject</small>
        </div>
      </div>
      <section className="transaction-panel procurement-toolbar">
        <label className="procurement-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search purchase requests</span>
          <input
            type="search"
            placeholder="Search reference, department, or requester"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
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
          <div>
            <span className="transaction-kicker">PURCHASE REQUEST REGISTER</span>
            <h2>Requests ({filtered.length})</h2>
            <p>Estimated totals are based on requesters’ entered estimates, not supplier quotations.</p>
          </div>
        </div>
        {filtered.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table purchase-request-table">
              <thead>
                <tr>
                  <th scope="col">REFERENCE</th>
                  <th scope="col">DEPARTMENT / REQUESTER</th>
                  <th scope="col">ITEMS</th>
                  <th scope="col">ESTIMATED TOTAL</th>
                  <th scope="col">FINANCE REVIEW</th>
                  <th scope="col">APPROVAL STATUS</th>
                  <th scope="col">CREATED</th>
                  <th scope="col">ACTION</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((request) => {
                  const amount = totalEstimated(request.id)
                  const lineText = request.lines
                    .map((line) => items.find((item) => item.id === line.itemId)?.partNumber ?? 'Unknown')
                    .join(', ')
                  return (
                    <tr key={request.id}>
                      <td><strong>{request.reference}</strong></td>
                      <td>{request.department}<br /><small>{request.requestedBy}</small></td>
                      <td>{request.lines.length}<br /><small>{lineText}</small></td>
                      <td>ZMW {amount.toLocaleString()}</td>
                      <td>{request.financeReviewer ? `Reviewed · ${request.financeReviewer}` : 'Not reviewed'}</td>
                      <td><ProcurementStatusBadge status={request.status} /></td>
                      <td>{formatDate(request.createdAt)}</td>
                      <td className="procurement-row-actions">
                        <Link className="workflow-table-action" to={`/purchase-requests/${request.id}`}>
                          <Eye size={14} /> Details
                        </Link>
                        {can('purchaseRequests:financeReview') && request.status === 'Pending Finance Review' && (
                          <Link className="workflow-table-action" to={`/purchase-requests/${request.id}/finance-review`}>
                            <ClipboardList size={14} /> Review
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState kind="empty" title="No matching purchase requests" description="Change the search or status filter to see other request records." />
        )}
      </section>
    </div>
  )
}
