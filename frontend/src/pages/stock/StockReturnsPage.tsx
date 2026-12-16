import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, Plus, RotateCcw, X } from 'lucide-react'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { TransactionStatusBadge } from '../../components/transactions/TransactionStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import {
  confirmStockReturn,
  createStockReturn,
  getAllStockReturns,
} from '../../services/api/stockOperations'
import { getAllStockIssues } from '../../services/api/requisitions'

function today(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function formatQuantity(value: number | string): string {
  const parsed = Number(value)
  return Number.isInteger(parsed) ? String(parsed) : String(parsed)
}

export function StockReturnsPage() {
  const queryClient = useQueryClient()
  const { items } = useInventory()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [issueItemId, setIssueItemId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [condition, setCondition] = useState('')
  const [returnDate, setReturnDate] = useState(today)
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const returnsQuery = useQuery({
    queryKey: ['stock-returns'],
    queryFn: ({ signal }) => getAllStockReturns(signal),
  })
  const issuesQuery = useQuery({
    queryKey: ['stock-issues', 'all'],
    queryFn: ({ signal }) => getAllStockIssues(undefined, signal),
  })
  const createMutation = useMutation({
    mutationFn: createStockReturn,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['stock-returns'] })
      setSelectedId(created.id)
      setFormOpen(false)
      setError('')
      setNotice(`${created.reference} saved pending confirmation.`)
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const confirmMutation = useMutation({
    mutationFn: ({
      id,
      items: acceptedItems,
    }: {
      id: string
      items: Array<{ stock_return_item_id: string; quantity_accepted: number }>
    }) => confirmStockReturn(id, { items: acceptedItems }),
    onSuccess: async (confirmed) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['stock-returns'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', 'all'] }),
      ])
      setSelectedId(confirmed.id)
      setNotice(`${confirmed.reference} confirmed and posted to stock.`);
      setError('')
      setConfirmId(null)
    },
    onError: (cause: Error) => {
      setError(cause.message)
      setNotice('')
      setConfirmId(null)
    },
  })

  const returns = returnsQuery.data ?? []
  const issueLines = useMemo(
    () =>
      (issuesQuery.data ?? [])
        .filter((issue) => issue.posted_at)
        .flatMap((issue) =>
          issue.items.map((line) => ({
            ...line,
            issueReference: issue.reference,
            departmentId: issue.department_id,
            issueDate: issue.issued_at,
          })),
        ),
    [issuesQuery.data],
  )
  const selectedIssueLine = issueLines.find((line) => line.id === issueItemId)
  const selectedReturn =
    returns.find((record) => record.id === selectedId) ?? returns[0]
  const pendingConfirmation = returns.find((record) => record.id === confirmId)
  const pendingCount = returns.filter((record) => record.status === 'Draft').length
  const confirmedCount = returns.filter((record) => record.status === 'Confirmed').length
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const isLoading = returnsQuery.isLoading || issuesQuery.isLoading
  const loadError = returnsQuery.error ?? issuesQuery.error

  const saveReturn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    const parsedQuantity = Number(quantity)
    if (!selectedIssueLine) return setError('Select an item from a posted stock issue.')
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      return setError('Enter a positive quantity returned.')
    }
    if (!condition.trim()) return setError('Describe the returned item condition.')
    if (!returnDate) return setError('Select the return date.')

    createMutation.mutate({
      department_id: selectedIssueLine.departmentId,
      returned_at: new Date(`${returnDate}T12:00:00`).toISOString(),
      remarks: remarks.trim() || null,
      items: [
        {
          item_id: selectedIssueLine.item_id,
          store_id: selectedIssueLine.store_id,
          bin_location_id: selectedIssueLine.bin_location_id,
          stock_issue_item_id: selectedIssueLine.id,
          quantity_returned: parsedQuantity,
          condition: condition.trim(),
        },
      ],
    })
  }

  const onConfirmReturn = () => {
    if (!pendingConfirmation) return
    confirmMutation.mutate({
      id: pendingConfirmation.id,
      items: pendingConfirmation.items.map((line) => ({
        stock_return_item_id: line.id,
        quantity_accepted: Number(line.quantity_returned),
      })),
    })
  }

  if (isLoading) {
    return <div className="page workflow-page"><PageState kind="loading" /></div>
  }
  if (loadError) {
    return (
      <div className="page workflow-page">
        <PageState kind="error" title="Could not load stock returns" description={loadError.message} />
      </div>
    )
  }

  return (
    <div className="page workflow-page stock-transaction-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>Stock returns</h1>
          <p>Record unused goods returned by departments and post accepted quantities to stock.</p>
        </div>
      </div>
      {notice && <div className="workflow-notice" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Pending confirmation</span>
          <strong>{pendingCount}</strong>
          <small>Draft returns awaiting physical review</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Posted returns</span>
          <strong>{confirmedCount}</strong>
          <small>Confirmed movements recorded in stock</small>
        </div>
      </div>

      {formOpen && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">NEW RETURN</span>
              <h2>Record returned goods</h2>
            </div>
            <button className="icon-button" type="button" aria-label="Close return form" onClick={() => setFormOpen(false)}>
              <X size={17} />
            </button>
          </div>
          <form className="transaction-form-grid" onSubmit={saveReturn} noValidate>
            <label className="workflow-field transaction-full-width">
              <span>Issued item and department <b>*</b></span>
              <select required value={issueItemId} onChange={(event) => setIssueItemId(event.target.value)}>
                <option value="">Select a posted stock issue line</option>
                {issueLines.map((line) => {
                  const item = itemById.get(line.item_id)
                  return (
                    <option key={line.id} value={line.id}>
                      {line.issueReference} · {item?.partNumber ?? line.item_id} · Department {line.departmentId}
                    </option>
                  )
                })}
              </select>
            </label>
            {selectedIssueLine && (
              <p className="transaction-full-width">
                Issued quantity: {formatQuantity(selectedIssueLine.quantity_issued)} · Source location: {selectedIssueLine.store_id}
              </p>
            )}
            <label className="workflow-field">
              <span>Quantity returned <b>*</b></span>
              <input type="number" min="0.000001" step="any" inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Condition <b>*</b></span>
              <input required value={condition} onChange={(event) => setCondition(event.target.value)} placeholder="Describe observed condition" />
            </label>
            <label className="workflow-field">
              <span>Return date <b>*</b></span>
              <input type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} />
            </label>
            <label className="workflow-field transaction-full-width">
              <span>Remarks</span>
              <textarea rows={2} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
            </label>
            <div className="transaction-form-footer transaction-full-width">
              <p>New returns are saved as drafts and do not affect stock until confirmed.</p>
              <div>
                <button className="inventory-button inventory-button--secondary" type="button" onClick={() => { setFormOpen(false); setError('') }}>
                  Cancel
                </button>
                <button className="inventory-button inventory-button--primary" type="submit" disabled={createMutation.isPending || issueLines.length === 0}>
                  <RotateCcw size={14} /> {createMutation.isPending ? 'Saving…' : 'Save pending return'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <div className="transaction-columns">
        <section className="transaction-panel transaction-register">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">RETURN HISTORY</span>
              <h2>Department returns</h2>
              <p>{returns.length} records</p>
            </div>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              onClick={() => { setFormOpen(true); setError(''); setNotice('') }}
            >
              <Plus size={15} /> Record return
            </button>
          </div>
          {returns.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-register-table">
                <thead>
                  <tr>
                    <th scope="col">REFERENCE</th>
                    <th scope="col">DEPARTMENT</th>
                    <th scope="col">ITEMS</th>
                    <th scope="col">DATE</th>
                    <th scope="col">STATUS</th>
                    <th scope="col">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {returns.map((record) => (
                    <tr key={record.id}>
                      <td><strong>{record.reference}</strong></td>
                      <td>{record.department_id}</td>
                      <td>{record.items.length}</td>
                      <td>{formatDate(record.returned_at)}</td>
                      <td><TransactionStatusBadge status={record.status === 'Confirmed' ? 'Confirmed' : 'Pending confirmation'} source="api" /></td>
                      <td>
                        <button className="workflow-table-action" type="button" onClick={() => setSelectedId(record.id)}>
                          <Eye size={14} /> View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState kind="empty" title="No return records" description="Record an unused-goods return to start the history." />
          )}
        </section>
        {selectedReturn ? (
          <section className="transaction-panel transaction-details">
            <div className="transaction-panel-heading">
              <div>
                <span className="transaction-kicker">DEPARTMENT RETURN</span>
                <h2>{selectedReturn.reference}</h2>
              </div>
              <TransactionStatusBadge status={selectedReturn.status === 'Confirmed' ? 'Confirmed' : 'Pending confirmation'} source="api" />
            </div>
            <dl className="transaction-meta-grid">
              <div><dt>Department ID</dt><dd>{selectedReturn.department_id}</dd></div>
              <div><dt>Return date</dt><dd>{formatDate(selectedReturn.returned_at)}</dd></div>
              <div><dt>Returned by</dt><dd>{selectedReturn.returned_by_id}</dd></div>
            </dl>
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead><tr><th>ITEM</th><th>RETURNED</th><th>ACCEPTED</th><th>CONDITION</th></tr></thead>
                <tbody>
                  {selectedReturn.items.map((line) => {
                    const item = itemById.get(line.item_id)
                    return (
                      <tr key={line.id}>
                        <td>{item?.partNumber ?? line.item_id} · {item?.description ?? 'Inventory item'}</td>
                        <td>{formatQuantity(line.quantity_returned)}</td>
                        <td>{formatQuantity(line.quantity_accepted)}</td>
                        <td>{line.condition ?? '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {selectedReturn.remarks && <p className="transaction-remarks"><strong>Remarks:</strong> {selectedReturn.remarks}</p>}
            {selectedReturn.status === 'Draft' && (
              <div className="transaction-confirm-row">
                <span>Confirm after physically checking every returned line. The full returned quantity will be accepted.</span>
                <button className="inventory-button inventory-button--primary" type="button" onClick={() => setConfirmId(selectedReturn.id)}>
                  Confirm return
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="transaction-panel">
            <PageState kind="empty" title="Select a return" description="Choose a record from return history to view details." />
          </section>
        )}
      </div>
      {pendingConfirmation && (
        <ConfirmationDialog
          title="Confirm this stock return?"
          description="This posts the full returned quantity for every line to the inventory ledger."
          confirmLabel={confirmMutation.isPending ? 'Confirming…' : 'Confirm and post return'}
          onConfirm={onConfirmReturn}
          onCancel={() => setConfirmId(null)}
        />
      )}
    </div>
  )
}
