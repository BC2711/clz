import { useMemo, useState } from 'react'
import {
  Eye,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
} from 'lucide-react'
import { PageState } from '../../components/ui/PageState'
import { RequisitionStatusBadge } from '../../components/requisitions/RequisitionStatusBadge'
import { RequisitionTimeline } from '../../components/requisitions/RequisitionTimeline'
import { useDemoRole } from '../../context/useDemoRole'
import { useInventory } from '../../context/useInventory'
import { useRequisitions } from '../../context/useRequisitions'
import { requisitionDepartments } from '../../data/mockRequisitions'
import type {
  Requisition,
  RequisitionLine,
} from '../../data/mockRequisitions'
import type { InventoryItem } from '../../data/mockInventory'

interface DraftLine extends RequisitionLine {}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function ItemOption({
  item,
  onSelect,
}: {
  item: InventoryItem
  onSelect: () => void
}) {
  return (
    <button className="requisition-item-option" type="button" onClick={onSelect}>
      <span className="requisition-item-option__main">
        <strong>{item.description}</strong>
        <small>{item.partNumber} · {item.category}</small>
      </span>
      <span className="requisition-item-option__stock">
        <strong>{item.currentQuantity.toLocaleString()} {item.unit}</strong>
        <small>{item.store}</small>
      </span>
      <Plus size={15} aria-hidden="true" />
    </button>
  )
}

function RequisitionDetails({
  requisition,
  inventory,
  onClose,
}: {
  requisition: Requisition
  inventory: InventoryItem[]
  onClose: () => void
}) {
  return (
    <section className="requisition-details panel">
      <div className="requisition-panel-heading">
        <div>
          <span className="requisition-panel-kicker">REQUEST DETAILS</span>
          <h2>{requisition.reference}</h2>
        </div>
        <div className="requisition-details__heading-actions">
          <RequisitionStatusBadge status={requisition.status} />
          <button
            className="requisition-icon-button"
            type="button"
            aria-label="Close requisition details"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </div>
      <dl className="requisition-meta-grid">
        <div><dt>Department</dt><dd>{requisition.department}</dd></div>
        <div><dt>Requested by</dt><dd>{requisition.requestedBy}</dd></div>
        <div><dt>Submitted</dt><dd>{formatDate(requisition.createdAt)}</dd></div>
        <div><dt>Reason</dt><dd>{requisition.reason}</dd></div>
      </dl>
      {requisition.remarks && (
        <p className="requisition-remarks"><strong>Remarks:</strong> {requisition.remarks}</p>
      )}
      {requisition.rejectionReason && (
        <div className="requisition-rejection-note">
          <strong>Rejection reason</strong>
          <p>{requisition.rejectionReason}</p>
        </div>
      )}
      <div className="requisition-detail-columns">
        <div className="requisition-detail-lines">
          <h3>Requested items</h3>
          <div className="requisition-table-scroll">
            <table className="requisition-table">
              <thead>
                <tr>
                  <th scope="col">ITEM</th>
                  <th scope="col">REQUESTED</th>
                  <th scope="col">ISSUED</th>
                  <th scope="col">AVAILABLE</th>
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
                      <td>{line.requestedQuantity} {line.unit}</td>
                      <td>{line.issuedQuantity} {line.unit}</td>
                      <td>
                        {item
                          ? `${item.currentQuantity.toLocaleString()} ${item.unit}`
                          : 'Item unavailable'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="requisition-detail-timeline">
          <h3>Approval and issue timeline</h3>
          <RequisitionTimeline events={requisition.timeline} />
        </div>
      </div>
    </section>
  )
}

export function RequisitionsPage() {
  const { can } = useDemoRole()
  const { items: inventory } = useInventory()
  const { requisitions, saveDraft, submitRequisition } = useRequisitions()
  const [department, setDepartment] = useState(requisitionDepartments[0])
  const [searchItems, setSearchItems] = useState('')
  const [selectedItemId, setSelectedItemId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [draftLines, setDraftLines] = useState<DraftLine[]>([])
  const [reason, setReason] = useState('')
  const [remarks, setRemarks] = useState('')
  const [searchRequests, setSearchRequests] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const selectedItem = inventory.find((item) => item.id === selectedItemId)
  const availableItems = useMemo(() => {
    const query = searchItems.trim().toLocaleLowerCase()
    return inventory
      .filter((item) =>
        !query ||
        item.partNumber.toLocaleLowerCase().includes(query) ||
        item.description.toLocaleLowerCase().includes(query) ||
        item.category.toLocaleLowerCase().includes(query),
      )
      .slice(0, 6)
  }, [inventory, searchItems])

  const visibleRequests = useMemo(() => {
    const query = searchRequests.trim().toLocaleLowerCase()
    return requisitions.filter((request) => {
      const matchesQuery =
        !query ||
        request.reference.toLocaleLowerCase().includes(query) ||
        request.department.toLocaleLowerCase().includes(query) ||
        request.requestedBy.toLocaleLowerCase().includes(query)
      const matchesStatus = !statusFilter || request.status === statusFilter
      return matchesQuery && matchesStatus
    })
  }, [requisitions, searchRequests, statusFilter])

  const selectedRequest = requisitions.find(
    (request) => request.id === selectedRequestId,
  )

  const addItem = () => {
    const requestedQuantity = Number(quantity)
    if (!selectedItem) {
      setError('Select an inventory item to add.')
      return
    }
    if (!Number.isSafeInteger(requestedQuantity) || requestedQuantity <= 0) {
      setError('Enter a positive whole-number requested quantity.')
      return
    }

    setDraftLines((current) => {
      const existingLine = current.find((line) => line.itemId === selectedItem.id)
      if (existingLine) {
        return current.map((line) =>
          line.itemId === selectedItem.id
            ? { ...line, requestedQuantity: line.requestedQuantity + requestedQuantity }
            : line,
        )
      }

      return [
        ...current,
        {
          id: `draft-line-${Date.now()}`,
          itemId: selectedItem.id,
          partNumber: selectedItem.partNumber,
          description: selectedItem.description,
          unit: selectedItem.unit,
          requestedQuantity,
          issuedQuantity: 0,
        },
      ]
    })
    setSelectedItemId('')
    setQuantity('1')
    setError('')
  }

  const removeLine = (lineId: string) => {
    setDraftLines((current) => current.filter((line) => line.id !== lineId))
  }

  const clearForm = () => {
    setDraftLines([])
    setReason('')
    setRemarks('')
    setError('')
  }

  const submitForm = (asDraft: boolean) => {
    const result = asDraft
      ? saveDraft({
          department,
          requestedBy: 'Jordan Demo',
          reason,
          remarks,
          lines: draftLines,
        })
      : submitRequisition({
          department,
          requestedBy: 'Jordan Demo',
          reason,
          remarks,
          lines: draftLines,
        })

    if (!result.ok) {
      setError(result.error)
      setNotice('')
      return
    }

    setSelectedRequestId(result.requisition.id)
    setNotice(
      asDraft
        ? `${result.requisition.reference} saved as a draft in this tab.`
        : `${result.requisition.reference} submitted to Procurement for approval.`,
    )
    clearForm()
  }

  return (
    <div className="page requisitions-page">
      <div className="page-heading requisitions-page-heading">
        <div>
          <div className="eyebrow">INVENTORY WORKFLOW</div>
          <h1>Department requisitions</h1>
          <p>Request stock items and follow their approval and issuing progress.</p>
        </div>
        <span className="workflow-demo-label">DEMO WORKFLOW</span>
      </div>

      <PageState
        kind="success"
        title="Demo workflow only"
        description="Requests and workflow actions are kept in this browser session. They are not submitted to a CLZ server."
      />
      {notice && <div className="workflow-notice" role="status">{notice}</div>}

      {can('requisitions:manage') && (
      <section className="requisition-compose panel">
        <div className="requisition-panel-heading">
          <div>
            <span className="requisition-panel-kicker">NEW REQUEST</span>
            <h2>Create a requisition</h2>
            <p>Add one or more items, then save a draft or send it for approval.</p>
          </div>
        </div>

        <div className="requisition-form-grid">
          <label className="workflow-field">
            <span>Requesting department <b>*</b></span>
            <select
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
            >
              {requisitionDepartments.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </label>

          <div className="workflow-field requisition-item-picker">
            <label htmlFor="requisition-item-search">Search available stock</label>
            <div className="workflow-search">
              <Search size={16} aria-hidden="true" />
              <input
                id="requisition-item-search"
                type="search"
                value={searchItems}
                onChange={(event) => setSearchItems(event.target.value)}
                placeholder="Part number, description, or category"
              />
            </div>
            {searchItems && (
              <div className="requisition-item-options">
                {availableItems.length > 0 ? (
                  availableItems.map((item) => (
                    <ItemOption
                      key={item.id}
                      item={item}
                      onSelect={() => {
                        setSelectedItemId(item.id)
                        setSearchItems('')
                      }}
                    />
                  ))
                ) : (
                  <p className="requisition-item-options__empty">
                    No inventory items match that search.
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="workflow-field requisition-add-controls">
            <span>Selected item</span>
            <div className="requisition-selected-item">
              {selectedItem ? (
                <>
                  <strong>{selectedItem.partNumber}</strong>
                  <span>{selectedItem.description}</span>
                  <small>
                    Available now: {selectedItem.currentQuantity} {selectedItem.unit}
                  </small>
                </>
              ) : (
                <span className="requisition-placeholder">Choose an item above</span>
              )}
            </div>
          </div>
          <label className="workflow-field requisition-quantity-field">
            <span>Requested quantity <b>*</b></span>
            <input
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </label>
          <button
            className="inventory-button inventory-button--secondary requisition-add-button"
            type="button"
            onClick={addItem}
          >
            <Plus size={15} /> Add item
          </button>
        </div>

        <div className="requisition-lines">
          <div className="requisition-subheading">
            <h3>Requested items <span>{draftLines.length}</span></h3>
            <p>Quantities requested are not reserved or deducted from stock.</p>
          </div>
          {draftLines.length > 0 ? (
            <div className="requisition-table-scroll">
              <table className="requisition-table">
                <thead>
                  <tr>
                    <th scope="col">ITEM</th>
                    <th scope="col">AVAILABLE NOW</th>
                    <th scope="col">REQUESTED</th>
                    <th scope="col">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {draftLines.map((line) => {
                    const item = inventory.find((record) => record.id === line.itemId)
                    return (
                      <tr key={line.id}>
                        <td>
                          <strong>{line.partNumber}</strong>
                          <small>{line.description}</small>
                        </td>
                        <td>
                          {item
                            ? `${item.currentQuantity.toLocaleString()} ${item.unit}`
                            : 'Item unavailable'}
                        </td>
                        <td>{line.requestedQuantity} {line.unit}</td>
                        <td>
                          <button
                            className="requisition-remove-button"
                            type="button"
                            aria-label={`Remove ${line.partNumber}`}
                            onClick={() => removeLine(line.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState
              kind="empty"
              title="No items added"
              description="Search stock above and add items to this requisition."
            />
          )}
        </div>

        <div className="requisition-form-grid requisition-form-grid--notes">
          <label className="workflow-field">
            <span>Reason for request <b>*</b></span>
            <textarea
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain the operational need for these items."
            />
          </label>
          <label className="workflow-field">
            <span>Remarks <small>Optional</small></span>
            <textarea
              rows={3}
              value={remarks}
              onChange={(event) => setRemarks(event.target.value)}
              placeholder="Add delivery or handling notes."
            />
          </label>
        </div>

        {error && <div className="workflow-error" role="alert">{error}</div>}
        <div className="requisition-form-footer">
          <span>Submitting sends this request to Procurement; stock remains unchanged.</span>
          <div>
            <button
              className="inventory-button inventory-button--secondary"
              type="button"
              onClick={() => submitForm(true)}
            >
              <Save size={15} /> Save draft
            </button>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              onClick={() => submitForm(false)}
            >
              <Send size={15} /> Submit requisition
            </button>
          </div>
        </div>
      </section>
      )}

      <section className="requisition-history panel">
        <div className="requisition-panel-heading requisition-history__heading">
          <div>
            <span className="requisition-panel-kicker">REQUEST REGISTER</span>
            <h2>Previous requisitions</h2>
            <p>Review submitted requests and track their current workflow status.</p>
          </div>
          <div className="requisition-history__filters">
            <label className="workflow-search">
              <Search size={15} aria-hidden="true" />
              <span className="sr-only">Search requisitions</span>
              <input
                type="search"
                value={searchRequests}
                onChange={(event) => setSearchRequests(event.target.value)}
                placeholder="Search reference or department"
              />
            </label>
            <select
              aria-label="Filter by requisition status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">All statuses</option>
              {['Draft', 'Submitted', 'Pending Approval', 'Approved', 'Rejected', 'Partially Issued', 'Issued', 'Completed'].map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="requisition-table-scroll">
          <table className="requisition-table requisition-register-table">
            <thead>
              <tr>
                <th scope="col">REFERENCE</th>
                <th scope="col">DATE</th>
                <th scope="col">DEPARTMENT</th>
                <th scope="col">ITEMS</th>
                <th scope="col">STATUS</th>
                <th scope="col">ACTION</th>
              </tr>
            </thead>
            <tbody>
              {visibleRequests.length > 0 ? visibleRequests.map((request) => (
                <tr key={request.id}>
                  <td className="requisition-reference">{request.reference}</td>
                  <td>{formatDate(request.createdAt)}</td>
                  <td>{request.department}</td>
                  <td>{request.lines.length}</td>
                  <td><RequisitionStatusBadge status={request.status} /></td>
                  <td>
                    <button
                      className="workflow-table-action"
                      type="button"
                      onClick={() => setSelectedRequestId(request.id)}
                    >
                      <Eye size={14} /> View
                    </button>
                  </td>
                </tr>
              )) : (
                <tr><td className="requisition-table__empty" colSpan={6}>No requisitions match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedRequest && (
        <RequisitionDetails
          requisition={selectedRequest}
          inventory={inventory}
          onClose={() => setSelectedRequestId(null)}
        />
      )}
    </div>
  )
}
