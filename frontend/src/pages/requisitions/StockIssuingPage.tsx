import { useMemo, useState } from 'react'
import { PackageCheck, Search } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { RequisitionStatusBadge } from '../../components/requisitions/RequisitionStatusBadge'
import { RequisitionTimeline } from '../../components/requisitions/RequisitionTimeline'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useRequisitions } from '../../context/useRequisitions'
import type { InventoryLocation } from '../../data/mockInventory'
import type { Requisition } from '../../data/mockRequisitions'
import { getAllStockIssues } from '../../services/api/requisitions'
import type { IssueLineInput } from '../../context/RequisitionContextValue'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function locationKey(location: InventoryLocation): string {
  return `${location.storeId}:${location.binLocationId ?? 'no-bin'}`
}

function locationsForItem(item?: { locations?: InventoryLocation[] }): InventoryLocation[] {
  return item?.locations?.filter((location) => location.quantity > 0) ?? []
}

function buildIssueLines(
  requisition: Requisition,
  inventoryById: Map<string, ReturnType<typeof useInventory>['items'][number]>,
  actualQuantities: Record<string, string>,
  locationSelections: Record<string, string>,
): { issues: IssueLineInput[]; error?: string } {
  const issues: IssueLineInput[] = []
  for (const line of requisition.lines) {
    const raw = actualQuantities[line.id] ?? ''
    const quantity = raw === '' ? 0 : Number(raw)
    if (!Number.isFinite(quantity) || quantity < 0) {
      return { issues: [], error: `Enter a valid issue quantity for ${line.partNumber}.` }
    }

    const remaining = line.requestedQuantity - line.issuedQuantity
    if (quantity > remaining) {
      return {
        issues: [],
        error: `Quantity for ${line.partNumber} cannot exceed the remaining ${remaining} requested.`,
      }
    }
    if (quantity === 0) continue

    const item = inventoryById.get(line.itemId)
    const locations = locationsForItem(item)
    const selectedKey =
      locationSelections[line.id] ?? (locations[0] ? locationKey(locations[0]) : '')
    const selectedLocation = locations.find(
      (location) => locationKey(location) === selectedKey,
    )
    if (!selectedLocation) {
      return {
        issues: [],
        error: `Select a store and bin with available stock for ${line.partNumber}.`,
      }
    }
    if (quantity > selectedLocation.quantity) {
      return {
        issues: [],
        error: `Only ${selectedLocation.quantity} ${line.unit} are available at the selected location for ${line.partNumber}.`,
      }
    }
    issues.push({
      lineId: line.id,
      quantity,
      storeId: selectedLocation.storeId,
      binLocationId: selectedLocation.binLocationId,
    })
  }
  if (issues.length === 0) {
    return { issues, error: 'Enter at least one positive actual quantity to issue.' }
  }
  return { issues }
}

function IssuingDetails({
  requisition,
  inventoryById,
  actualQuantities,
  locationSelections,
  pendingIssue,
  onQuantityChange,
  onLocationChange,
  remarks,
  onRemarksChange,
}: {
  requisition: Requisition
  inventoryById: Map<string, ReturnType<typeof useInventory>['items'][number]>
  actualQuantities: Record<string, string>
  locationSelections: Record<string, string>
  pendingIssue: boolean
  onQuantityChange: (lineId: string, value: string) => void
  onLocationChange: (lineId: string, value: string) => void
  remarks: string
  onRemarksChange: (value: string) => void
}) {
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
              <th scope="col">ITEM</th>
              <th scope="col">REQUESTED</th>
              <th scope="col">ISSUED</th>
              <th scope="col">ISSUE FROM</th>
              <th scope="col">AVAILABLE</th>
              <th scope="col">ISSUE NOW</th>
            </tr>
          </thead>
          <tbody>
            {requisition.lines.map((line) => {
              const item = inventoryById.get(line.itemId)
              const remaining = line.requestedQuantity - line.issuedQuantity
              const locations = locationsForItem(item)
              const selectedKey =
                locationSelections[line.id] ??
                (locations[0] ? locationKey(locations[0]) : '')
              const selectedLocation = locations.find(
                (location) => locationKey(location) === selectedKey,
              )
              const available = selectedLocation?.quantity ?? 0
              const maximum = Math.min(remaining, available)
              return (
                <tr key={line.id}>
                  <td>
                    <strong>{line.partNumber}</strong>
                    <small>{line.description}</small>
                  </td>
                  <td>{line.requestedQuantity} {line.unit}</td>
                  <td>{line.issuedQuantity} {line.unit}</td>
                  <td>
                    <label className="sr-only" htmlFor={`${line.id}-location`}>
                      Store and bin for {line.partNumber}
                    </label>
                    <select
                      id={`${line.id}-location`}
                      value={selectedKey}
                      disabled={pendingIssue || locations.length === 0}
                      onChange={(event) => onLocationChange(line.id, event.target.value)}
                    >
                      {locations.length === 0 ? (
                        <option value="">No available stock location</option>
                      ) : (
                        locations.map((location) => (
                          <option key={locationKey(location)} value={locationKey(location)}>
                            {location.storeName}
                            {location.binLocationCode
                              ? ` / ${location.binLocationCode}`
                              : ' / No bin'}
                            {' — '}{location.quantity} {line.unit}
                          </option>
                        ))
                      )}
                    </select>
                  </td>
                  <td>
                    <strong className={available < remaining ? 'issuing-availability--warning' : ''}>
                      {available.toLocaleString()} {line.unit}
                    </strong>
                    <small>{maximum} can be issued at this location</small>
                  </td>
                  <td>
                    <label className="issuing-quantity-field">
                      <span className="sr-only">Actual quantity issued for {line.partNumber}</span>
                      <input
                        type="number"
                        min="0"
                        max={maximum}
                        step="0.000001"
                        inputMode="decimal"
                        value={actualQuantities[line.id] ?? ''}
                        disabled={pendingIssue}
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
          disabled={pendingIssue}
          onChange={(event) => onRemarksChange(event.target.value)}
          placeholder="Record any issue notes or partial-issue details."
        />
      </label>
      <div className="issuing-stock-rule">
        <PackageCheck size={17} aria-hidden="true" />
        <p>Stock is deducted by the backend only when Stores confirms physical issuing, using the actual quantities entered above.</p>
      </div>
      {requisition.timeline.length > 1 && (
        <div className="approval-timeline">
          <h3>Approval and workflow timeline</h3>
          <RequisitionTimeline events={requisition.timeline} />
        </div>
      )}
    </section>
  )
}

export function StockIssuingPage() {
  const {
    requisitions,
    isLoading: requisitionsLoading,
    error: requisitionsError,
    confirmIssue,
  } = useRequisitions()
  const [issueConfirming, setIssueConfirming] = useState(false)
  const {
    items: inventory,
    isLoading: inventoryLoading,
    error: inventoryError,
  } = useInventory()
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [actualQuantities, setActualQuantities] =
    useState<Record<string, string>>({})
  const [locationSelections, setLocationSelections] =
    useState<Record<string, string>>({})
  const [remarks, setRemarks] = useState('')
  const [search, setSearch] = useState('')
  const [issueDialogOpen, setIssueDialogOpen] = useState(false)
  const [pendingIssueId, setPendingIssueId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const inventoryById = useMemo(
    () => new Map(inventory.map((item) => [item.id, item])),
    [inventory],
  )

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
  const issueHistoryQuery = useQuery({
    queryKey: ['stock-issues', selectedRequest?.id],
    queryFn: ({ signal }) => getAllStockIssues(selectedRequest!.id, signal),
    enabled: Boolean(selectedRequest),
  })
  const issueHistory = (issueHistoryQuery.data ?? []).filter(
    (issue) => issue.posted_at !== null,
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
    setLocationSelections({})
    setPendingIssueId(null)
    setRemarks('')
    setError('')
    setNotice('')
  }

  const prepareIssue = () => {
    if (!selectedRequest) return
    const result = buildIssueLines(
      selectedRequest,
      inventoryById,
      actualQuantities,
      locationSelections,
    )
    if (result.error) {
      setError(result.error)
      return
    }
    setError('')
    setIssueDialogOpen(true)
  }

  const confirmPhysicalIssue = async () => {
    if (!selectedRequest || issueConfirming) return
    const prepared = buildIssueLines(
      selectedRequest,
      inventoryById,
      actualQuantities,
      locationSelections,
    )
    if (!pendingIssueId && prepared.error) {
      setError(prepared.error)
      setIssueDialogOpen(false)
      return
    }

    setIssueConfirming(true)
    try {
      const result = await confirmIssue(
        selectedRequest.id,
        prepared.issues,
        remarks,
        pendingIssueId ?? undefined,
      )
      if (!result.ok) {
        setError(result.error)
        setNotice('')
        setPendingIssueId(result.pendingIssueId ?? null)
        setIssueDialogOpen(false)
        return
      }

      const issue = result.issue
      setNotice(
        `${issue?.reference ?? selectedRequest.reference} posted by ${issue?.issued_by_display_name ?? 'Stores'} at ${issue ? formatDateTime(issue.issued_at) : 'now'}.`,
      )
      setError('')
      setIssueDialogOpen(false)
      setPendingIssueId(null)
      setActualQuantities({})
      setLocationSelections({})
      setRemarks('')
    } finally {
      setIssueConfirming(false)
    }
  }

  if (requisitionsLoading || inventoryLoading) {
    return <PageState kind="loading" title="Loading stock issuing queue" />
  }
  if (requisitionsError || inventoryError) {
    const loadError = requisitionsError ?? inventoryError
    return (
      <PageState
        kind="error"
        title="Stock issuing data could not be loaded"
        description={loadError?.message ?? 'The stock issue request failed.'}
      />
    )
  }

  return (
    <div className="page workflow-page stock-issuing-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STORES</div>
          <h1>Stock issuing</h1>
          <p>Fulfil approved requisitions and record the quantities physically issued.</p>
        </div>
      </div>
      <PageState
        kind="success"
        title="Physical issue controls stock"
        description="Procurement approval does not change inventory. The backend posts stock movements only after Stores confirms the physical issue."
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
                <th scope="col">REQUESTED</th>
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
                  <td>{formatDate(request.createdAt)}</td>
                  <td><RequisitionStatusBadge status={request.status} /></td>
                  <td>
                    <button
                      className="workflow-table-action"
                      type="button"
                      disabled={issueConfirming}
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
        <>
          <IssuingDetails
            requisition={selectedRequest}
            inventoryById={inventoryById}
            actualQuantities={actualQuantities}
            locationSelections={locationSelections}
            pendingIssue={Boolean(pendingIssueId)}
            onQuantityChange={(lineId, value) => {
              setActualQuantities((current) => ({ ...current, [lineId]: value }))
              setError('')
            }}
            onLocationChange={(lineId, value) =>
              setLocationSelections((current) => ({ ...current, [lineId]: value }))
            }
            remarks={remarks}
            onRemarksChange={setRemarks}
          />
          {issueHistoryQuery.error && (
            <PageState
              kind="error"
              title="Issue history could not be loaded"
              description={issueHistoryQuery.error.message}
            />
          )}
          {issueHistory.length > 0 && (
            <section className="panel completed-issuing">
              <div className="requisition-panel-heading">
                <div>
                  <span className="requisition-panel-kicker">POSTED ISSUE HISTORY</span>
                  <h2>Physical issues</h2>
                </div>
              </div>
              <div className="requisition-table-scroll">
                <table className="requisition-table requisition-register-table">
                  <thead>
                    <tr>
                      <th scope="col">ISSUE REFERENCE</th>
                      <th scope="col">POSTED AT</th>
                      <th scope="col">ISSUING OFFICER</th>
                      <th scope="col">LINES</th>
                    </tr>
                  </thead>
                  <tbody>
                    {issueHistory.map((issue) => (
                      <tr key={issue.id}>
                        <td className="requisition-reference">{issue.reference}</td>
                        <td>{formatDateTime(issue.posted_at!)}</td>
                        <td>{issue.issued_by_display_name}</td>
                        <td>{issue.items.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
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
            <strong>{pendingIssueId ? 'Retry posting confirmed issue' : 'Confirm only after physical picking'}</strong>
            <span>
              {pendingIssueId
                ? 'A draft issue already exists; retry posts the same recorded quantities without creating another issue.'
                : 'Double-check actual quantities and locations against the shelf before confirming.'}
            </span>
          </div>
          <button
            className="inventory-button inventory-button--primary"
            type="button"
            disabled={issueConfirming}
            onClick={() => {
              if (pendingIssueId) void confirmPhysicalIssue()
              else prepareIssue()
            }}
          >
            <PackageCheck size={16} />
            {issueConfirming
              ? 'Posting physical issue…'
              : pendingIssueId
                ? 'Retry issue posting'
                : 'Review physical issue'}
          </button>
        </div>
      )}

      {selectedRequest && issueDialogOpen && (
        <ConfirmationDialog
          title="Confirm physical issuing?"
          description="Confirm only the quantities physically picked. The backend will deduct the actual quantities now."
          confirmLabel="Confirm physical issue"
          onConfirm={() => void confirmPhysicalIssue()}
          onCancel={() => setIssueDialogOpen(false)}
          confirmDisabled={issueConfirming}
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
    </div>
  )
}
