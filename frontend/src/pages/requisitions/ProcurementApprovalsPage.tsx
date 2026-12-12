import { useCallback, useMemo, useState } from 'react'
import { Check, Eye, Search, X } from 'lucide-react'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { RequisitionStatusBadge } from '../../components/requisitions/RequisitionStatusBadge'
import { RequisitionTimeline } from '../../components/requisitions/RequisitionTimeline'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useRequisitions } from '../../context/useRequisitions'
import { isAwaitingApproval } from '../../context/RequisitionContextValue'
import type { Requisition } from '../../data/mockRequisitions'

type ApprovalFilter = 'Pending approval' | 'Approved' | 'Rejected' | 'All'
type ApprovalDialog = 'approve' | 'reject' | null

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function ApprovalDetails({
  requisition,
  onApprove,
  onReject,
}: {
  requisition: Requisition
  onApprove: () => void
  onReject: () => void
}) {
  const { items: inventory } = useInventory()
  const waiting = isAwaitingApproval(requisition.status)

  return (
    <section className="approval-details panel">
      <div className="requisition-panel-heading">
        <div>
          <span className="requisition-panel-kicker">REVIEW REQUEST</span>
          <h2>{requisition.reference}</h2>
        </div>
        <RequisitionStatusBadge status={requisition.status} />
      </div>
      <dl className="requisition-meta-grid">
        <div><dt>Requesting department</dt><dd>{requisition.department}</dd></div>
        <div><dt>Requested by</dt><dd>{requisition.requestedBy}</dd></div>
        <div><dt>Submitted</dt><dd>{formatDate(requisition.createdAt)}</dd></div>
        <div><dt>Reason</dt><dd>{requisition.reason}</dd></div>
      </dl>
      {requisition.remarks && (
        <p className="requisition-remarks"><strong>Requester remarks:</strong> {requisition.remarks}</p>
      )}
      {requisition.rejectionReason && (
        <div className="requisition-rejection-note">
          <strong>Rejection reason</strong>
          <p>{requisition.rejectionReason}</p>
        </div>
      )}
      <div className="approval-lines">
        <h3>Requested quantities and available stock</h3>
        <div className="requisition-table-scroll">
          <table className="requisition-table">
            <thead>
              <tr>
                <th scope="col">ITEM</th>
                <th scope="col">STORE</th>
                <th scope="col">REQUESTED</th>
                <th scope="col">AVAILABLE</th>
                <th scope="col">MINIMUM LEVEL</th>
              </tr>
            </thead>
            <tbody>
              {requisition.lines.map((line) => {
                const item = inventory.find((record) => record.id === line.itemId)
                return (
                  <tr key={line.id}>
                    <td>
                      <strong>{line.partNumber}</strong>
                      <small>{line.description}</small>
                    </td>
                    <td>{item?.store ?? 'Store not available'}</td>
                    <td>{line.requestedQuantity} {line.unit}</td>
                    <td>
                      {item
                        ? `${item.currentQuantity.toLocaleString()} ${item.unit}`
                        : 'Item unavailable'}
                    </td>
                    <td>{item ? `${item.minimumLevel} ${item.unit}` : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      {waiting ? (
        <div className="approval-details__actions">
          <p>Approval does not deduct stock. Stores deducts only quantities physically issued.</p>
          <div>
            <button
              className="inventory-button inventory-button--secondary"
              type="button"
              onClick={onReject}
            >
              <X size={15} /> Reject request
            </button>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              onClick={onApprove}
            >
              <Check size={15} /> Approve request
            </button>
          </div>
        </div>
      ) : (
        <div className="approval-details__status-note">
          This request is no longer awaiting a procurement decision.
        </div>
      )}
      <div className="approval-timeline">
        <h3>Workflow timeline</h3>
        <RequisitionTimeline events={requisition.timeline} />
      </div>
    </section>
  )
}

export function ProcurementApprovalsPage() {
  const { requisitions, approveRequisition, rejectRequisition } = useRequisitions()
  const [filter, setFilter] = useState<ApprovalFilter>('Pending approval')
  const [search, setSearch] = useState('')
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<ApprovalDialog>(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const filteredRequests = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return requisitions.filter((request) => {
      const matchesFilter =
        filter === 'All' ||
        (filter === 'Pending approval' && isAwaitingApproval(request.status)) ||
        request.status === filter
      const matchesSearch =
        !query ||
        request.reference.toLocaleLowerCase().includes(query) ||
        request.department.toLocaleLowerCase().includes(query) ||
        request.requestedBy.toLocaleLowerCase().includes(query)
      return matchesFilter && matchesSearch
    })
  }, [filter, requisitions, search])

  const selectedRequest =
    requisitions.find((request) => request.id === selectedRequestId) ??
    filteredRequests[0]
  const pendingCount = requisitions.filter((request) =>
    isAwaitingApproval(request.status),
  ).length
  const approvedCount = requisitions.filter(
    (request) => request.status === 'Approved',
  ).length
  const rejectedCount = requisitions.filter(
    (request) => request.status === 'Rejected',
  ).length

  const closeDialog = useCallback(() => setDialog(null), [])
  const cancelReject = useCallback(() => {
    setDialog(null)
    setRejectionReason('')
  }, [])

  const confirmApprove = useCallback(() => {
    if (!selectedRequest) return
    const result = approveRequisition(selectedRequest.id)
    if (!result.ok) {
      setError(result.error)
      setNotice('')
      return
    }

    setNotice(`${selectedRequest.reference} approved. Inventory balances are unchanged.`)
    setError('')
    setDialog(null)
  }, [approveRequisition, selectedRequest])

  const confirmReject = useCallback(() => {
    if (!selectedRequest) return
    const result = rejectRequisition(selectedRequest.id, rejectionReason)
    if (!result.ok) {
      setError(result.error)
      setNotice('')
      return
    }

    setNotice(`${selectedRequest.reference} rejected with a recorded reason.`)
    setError('')
    setDialog(null)
    setRejectionReason('')
  }, [rejectRequisition, rejectionReason, selectedRequest])

  const requestReject = () => {
    setError('')
    setRejectionReason('')
    setDialog('reject')
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PROCUREMENT</div>
          <h1>Requisition approvals</h1>
          <p>Review department requests, stock availability, and approval decisions.</p>
        </div>
        <span className="workflow-demo-label">DEMO WORKFLOW</span>
      </div>
      <PageState
        kind="success"
        title="Approval is a non-stock transaction"
        description="Approving a request does not reserve or deduct inventory. Stock changes only after Stores confirms the physical issue."
      />
      {notice && <div className="workflow-notice" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <div className="workflow-metric-grid">
        <button
          className={`workflow-metric-card${filter === 'Pending approval' ? ' workflow-metric-card--active' : ''}`}
          type="button"
          onClick={() => setFilter('Pending approval')}
        >
          <span className="workflow-metric-card__label">Pending requisitions</span>
          <strong>{pendingCount}</strong>
          <small>Submitted and awaiting decision</small>
        </button>
        <button
          className={`workflow-metric-card${filter === 'Approved' ? ' workflow-metric-card--active' : ''}`}
          type="button"
          onClick={() => setFilter('Approved')}
        >
          <span className="workflow-metric-card__label">Approved</span>
          <strong>{approvedCount}</strong>
          <small>Awaiting Stores issuing</small>
        </button>
        <button
          className={`workflow-metric-card${filter === 'Rejected' ? ' workflow-metric-card--active' : ''}`}
          type="button"
          onClick={() => setFilter('Rejected')}
        >
          <span className="workflow-metric-card__label">Rejected</span>
          <strong>{rejectedCount}</strong>
          <small>Decision recorded with a reason</small>
        </button>
      </div>

      <section className="approval-register panel">
        <div className="approval-register__heading">
          <div>
            <h2>Procurement queue</h2>
            <p>{filteredRequests.length} requisition{filteredRequests.length === 1 ? '' : 's'} in this view</p>
          </div>
          <div className="approval-register__filters">
            <label className="workflow-search">
              <Search size={15} aria-hidden="true" />
              <span className="sr-only">Search approvals</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search reference or department"
              />
            </label>
            <select
              aria-label="Filter procurement queue"
              value={filter}
              onChange={(event) => setFilter(event.target.value as ApprovalFilter)}
            >
              {(['Pending approval', 'Approved', 'Rejected', 'All'] as const).map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="requisition-table-scroll">
          <table className="requisition-table requisition-register-table">
            <thead>
              <tr>
                <th scope="col">REFERENCE</th>
                <th scope="col">REQUESTING DEPARTMENT</th>
                <th scope="col">REQUESTED BY</th>
                <th scope="col">LINES</th>
                <th scope="col">DATE</th>
                <th scope="col">STATUS</th>
                <th scope="col">ACTION</th>
              </tr>
            </thead>
            <tbody>
              {filteredRequests.length > 0 ? filteredRequests.map((request) => (
                <tr
                  className={selectedRequest?.id === request.id ? 'requisition-table__selected' : ''}
                  key={request.id}
                >
                  <td className="requisition-reference">{request.reference}</td>
                  <td>{request.department}</td>
                  <td>{request.requestedBy}</td>
                  <td>{request.lines.length}</td>
                  <td>{formatDate(request.createdAt)}</td>
                  <td><RequisitionStatusBadge status={request.status} /></td>
                  <td>
                    <button
                      className="workflow-table-action"
                      type="button"
                      onClick={() => setSelectedRequestId(request.id)}
                    >
                      <Eye size={14} /> Review
                    </button>
                  </td>
                </tr>
              )) : (
                <tr><td className="requisition-table__empty" colSpan={7}>No requisitions match this queue filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedRequest ? (
        <ApprovalDetails
          requisition={selectedRequest}
          onApprove={() => setDialog('approve')}
          onReject={requestReject}
        />
      ) : (
        <section className="panel workflow-empty-panel">
          <PageState
            kind="empty"
            title="No requisition selected"
            description="Choose a request from the procurement queue to view its details."
          />
        </section>
      )}

      {dialog === 'approve' && selectedRequest && (
        <ConfirmationDialog
          title="Approve requisition?"
          description={`Approve ${selectedRequest.reference} for Stores issuing? This action will not change stock balances.`}
          confirmLabel="Approve request"
          onConfirm={confirmApprove}
          onCancel={closeDialog}
        />
      )}
      {dialog === 'reject' && selectedRequest && (
        <ConfirmationDialog
          title="Reject requisition?"
          description={`A reason is required and will be added to ${selectedRequest.reference}'s workflow history.`}
          confirmLabel="Reject request"
          onConfirm={confirmReject}
          onCancel={cancelReject}
          confirmDisabled={!rejectionReason.trim()}
        >
          <label className="workflow-dialog-field">
            <span>Rejection reason <b>*</b></span>
            <textarea
              data-dialog-initial-focus
              rows={3}
              value={rejectionReason}
              onChange={(event) => setRejectionReason(event.target.value)}
              placeholder="Explain why this request is being rejected."
            />
          </label>
        </ConfirmationDialog>
      )}
    </div>
  )
}
