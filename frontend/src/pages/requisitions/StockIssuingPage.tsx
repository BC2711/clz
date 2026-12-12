import { useCallback, useMemo, useState } from 'react'
import { Check, PackageCheck, Search } from 'lucide-react'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { RequisitionStatusBadge } from '../../components/requisitions/RequisitionStatusBadge'
import { RequisitionTimeline } from '../../components/requisitions/RequisitionTimeline'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useRequisitions } from '../../context/useRequisitions'
import type { Requisition } from '../../data/mockRequisitions'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function IssuingDetails({
  requisition,
  actualQuantities,
  onQuantityChange,
  remarks,
  onRemarksChange,
}: {
  requisition: Requisition
  actualQuantities: Record<string, string>
  onQuantityChange: (lineId: string, value: string) => void
  remarks: string
  onRemarksChange: (value: string) => void
}) {
  const { items: inventory } = useInventory()

  return (
    <section className="issuing-details panel">
      <div className="requisition-panel-heading">
        <div>
          <span className="requisition-panel-kicker">PHYSICAL ISSUE</span>
          <h2>{requisition.reference}</h2>
          <p>{requisition.department} · Requested by {requisition.requestedBy}</p>
        </div>
        <RequisitionStatusBadge status={requisition.status} />
      </div>
      <p className="issuing-reason"><strong>Reason:</strong> {requisition.reason}</p>
      <div className="requisition-table-scroll">
        <table className="requisition-table issuing-lines-table">
          <thead>
            <tr>
              <th scope="col">ITEM / STORE</th>
              <th scope="col">REQUESTED</th>
              <th scope="col">ALREADY ISSUED</th>
              <th scope="col">AVAILABLE</th>
              <th scope="col">ISSUE NOW</th>
            </tr>
          </thead>
          <tbody>
            {requisition.lines.map((line) => {
              const item = inventory.find((record) => record.id === line.itemId)
              const remaining = line.requestedQuantity - line.issuedQuantity
              const available = item?.currentQuantity ?? 0
              const maximum = Math.min(remaining, available)
              return (
                <tr key={line.id}>
                  <td>
                    <strong>{line.partNumber}</strong>
                    <small>{line.description} · {item?.store ?? 'Store unavailable'}</small>
                  </td>
                  <td>{line.requestedQuantity} {line.unit}</td>
                  <td>{line.issuedQuantity} {line.unit}</td>
                  <td>
                    <strong className={available < remaining ? 'issuing-availability--warning' : ''}>
                      {available.toLocaleString()} {item?.unit ?? line.unit}
                    </strong>
                    <small>{maximum} can be issued against this request now</small>
                  </td>
                  <td>
                    <label className="issuing-quantity-field">
                      <span className="sr-only">Actual quantity issued for {line.partNumber}</span>
                      <input
                        type="number"
                        min="0"
                        max={maximum}
                        step="1"
                        inputMode="numeric"
                        value={actualQuantities[line.id] ?? ''}
                        onChange={(event) => onQuantityChange(line.id, event.target.value)}
                        aria-label={`Actual quantity issued for ${line.partNumber}`}
                      />
                      <span>{line.unit}</span>
                    </label>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <label className="workflow-field issuing-remarks-field">
        <span>Stores remarks <small>Optional</small></span>
        <textarea
          rows={2}
          value={remarks}
          onChange={(event) => onRemarksChange(event.target.value)}
          placeholder="Record any issue notes or partial-issue details."
        />
      </label>
      <div className="issuing-stock-rule">
        <PackageCheck size={17} aria-hidden="true" />
        <p>Stock will be deducted only after you confirm physical issuing, using the actual quantities entered above.</p>
      </div>
      <div className="issuing-history">
        <h3>Workflow timeline</h3>
        <RequisitionTimeline events={requisition.timeline} />
      </div>
    </section>
  )
}

export function StockIssuingPage() {
  const {
    requisitions,
    confirmIssue,
    completeRequisition,
  } = useRequisitions()
  const { items: inventory } = useInventory()
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [actualQuantities, setActualQuantities] =
    useState<Record<string, string>>({})
  const [remarks, setRemarks] = useState('')
  const [search, setSearch] = useState('')
  const [issueDialogOpen, setIssueDialogOpen] = useState(false)
  const [completeId, setCompleteId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const issuableRequests = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return requisitions.filter((request) => {
      const canIssue =
        request.status === 'Approved' || request.status === 'Partially Issued'
      const matchesSearch =
        !query ||
        request.reference.toLocaleLowerCase().includes(query) ||
        request.department.toLocaleLowerCase().includes(query)
      return canIssue && matchesSearch
    })
  }, [requisitions, search])

  const selectedRequest =
    issuableRequests.find((request) => request.id === selectedRequestId) ??
    issuableRequests[0]
  const issuedRequests = requisitions.filter(
    (request) => request.status === 'Issued',
  )
  const approvedCount = requisitions.filter(
    (request) => request.status === 'Approved',
  ).length
  const partialCount = requisitions.filter(
    (request) => request.status === 'Partially Issued',
  ).length

  const chooseRequest = (id: string) => {
    setSelectedRequestId(id)
    setActualQuantities({})
    setRemarks('')
    setError('')
  }

  const closeIssueDialog = useCallback(() => setIssueDialogOpen(false), [])
  const cancelCompleteDialog = useCallback(() => setCompleteId(null), [])

  const prepareIssue = () => {
    if (!selectedRequest) return

    let total = 0
    for (const line of selectedRequest.lines) {
      const rawQuantity = actualQuantities[line.id] ?? ''
      const quantity = rawQuantity === '' ? 0 : Number(rawQuantity)
      if (!Number.isSafeInteger(quantity) || quantity < 0) {
        setError(`Enter a whole-number issue quantity for ${line.partNumber}.`)
        return
      }

      const item = inventory.find((record) => record.id === line.itemId)
      const remaining = line.requestedQuantity - line.issuedQuantity
      if (quantity > remaining) {
        setError(`Quantity for ${line.partNumber} cannot exceed the remaining ${remaining} requested.`)
        return
      }
      if (quantity > (item?.currentQuantity ?? 0)) {
        setError(`Quantity for ${line.partNumber} cannot exceed available stock.`)
        return
      }
      total += quantity
    }

    if (total <= 0) {
      setError('Enter at least one positive actual quantity to issue.')
      return
    }

    setError('')
    setIssueDialogOpen(true)
  }

  const confirmPhysicalIssue = () => {
    if (!selectedRequest) return
    const result = confirmIssue(
      selectedRequest.id,
      selectedRequest.lines.map((line) => ({
        lineId: line.id,
        quantity: Number(actualQuantities[line.id] || 0),
      })),
      remarks,
    )
    if (!result.ok) {
      setError(result.error)
      setNotice('')
      setIssueDialogOpen(false)
      return
    }

    setNotice(`${selectedRequest.reference} issue confirmed. Inventory was reduced by the actual quantities entered.`)
    setError('')
    setIssueDialogOpen(false)
    setActualQuantities({})
    setRemarks('')
  }

  const confirmComplete = useCallback(() => {
    if (!completeId) return
    const request = requisitions.find((record) => record.id === completeId)
    const result = completeRequisition(completeId)
    if (!result.ok) {
      setError(result.error)
      setNotice('')
      return
    }
    setNotice(`${request?.reference ?? 'Requisition'} marked completed.`)
    setCompleteId(null)
    setError('')
  }, [completeId, completeRequisition, requisitions])

  const pendingCompletion = requisitions.find(
    (request) => request.id === completeId,
  )

  return (
    <div className="page workflow-page stock-issuing-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STORES</div>
          <h1>Stock issuing</h1>
          <p>Fulfil approved requisitions and record the quantities physically issued.</p>
        </div>
        <span className="workflow-demo-label">DEMO WORKFLOW</span>
      </div>
      <PageState
        kind="success"
        title="Physical issue controls stock"
        description="Procurement approval does not change inventory. The balance changes only when Stores confirms an issue below."
      />
      {notice && <div className="workflow-notice" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Approved for issue</span>
          <strong>{approvedCount}</strong>
          <small>Ready for physical fulfilment</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Partially issued</span>
          <strong>{partialCount}</strong>
          <small>Remaining quantities can be issued</small>
        </div>
      </div>

      <section className="issuing-queue panel">
        <div className="approval-register__heading">
          <div>
            <h2>Approved requisitions</h2>
            <p>{issuableRequests.length} request{issuableRequests.length === 1 ? '' : 's'} ready for stores</p>
          </div>
          <label className="workflow-search">
            <Search size={15} aria-hidden="true" />
            <span className="sr-only">Search approved requisitions</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search reference or department"
            />
          </label>
        </div>
        <div className="requisition-table-scroll">
          <table className="requisition-table requisition-register-table">
            <thead>
              <tr>
                <th scope="col">REFERENCE</th>
                <th scope="col">DEPARTMENT</th>
                <th scope="col">LINES</th>
                <th scope="col">APPROVED</th>
                <th scope="col">STATUS</th>
                <th scope="col">ACTION</th>
              </tr>
            </thead>
            <tbody>
              {issuableRequests.length > 0 ? issuableRequests.map((request) => (
                <tr
                  className={selectedRequest?.id === request.id ? 'requisition-table__selected' : ''}
                  key={request.id}
                >
                  <td className="requisition-reference">{request.reference}</td>
                  <td>{request.department}</td>
                  <td>{request.lines.length}</td>
                  <td>{formatDate(request.timeline.find((event) => event.status === 'Approved')?.date ?? request.createdAt)}</td>
                  <td><RequisitionStatusBadge status={request.status} /></td>
                  <td>
                    <button
                      className="workflow-table-action"
                      type="button"
                      onClick={() => chooseRequest(request.id)}
                    >
                      <PackageCheck size={14} /> Issue
                    </button>
                  </td>
                </tr>
              )) : (
                <tr><td className="requisition-table__empty" colSpan={6}>No approved requests are waiting for issue.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedRequest ? (
        <IssuingDetails
          requisition={selectedRequest}
          actualQuantities={actualQuantities}
          onQuantityChange={(lineId, value) => {
            setActualQuantities((current) => ({ ...current, [lineId]: value }))
            setError('')
          }}
          remarks={remarks}
          onRemarksChange={setRemarks}
        />
      ) : (
        <section className="panel workflow-empty-panel">
          <PageState
            kind="empty"
            title="No approved requests to issue"
            description="Procurement-approved requests will appear here. Approval alone never reduces stock."
          />
        </section>
      )}
      {selectedRequest && (
        <div className="issuing-confirm-row">
          <div>
            <strong>Confirm only after physical picking</strong>
            <span>Double-check actual quantities against the shelf before confirming.</span>
          </div>
          <button
            className="inventory-button inventory-button--primary"
            type="button"
            onClick={prepareIssue}
          >
            <PackageCheck size={16} /> Review physical issue
          </button>
        </div>
      )}

      <section className="completed-issuing panel">
        <div className="requisition-panel-heading">
          <div>
            <span className="requisition-panel-kicker">ISSUE REGISTER</span>
            <h2>Fully issued requisitions</h2>
            <p>Mark an issued request complete after the stores hand-off is recorded.</p>
          </div>
        </div>
        <div className="requisition-table-scroll">
          <table className="requisition-table requisition-register-table">
            <thead>
              <tr>
                <th scope="col">REFERENCE</th>
                <th scope="col">DEPARTMENT</th>
                <th scope="col">ISSUED</th>
                <th scope="col">STATUS</th>
                <th scope="col">ACTION</th>
              </tr>
            </thead>
            <tbody>
              {issuedRequests.length > 0 ? issuedRequests.map((request) => (
                <tr key={request.id}>
                  <td className="requisition-reference">{request.reference}</td>
                  <td>{request.department}</td>
                  <td>{formatDate(request.timeline.find((event) => event.status === 'Issued')?.date ?? request.createdAt)}</td>
                  <td><RequisitionStatusBadge status={request.status} /></td>
                  <td>
                    <button
                      className="workflow-table-action"
                      type="button"
                      onClick={() => setCompleteId(request.id)}
                    >
                      <Check size={14} /> Complete
                    </button>
                  </td>
                </tr>
              )) : (
                <tr><td className="requisition-table__empty" colSpan={5}>No fully issued requests are awaiting completion.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedRequest && issueDialogOpen && (
        <ConfirmationDialog
          title="Confirm physical issuing?"
          description="Confirm only the quantities physically picked. The inventory will be deducted now using these actual quantities."
          confirmLabel="Confirm physical issue"
          onConfirm={confirmPhysicalIssue}
          onCancel={closeIssueDialog}
        >
          <div className="workflow-dialog-summary">
            <strong>{selectedRequest.reference}</strong>
            {selectedRequest.lines.map((line) => (
              <span key={line.id}>
                {line.partNumber}: {Number(actualQuantities[line.id] || 0)} {line.unit} issued
              </span>
            ))}
          </div>
        </ConfirmationDialog>
      )}
      {pendingCompletion && (
        <ConfirmationDialog
          title="Mark requisition completed?"
          description={`Confirm that the physical hand-off for ${pendingCompletion.reference} is complete.`}
          confirmLabel="Mark completed"
          onConfirm={confirmComplete}
          onCancel={cancelCompleteDialog}
        />
      )}
    </div>
  )
}
