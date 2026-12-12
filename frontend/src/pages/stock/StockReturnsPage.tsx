import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Eye, Plus, RotateCcw, X } from 'lucide-react'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { TransactionStatusBadge } from '../../components/transactions/TransactionStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockTransactions } from '../../context/useStockTransactions'
import { requisitionDepartments } from '../../data/mockRequisitions'
import type { StockReturn } from '../../data/mockStockTransactions'

function today(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`))
}

function ReturnDetails({ stockReturn }: { stockReturn: StockReturn }) {
  return (
    <section className="transaction-panel transaction-details">
      <div className="transaction-panel-heading">
        <div>
          <span className="transaction-kicker">DEPARTMENT RETURN</span>
          <h2>{stockReturn.reference}</h2>
        </div>
        <TransactionStatusBadge status={stockReturn.status} source={stockReturn.source} />
      </div>
      <dl className="transaction-meta-grid">
        <div><dt>Department</dt><dd>{stockReturn.department}</dd></div>
        <div><dt>Item</dt><dd>{stockReturn.partNumber} · {stockReturn.description}</dd></div>
        <div><dt>Quantity returned</dt><dd>{stockReturn.quantity} {stockReturn.unit}</dd></div>
        <div><dt>Condition</dt><dd>{stockReturn.condition}</dd></div>
        <div><dt>Responsible person</dt><dd>{stockReturn.responsiblePerson}</dd></div>
        <div><dt>Return date</dt><dd>{formatDate(stockReturn.returnDate)}</dd></div>
      </dl>
      {stockReturn.remarks && (
        <p className="transaction-remarks"><strong>Remarks:</strong> {stockReturn.remarks}</p>
      )}
      <div className="transaction-demo-note">
        Demo confirmations are session-only. This record does not update inventory balances or create a live stock movement.
      </div>
    </section>
  )
}

export function StockReturnsPage() {
  const { items } = useInventory()
  const {
    stockReturns,
    createStockReturn,
    confirmStockReturn,
  } = useStockTransactions()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [department, setDepartment] = useState(requisitionDepartments[0])
  const [itemId, setItemId] = useState(items[0]?.id ?? '')
  const [quantity, setQuantity] = useState('1')
  const [condition, setCondition] = useState('')
  const [responsiblePerson, setResponsiblePerson] = useState('')
  const [returnDate, setReturnDate] = useState(today)
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const selectedReturn = useMemo(
    () =>
      stockReturns.find((record) => record.id === selectedId) ??
      stockReturns[0],
    [selectedId, stockReturns],
  )
  const pendingCount = stockReturns.filter(
    (record) => record.status === 'Pending confirmation',
  ).length
  const confirmedCount = stockReturns.filter(
    (record) => record.status === 'Confirmed' && record.source === 'sample',
  ).length
  const pendingConfirmation = stockReturns.find((record) => record.id === confirmId)

  const saveReturn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const item = items.find((record) => record.id === itemId)
    const parsedQuantity = Number(quantity)
    if (!item) return setError('Select a valid inventory item.')
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity <= 0) {
      return setError('Enter a positive whole-number quantity returned.')
    }
    if (!condition.trim()) return setError('Describe the returned item condition.')
    if (!responsiblePerson.trim()) return setError('Enter the responsible person.')
    if (!returnDate) return setError('Select the return date.')

    const stockReturn = createStockReturn({
      department,
      itemId: item.id,
      partNumber: item.partNumber,
      description: item.description,
      unit: item.unit,
      quantity: parsedQuantity,
      condition: condition.trim(),
      responsiblePerson: responsiblePerson.trim(),
      returnDate,
      remarks: remarks.trim(),
    })
    setSelectedId(stockReturn.id)
    setFormOpen(false)
    setError('')
    setNotice(`${stockReturn.reference} saved pending confirmation. No stock was changed.`)
  }

  const confirmReturn = () => {
    if (!pendingConfirmation) return
    const result = confirmStockReturn(pendingConfirmation.id)
    if (!result.ok) {
      setError(result.error)
      setNotice('')
      setConfirmId(null)
      return
    }
    setSelectedId(pendingConfirmation.id)
    setNotice(`${pendingConfirmation.reference} confirmed in demo mode; no live stock balance changed.`)
    setError('')
    setConfirmId(null)
  }

  return (
    <div className="page workflow-page stock-transaction-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>Stock returns</h1>
          <p>Record unused goods returned by departments and review return history.</p>
        </div>
        <span className="workflow-demo-label">DEMO CONFIRMATION</span>
      </div>
      <PageState
        kind="success"
        title="Returns remain pending until confirmed"
        description="Demo confirmations are explicit and session-only. No live stock balance changes are made."
      />
      {notice && <div className="workflow-notice" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Pending confirmation</span>
          <strong>{pendingCount}</strong>
          <small>Not shown as completed movements</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Sample history</span>
          <strong>{confirmedCount}</strong>
          <small>Illustrative records only</small>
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
            <label className="workflow-field">
              <span>Department <b>*</b></span>
              <select value={department} onChange={(event) => setDepartment(event.target.value)}>
                {requisitionDepartments.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label className="workflow-field">
              <span>Item <b>*</b></span>
              <select value={itemId} onChange={(event) => setItemId(event.target.value)}>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>{item.partNumber} — {item.description}</option>
                ))}
              </select>
            </label>
            <label className="workflow-field">
              <span>Quantity returned <b>*</b></span>
              <input type="number" min="1" step="1" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Condition <b>*</b></span>
              <input value={condition} onChange={(event) => setCondition(event.target.value)} placeholder="Describe observed condition" />
            </label>
            <label className="workflow-field">
              <span>Responsible person <b>*</b></span>
              <input value={responsiblePerson} onChange={(event) => setResponsiblePerson(event.target.value)} />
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
              <p>New records are saved as <strong>Pending confirmation</strong>; saving does not complete a movement.</p>
              <div>
                <button className="inventory-button inventory-button--secondary" type="button" onClick={() => { setFormOpen(false); setError('') }}>
                  Cancel
                </button>
                <button className="inventory-button inventory-button--primary" type="submit">
                  <RotateCcw size={14} /> Save pending return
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
              <p>{stockReturns.length} records · sample and current-tab demo data</p>
            </div>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              onClick={() => { setFormOpen(true); setError(''); setNotice('') }}
            >
              <Plus size={15} /> Record return
            </button>
          </div>
          {stockReturns.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-register-table">
                <thead>
                  <tr>
                    <th scope="col">REFERENCE</th>
                    <th scope="col">DEPARTMENT</th>
                    <th scope="col">ITEM</th>
                    <th scope="col">DATE</th>
                    <th scope="col">STATUS</th>
                    <th scope="col">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {stockReturns.map((record) => (
                    <tr key={record.id}>
                      <td><strong>{record.reference}</strong></td>
                      <td>{record.department}</td>
                      <td>{record.partNumber}</td>
                      <td>{formatDate(record.returnDate)}</td>
                      <td><TransactionStatusBadge status={record.status} source={record.source} /></td>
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
          <section className="transaction-detail-stack">
            <ReturnDetails stockReturn={selectedReturn} />
            {selectedReturn.status === 'Pending confirmation' && (
              <div className="transaction-confirm-row">
                <span>Confirm only after the returned goods have been physically reviewed.</span>
                <button className="inventory-button inventory-button--primary" type="button" onClick={() => setConfirmId(selectedReturn.id)}>
                  Confirm return (demo)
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
          title="Confirm this demo return?"
          description="This records a demo-only confirmation in the current tab. It does not update inventory or create a live stock movement."
          confirmLabel="Confirm demo return"
          onConfirm={confirmReturn}
          onCancel={() => setConfirmId(null)}
        />
      )}
    </div>
  )
}
