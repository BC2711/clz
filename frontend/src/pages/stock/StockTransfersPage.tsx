import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeftRight, Eye, Plus, X } from 'lucide-react'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { TransactionStatusBadge } from '../../components/transactions/TransactionStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockTransactions } from '../../context/useStockTransactions'
import type { StockTransfer } from '../../data/mockStockTransactions'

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

function TransferDetails({ transfer }: { transfer: StockTransfer }) {
  return (
    <section className="transaction-panel transaction-details">
      <div className="transaction-panel-heading">
        <div>
          <span className="transaction-kicker">STOCK TRANSFER</span>
          <h2>{transfer.reference}</h2>
        </div>
        <TransactionStatusBadge status={transfer.status} source={transfer.source} />
      </div>
      <dl className="transaction-meta-grid">
        <div><dt>Source location</dt><dd>{transfer.sourceLocation}</dd></div>
        <div><dt>Destination location</dt><dd>{transfer.destinationLocation}</dd></div>
        <div><dt>Item</dt><dd>{transfer.partNumber} · {transfer.description}</dd></div>
        <div><dt>Quantity</dt><dd>{transfer.quantity} {transfer.unit}</dd></div>
        <div><dt>Responsible person</dt><dd>{transfer.responsiblePerson}</dd></div>
        <div><dt>Transfer date</dt><dd>{formatDate(transfer.transferDate)}</dd></div>
      </dl>
      {transfer.remarks && (
        <p className="transaction-remarks"><strong>Remarks:</strong> {transfer.remarks}</p>
      )}
      <div className="transaction-demo-note">
        Demo confirmations are session-only. This record does not update location balances or create a live stock movement.
      </div>
    </section>
  )
}

export function StockTransfersPage() {
  const { items } = useInventory()
  const {
    stockTransfers,
    createStockTransfer,
    confirmStockTransfer,
  } = useStockTransactions()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [sourceLocation, setSourceLocation] = useState('')
  const [destinationLocation, setDestinationLocation] = useState('')
  const [itemId, setItemId] = useState(items[0]?.id ?? '')
  const [quantity, setQuantity] = useState('1')
  const [responsiblePerson, setResponsiblePerson] = useState('')
  const [transferDate, setTransferDate] = useState(today)
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const selectedTransfer = useMemo(
    () =>
      stockTransfers.find((record) => record.id === selectedId) ??
      stockTransfers[0],
    [selectedId, stockTransfers],
  )
  const pendingCount = stockTransfers.filter(
    (record) => record.status === 'Pending confirmation',
  ).length
  const confirmedCount = stockTransfers.filter(
    (record) => record.status === 'Confirmed' && record.source === 'sample',
  ).length
  const pendingConfirmation = stockTransfers.find((record) => record.id === confirmId)
  const locations = Array.from(new Set([
    ...items.map((item) => item.store),
    ...items.map((item) => item.binLocation),
  ]))

  const saveTransfer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const item = items.find((record) => record.id === itemId)
    const parsedQuantity = Number(quantity)
    if (!sourceLocation.trim()) return setError('Enter the source location.')
    if (!destinationLocation.trim()) return setError('Enter the destination location.')
    if (sourceLocation.trim().toLocaleLowerCase() === destinationLocation.trim().toLocaleLowerCase()) {
      return setError('Source and destination locations must be different.')
    }
    if (!item) return setError('Select a valid inventory item.')
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity <= 0) {
      return setError('Enter a positive whole-number quantity to transfer.')
    }
    if (!responsiblePerson.trim()) return setError('Enter the responsible person.')
    if (!transferDate) return setError('Select the transfer date.')

    const transfer = createStockTransfer({
      sourceLocation: sourceLocation.trim(),
      destinationLocation: destinationLocation.trim(),
      itemId: item.id,
      partNumber: item.partNumber,
      description: item.description,
      unit: item.unit,
      quantity: parsedQuantity,
      responsiblePerson: responsiblePerson.trim(),
      transferDate,
      remarks: remarks.trim(),
    })
    setSelectedId(transfer.id)
    setFormOpen(false)
    setError('')
    setNotice(`${transfer.reference} saved pending confirmation. No stock was changed.`)
  }

  const confirmTransfer = () => {
    if (!pendingConfirmation) return
    const result = confirmStockTransfer(pendingConfirmation.id)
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
          <h1>Stock transfers</h1>
          <p>Prepare transfers between stores, containers, and bin locations.</p>
        </div>
        <span className="workflow-demo-label">DEMO CONFIRMATION</span>
      </div>
      <PageState
        kind="success"
        title="Transfers remain pending until confirmed"
        description="Demo confirmations are explicit and session-only. No live location or stock balance changes are made."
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
              <span className="transaction-kicker">NEW TRANSFER</span>
              <h2>Prepare stock transfer</h2>
            </div>
            <button className="icon-button" type="button" aria-label="Close transfer form" onClick={() => setFormOpen(false)}>
              <X size={17} />
            </button>
          </div>
          <form className="transaction-form-grid" onSubmit={saveTransfer} noValidate>
            <label className="workflow-field">
              <span>Source location <b>*</b></span>
              <input list="transfer-locations" value={sourceLocation} onChange={(event) => setSourceLocation(event.target.value)} placeholder="Store, container, or bin" />
            </label>
            <label className="workflow-field">
              <span>Destination location <b>*</b></span>
              <input list="transfer-locations" value={destinationLocation} onChange={(event) => setDestinationLocation(event.target.value)} placeholder="Store, container, or bin" />
              <datalist id="transfer-locations">
                {locations.map((location) => <option key={location} value={location} />)}
              </datalist>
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
              <span>Quantity <b>*</b></span>
              <input type="number" min="1" step="1" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Responsible person <b>*</b></span>
              <input value={responsiblePerson} onChange={(event) => setResponsiblePerson(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Transfer date <b>*</b></span>
              <input type="date" value={transferDate} onChange={(event) => setTransferDate(event.target.value)} />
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
                  <ArrowLeftRight size={14} /> Save pending transfer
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
              <span className="transaction-kicker">TRANSFER HISTORY</span>
              <h2>Location transfers</h2>
              <p>{stockTransfers.length} records · sample and current-tab demo data</p>
            </div>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              onClick={() => { setFormOpen(true); setError(''); setNotice('') }}
            >
              <Plus size={15} /> New transfer
            </button>
          </div>
          {stockTransfers.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-register-table">
                <thead>
                  <tr>
                    <th scope="col">REFERENCE</th>
                    <th scope="col">SOURCE</th>
                    <th scope="col">DESTINATION</th>
                    <th scope="col">ITEM</th>
                    <th scope="col">STATUS</th>
                    <th scope="col">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {stockTransfers.map((record) => (
                    <tr key={record.id}>
                      <td><strong>{record.reference}</strong></td>
                      <td>{record.sourceLocation}</td>
                      <td>{record.destinationLocation}</td>
                      <td>{record.partNumber}</td>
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
            <PageState kind="empty" title="No transfer records" description="Prepare a transfer to start the location history." />
          )}
        </section>
        {selectedTransfer ? (
          <section className="transaction-detail-stack">
            <TransferDetails transfer={selectedTransfer} />
            {selectedTransfer.status === 'Pending confirmation' && (
              <div className="transaction-confirm-row">
                <span>Confirm only after the physical transfer has been completed.</span>
                <button className="inventory-button inventory-button--primary" type="button" onClick={() => setConfirmId(selectedTransfer.id)}>
                  Confirm transfer (demo)
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="transaction-panel">
            <PageState kind="empty" title="Select a transfer" description="Choose a record from transfer history to view details." />
          </section>
        )}
      </div>
      {pendingConfirmation && (
        <ConfirmationDialog
          title="Confirm this demo transfer?"
          description="This records a demo-only confirmation in the current tab. It does not update inventory or create a live stock movement."
          confirmLabel="Confirm demo transfer"
          onConfirm={confirmTransfer}
          onCancel={() => setConfirmId(null)}
        />
      )}
    </div>
  )
}
