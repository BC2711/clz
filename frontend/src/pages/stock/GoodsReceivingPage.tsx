import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Eye, PackagePlus, Plus, X } from 'lucide-react'
import { TransactionStatusBadge } from '../../components/transactions/TransactionStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockTransactions } from '../../context/useStockTransactions'
import type { GoodsReceipt, GoodsReceiptLine } from '../../data/mockStockTransactions'

type ReceiptLineDraft = {
  id: string
  itemId: string
  quantityOrdered: string
  quantityReceived: string
  damagedQuantity: string
  missingQuantity: string
}

function today(): string {
  const date = new Date()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`))
}

function newLineId(): string {
  return `receipt-line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function makeLine(itemId: string): ReceiptLineDraft {
  return {
    id: newLineId(),
    itemId,
    quantityOrdered: '1',
    quantityReceived: '1',
    damagedQuantity: '0',
    missingQuantity: '0',
  }
}

function ReceiptDetails({ receipt }: { receipt: GoodsReceipt }) {
  return (
    <section className="transaction-panel transaction-details">
      <div className="transaction-panel-heading">
        <div>
          <span className="transaction-kicker">GOODS RECEIVED NOTE</span>
          <h2>{receipt.reference}</h2>
        </div>
        <TransactionStatusBadge status={receipt.status} source={receipt.source} />
      </div>
      <dl className="transaction-meta-grid">
        <div><dt>Supplier</dt><dd>{receipt.supplier}</dd></div>
        <div><dt>Purchase order</dt><dd>{receipt.purchaseOrderNumber || 'Not provided'}</dd></div>
        <div><dt>Delivery reference</dt><dd>{receipt.deliveryReference}</dd></div>
        <div><dt>Date received</dt><dd>{formatDate(receipt.dateReceived)}</dd></div>
        <div><dt>Receiving officer</dt><dd>{receipt.receivingOfficer}</dd></div>
      </dl>
      <div className="transaction-table-scroll">
        <table className="transaction-table">
          <thead>
            <tr>
              <th scope="col">ITEM</th>
              <th scope="col">ORDERED</th>
              <th scope="col">RECEIVED</th>
              <th scope="col">DAMAGED</th>
              <th scope="col">MISSING</th>
            </tr>
          </thead>
          <tbody>
            {receipt.lines.map((line) => (
              <tr key={line.id}>
                <td><strong>{line.partNumber}</strong><small>{line.description}</small></td>
                <td>{line.quantityOrdered} {line.unit}</td>
                <td>{line.quantityReceived} {line.unit}</td>
                <td>{line.damagedQuantity} {line.unit}</td>
                <td>{line.missingQuantity} {line.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {receipt.remarks && (
        <p className="transaction-remarks"><strong>Remarks:</strong> {receipt.remarks}</p>
      )}
      {receipt.status === 'Confirmed' ? (
        <div className="transaction-demo-note">
          This {receipt.source} record is illustrative. It did not change the live stock balance.
        </div>
      ) : (
        <div className="transaction-api-block">
          <strong>Receipt confirmation is unavailable</strong>
          <p>
            The goods-receiving API contract is not configured. This note remains
            pending and will not increase inventory until a backend confirms it.
          </p>
          <button className="inventory-button inventory-button--primary" type="button" disabled>
            <PackagePlus size={15} /> Confirm receipt (API required)
          </button>
        </div>
      )}
    </section>
  )
}

export function GoodsReceivingPage() {
  const { items } = useInventory()
  const { goodsReceipts, createGoodsReceipt } = useStockTransactions()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [supplier, setSupplier] = useState('')
  const [purchaseOrderNumber, setPurchaseOrderNumber] = useState('')
  const [deliveryReference, setDeliveryReference] = useState('')
  const [dateReceived, setDateReceived] = useState(today)
  const [receivingOfficer, setReceivingOfficer] = useState('')
  const [remarks, setRemarks] = useState('')
  const [lines, setLines] = useState<ReceiptLineDraft[]>(() =>
    items[0] ? [makeLine(items[0].id)] : [],
  )
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const selectedReceipt = useMemo(
    () =>
      goodsReceipts.find((receipt) => receipt.id === selectedId) ??
      goodsReceipts[0],
    [goodsReceipts, selectedId],
  )
  const pendingCount = goodsReceipts.filter(
    (receipt) => receipt.status === 'Pending confirmation',
  ).length
  const confirmedCount = goodsReceipts.filter(
    (receipt) => receipt.status === 'Confirmed',
  ).length

  const updateLine = (
    id: string,
    field: keyof Omit<ReceiptLineDraft, 'id'>,
    value: string,
  ) => {
    setLines((current) =>
      current.map((line) => line.id === id ? { ...line, [field]: value } : line),
    )
  }

  const resetForm = () => {
    setSupplier('')
    setPurchaseOrderNumber('')
    setDeliveryReference('')
    setDateReceived(today())
    setReceivingOfficer('')
    setRemarks('')
    setLines(items[0] ? [makeLine(items[0].id)] : [])
    setError('')
  }

  const saveReceipt = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supplier.trim()) return setError('Enter the supplier name.')
    if (!deliveryReference.trim()) return setError('Enter the delivery reference.')
    if (!dateReceived) return setError('Select the date received.')
    if (!receivingOfficer.trim()) return setError('Enter the receiving officer.')
    if (lines.length === 0) return setError('Add at least one receipt line.')

    const receiptLines: GoodsReceiptLine[] = []
    for (const line of lines) {
      const item = items.find((record) => record.id === line.itemId)
      if (!item) return setError('Select a valid inventory item for every line.')
      const quantities = [
        line.quantityOrdered,
        line.quantityReceived,
        line.damagedQuantity,
        line.missingQuantity,
      ].map(Number)
      if (quantities.some((quantity) => !Number.isSafeInteger(quantity) || quantity < 0)) {
        return setError('Receipt quantities must be non-negative whole numbers.')
      }
      if (quantities[2] > quantities[1]) {
        return setError(`Damaged quantity cannot exceed received quantity for ${item.partNumber}.`)
      }
      receiptLines.push({
        id: line.id,
        itemId: item.id,
        partNumber: item.partNumber,
        description: item.description,
        unit: item.unit,
        quantityOrdered: quantities[0],
        quantityReceived: quantities[1],
        damagedQuantity: quantities[2],
        missingQuantity: quantities[3],
      })
    }

    const receipt = createGoodsReceipt({
      supplier: supplier.trim(),
      purchaseOrderNumber: purchaseOrderNumber.trim(),
      deliveryReference: deliveryReference.trim(),
      dateReceived,
      receivingOfficer: receivingOfficer.trim(),
      remarks: remarks.trim(),
      lines: receiptLines,
    })
    setSelectedId(receipt.id)
    setFormOpen(false)
    resetForm()
    setNotice(`${receipt.reference} saved as pending confirmation. No stock was changed.`)
  }

  return (
    <div className="page workflow-page stock-transaction-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>Goods receiving</h1>
          <p>Prepare Goods Received Notes and review receiving history.</p>
        </div>
        <span className="workflow-demo-label">DEMO DATA ONLY</span>
      </div>
      <PageState
        kind="error"
        title="Backend receipt confirmation is not configured"
        description="GRNs can be prepared for review, but receipts stay pending and stock is not increased until the backend API contract is connected."
      />
      {notice && <div className="workflow-notice" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting API confirmation</span>
          <strong>{pendingCount}</strong>
          <small>Pending notes do not affect stock</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Sample receiving history</span>
          <strong>{confirmedCount}</strong>
          <small>Historical examples only</small>
        </div>
      </div>

      {formOpen && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">NEW RECEIPT</span>
              <h2>Create Goods Received Note</h2>
            </div>
            <button className="icon-button" type="button" aria-label="Close GRN form" onClick={() => setFormOpen(false)}>
              <X size={17} />
            </button>
          </div>
          <form onSubmit={saveReceipt} noValidate>
            <div className="transaction-form-grid">
              <label className="workflow-field">
                <span>Supplier <b>*</b></span>
                <input value={supplier} onChange={(event) => setSupplier(event.target.value)} />
              </label>
              <label className="workflow-field">
                <span>Purchase order number</span>
                <input value={purchaseOrderNumber} onChange={(event) => setPurchaseOrderNumber(event.target.value)} />
              </label>
              <label className="workflow-field">
                <span>Delivery reference <b>*</b></span>
                <input value={deliveryReference} onChange={(event) => setDeliveryReference(event.target.value)} />
              </label>
              <label className="workflow-field">
                <span>Date received <b>*</b></span>
                <input type="date" value={dateReceived} onChange={(event) => setDateReceived(event.target.value)} />
              </label>
              <label className="workflow-field">
                <span>Receiving officer <b>*</b></span>
                <input value={receivingOfficer} onChange={(event) => setReceivingOfficer(event.target.value)} />
              </label>
            </div>
            <div className="transaction-lines-heading">
              <h3>Receipt lines <span>{lines.length} item{lines.length === 1 ? '' : 's'}</span></h3>
              <button
                className="inventory-button inventory-button--secondary"
                type="button"
                onClick={() => items[0] && setLines((current) => [...current, makeLine(items[0].id)])}
              >
                <Plus size={14} /> Add item
              </button>
            </div>
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-edit-table">
                <thead>
                  <tr>
                    <th scope="col">ITEM</th>
                    <th scope="col">ORDERED</th>
                    <th scope="col">RECEIVED</th>
                    <th scope="col">DAMAGED</th>
                    <th scope="col">MISSING</th>
                    <th scope="col"><span className="sr-only">Remove line</span></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.id}>
                      <td>
                        <label className="sr-only" htmlFor={`${line.id}-item`}>Item</label>
                        <select
                          id={`${line.id}-item`}
                          value={line.itemId}
                          onChange={(event) => updateLine(line.id, 'itemId', event.target.value)}
                        >
                          {items.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.partNumber} — {item.description}
                            </option>
                          ))}
                        </select>
                      </td>
                      {([
                        ['quantityOrdered', 'Quantity ordered'],
                        ['quantityReceived', 'Quantity received'],
                        ['damagedQuantity', 'Damaged quantity'],
                        ['missingQuantity', 'Missing quantity'],
                      ] as const).map(([field, label]) => (
                        <td key={field}>
                          <label className="sr-only" htmlFor={`${line.id}-${field}`}>{label}</label>
                          <input
                            id={`${line.id}-${field}`}
                            type="number"
                            min="0"
                            step="1"
                            inputMode="numeric"
                            value={line[field]}
                            onChange={(event) => updateLine(line.id, field, event.target.value)}
                          />
                        </td>
                      ))}
                      <td>
                        <button
                          className="icon-button"
                          type="button"
                          aria-label="Remove receipt item"
                          disabled={lines.length === 1}
                          onClick={() => setLines((current) => current.filter((entry) => entry.id !== line.id))}
                        >
                          <X size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="workflow-field transaction-remarks-field">
              <span>Remarks</span>
              <textarea rows={2} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
            </label>
            <div className="transaction-form-footer">
              <p>Saving creates a demo GRN in <strong>Pending confirmation</strong>. It will not increase stock.</p>
              <div>
                <button className="inventory-button inventory-button--secondary" type="button" onClick={() => { setFormOpen(false); setError('') }}>
                  Cancel
                </button>
                <button className="inventory-button inventory-button--primary" type="submit">
                  Save pending GRN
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
              <span className="transaction-kicker">RECEIVING HISTORY</span>
              <h2>Goods Received Notes</h2>
              <p>{goodsReceipts.length} records · sample and current-tab demo data</p>
            </div>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              onClick={() => { resetForm(); setFormOpen(true); setNotice('') }}
            >
              <Plus size={15} /> New GRN
            </button>
          </div>
          {goodsReceipts.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-register-table">
                <thead>
                  <tr>
                    <th scope="col">GRN</th>
                    <th scope="col">SUPPLIER</th>
                    <th scope="col">DATE</th>
                    <th scope="col">ITEMS</th>
                    <th scope="col">STATUS</th>
                    <th scope="col">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {goodsReceipts.map((receipt) => (
                    <tr key={receipt.id}>
                      <td><strong>{receipt.reference}</strong></td>
                      <td>{receipt.supplier}</td>
                      <td>{formatDate(receipt.dateReceived)}</td>
                      <td>{receipt.lines.length}</td>
                      <td><TransactionStatusBadge status={receipt.status} source={receipt.source} /></td>
                      <td>
                        <button className="workflow-table-action" type="button" onClick={() => setSelectedId(receipt.id)}>
                          <Eye size={14} /> View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState kind="empty" title="No GRNs yet" description="Create a goods received note to begin receiving history." />
          )}
        </section>
        {selectedReceipt ? (
          <ReceiptDetails receipt={selectedReceipt} />
        ) : (
          <section className="transaction-panel">
            <PageState kind="empty" title="Select a GRN" description="Choose a note from receiving history to view its details." />
          </section>
        )}
      </div>
    </div>
  )
}
