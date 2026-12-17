import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Eye, PackagePlus, Plus, X } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import { useInventory } from '../../context/useInventory'
import {
  getInventoryBinLocations,
  getInventoryStores,
} from '../../services/api/inventory'
import type { InventoryBinLocation } from '../../services/api/inventory'
import {
  confirmGoodsReceivedNote,
  createGoodsReceivedNote,
  getAllGoodsReceivedNotes,
  getGoodsReceivedNote,
} from '../../services/api/goodsReceiving'
import type { GoodsReceivedNoteRecord } from '../../services/api/goodsReceiving'
import {
  getAllOutstandingPurchaseOrders,
} from '../../services/api/procurement'
import type { PurchaseOrderItemRecord } from '../../services/api/procurement'

interface ReceiptLineDraft {
  quantityReceived: string
  quantityDamaged: string
  quantityMissing: string
  binLocationId: string
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${value.slice(0, 10)}T00:00:00`))
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function isNonNegativeQuantity(value: string): boolean {
  const quantity = Number(value)
  return Number.isFinite(quantity) && quantity >= 0
}

function pendingNote(note: GoodsReceivedNoteRecord): boolean {
  return note.status === 'Draft' && note.posted_at === null
}

function statusLabel(note: GoodsReceivedNoteRecord): string {
  return pendingNote(note) ? 'Pending confirmation' : 'Posted'
}

function ApiStatusBadge({ note }: { note: GoodsReceivedNoteRecord }) {
  return (
    <span
      className={`transaction-status transaction-status--${pendingNote(note) ? 'pending' : 'confirmed'}`}
    >
      {statusLabel(note)}
    </span>
  )
}

function ReceiptDetails({
  receipt,
  stores,
  unitsByItemId,
  confirming,
  onConfirm,
}: {
  receipt: GoodsReceivedNoteRecord
  stores: Array<{ id: string; code: string; name: string }>
  unitsByItemId: Map<string, string>
  confirming: boolean
  onConfirm: () => void
}) {
  const storeName =
    stores.find((store) => store.id === receipt.receiving_store_id)?.name ??
    receipt.receiving_store_id
  return (
    <section className="transaction-panel transaction-details">
      <div className="transaction-panel-heading">
        <div>
          <span className="transaction-kicker">GOODS RECEIVED NOTE</span>
          <h2>{receipt.reference}</h2>
        </div>
        <ApiStatusBadge note={receipt} />
      </div>
      <dl className="transaction-meta-grid">
        <div><dt>Purchase order</dt><dd>{receipt.purchase_order_number ?? 'Not provided'}</dd></div>
        <div><dt>Supplier</dt><dd>{receipt.supplier_name}</dd></div>
        <div><dt>Receiving store</dt><dd>{storeName}</dd></div>
        <div><dt>Delivery reference</dt><dd>{receipt.delivery_reference ?? 'Not provided'}</dd></div>
        <div><dt>Date received</dt><dd>{formatDate(receipt.received_at)}</dd></div>
        <div><dt>Receiving officer</dt><dd>{receipt.received_by_display_name}</dd></div>
        {receipt.posted_at && (
          <div><dt>Posted at</dt><dd>{formatDateTime(receipt.posted_at)}</dd></div>
        )}
      </dl>
      <div className="transaction-table-scroll">
        <table className="transaction-table">
          <thead>
            <tr>
              <th scope="col">ITEM</th>
              <th scope="col">ORDERED</th>
              <th scope="col">RECEIVED</th>
              <th scope="col">ACCEPTED</th>
              <th scope="col">DAMAGED</th>
              <th scope="col">MISSING</th>
            </tr>
          </thead>
          <tbody>
            {receipt.items.map((line) => {
              const unit = unitsByItemId.get(line.item_id) ?? ''
              return (
                <tr key={line.id}>
                  <td><strong>{line.part_number}</strong><small>{line.description}</small></td>
                  <td>{line.quantity_ordered ?? '—'} {unit}</td>
                  <td>{line.quantity_received} {unit}</td>
                  <td>{line.quantity_accepted} {unit}</td>
                  <td>{line.quantity_damaged} {unit}</td>
                  <td>{line.quantity_missing} {unit}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {receipt.remarks && (
        <p className="transaction-remarks"><strong>Remarks:</strong> {receipt.remarks}</p>
      )}
      {pendingNote(receipt) && (
        <div className="transaction-api-block">
          <strong>Stock has not changed</strong>
          <p>Only accepted quantities are added to stock when this draft GRN is posted.</p>
          <button
            className="inventory-button inventory-button--primary"
            type="button"
            disabled={confirming}
            onClick={onConfirm}
          >
            <PackagePlus size={15} />
            {confirming ? 'Posting receipt…' : 'Confirm and post receipt'}
          </button>
        </div>
      )}
    </section>
  )
}

function initialLineDraft(item: PurchaseOrderItemRecord): ReceiptLineDraft {
  return {
    quantityReceived: String(Number(item.quantity_outstanding)),
    quantityDamaged: '0',
    quantityMissing: '0',
    binLocationId: '',
  }
}

export function GoodsReceivingPage() {
  const { user } = useAuth()
  const {
    items: inventory,
    isLoading: inventoryLoading,
    error: inventoryError,
  } = useInventory()
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedOrderId, setSelectedOrderId] = useState('')
  const [selectedStoreId, setSelectedStoreId] = useState('')
  const [lineDrafts, setLineDrafts] = useState<Record<string, ReceiptLineDraft>>({})
  const [deliveryReference, setDeliveryReference] = useState('')
  const [dateReceived, setDateReceived] = useState(today)
  const [remarks, setRemarks] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [formError, setFormError] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const notesQuery = useQuery({
    queryKey: ['goods-received-notes'],
    queryFn: ({ signal }) => getAllGoodsReceivedNotes(signal),
  })
  const ordersQuery = useQuery({
    queryKey: ['purchase-orders', 'outstanding'],
    queryFn: ({ signal }) => getAllOutstandingPurchaseOrders(signal),
  })
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
  })
  const selectedOrder =
    ordersQuery.data?.find((order) => order.id === selectedOrderId) ??
    ordersQuery.data?.[0]
  const stores = storesQuery.data ?? []
  const receivingStoreId =
    stores.some((store) => store.id === selectedStoreId)
      ? selectedStoreId
      : stores[0]?.id ?? ''
  const binsQuery = useQuery({
    queryKey: ['inventory', 'bin-locations', receivingStoreId],
    queryFn: ({ signal }) =>
      getInventoryBinLocations(receivingStoreId, false, signal),
    enabled: Boolean(receivingStoreId),
  })
  const receiptLines = (selectedOrder?.items ?? []).filter(
    (line) => line.item_id !== null && Number(line.quantity_outstanding) > 0,
  )
  const selectedReceiptSummary = useMemo(
    () =>
      notesQuery.data?.find((receipt) => receipt.id === selectedId) ??
      notesQuery.data?.[0],
    [notesQuery.data, selectedId],
  )
  const receiptDetailsQuery = useQuery({
    queryKey: ['goods-received-notes', selectedReceiptSummary?.id, 'detail'],
    queryFn: ({ signal }) =>
      getGoodsReceivedNote(selectedReceiptSummary!.id, signal),
    enabled: Boolean(selectedReceiptSummary?.id),
  })
  const selectedReceipt = receiptDetailsQuery.data ?? selectedReceiptSummary
  const pendingCount = (notesQuery.data ?? []).filter(pendingNote).length
  const postedCount = (notesQuery.data ?? []).filter((note) => !pendingNote(note)).length
  const unitsByItemId = useMemo(
    () => new Map(inventory.map((item) => [item.id, item.unit])),
    [inventory],
  )

  const getLineDraft = (line: PurchaseOrderItemRecord) =>
    lineDrafts[line.id] ?? initialLineDraft(line)

  const updateLine = (
    lineId: string,
    field: keyof ReceiptLineDraft,
    value: string,
  ) => {
    const orderLine = selectedOrder?.items.find((line) => line.id === lineId)
    if (!orderLine) return
    setLineDrafts((current) => ({
      ...current,
      [lineId]: { ...getLineDraft(orderLine), [field]: value },
    }))
  }

  const resetForm = () => {
    setLineDrafts({})
    setDeliveryReference('')
    setDateReceived(today())
    setRemarks('')
    setFormError('')
    setActionError('')
  }

  const saveReceipt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedOrder) return setFormError('Select an outstanding purchase order.')
    if (!receivingStoreId) return setFormError('Select a receiving store.')
    if (!deliveryReference.trim()) return setFormError('Enter the delivery reference.')
    if (!dateReceived) return setFormError('Select the date received.')
    if (receiptLines.length === 0) {
      return setFormError('This purchase order has no outstanding stock-item lines.')
    }

    const items = []
    for (const line of receiptLines) {
      const draft = getLineDraft(line)
      if (
        !isNonNegativeQuantity(draft.quantityReceived) ||
        !isNonNegativeQuantity(draft.quantityDamaged) ||
        !isNonNegativeQuantity(draft.quantityMissing)
      ) {
        return setFormError('Received, damaged, and missing quantities must be non-negative numbers.')
      }
      const received = Number(draft.quantityReceived)
      const damaged = Number(draft.quantityDamaged)
      const missing = Number(draft.quantityMissing)
      if (damaged > received) {
        return setFormError(`Damaged quantity cannot exceed received quantity for ${line.description}.`)
      }
      if (received + missing > Number(line.quantity_outstanding)) {
        return setFormError(
          `Received and missing quantities cannot exceed the outstanding ${line.quantity_outstanding} for ${line.description}.`,
        )
      }
      items.push({
        purchase_order_item_id: line.id,
        quantity_received: received,
        quantity_damaged: damaged,
        quantity_missing: missing,
        bin_location_id: draft.binLocationId || null,
        description: line.description,
        remarks: remarks.trim() || undefined,
      })
    }

    setSubmitting(true)
    setFormError('')
    try {
      const receipt = await createGoodsReceivedNote({
        supplier_id: selectedOrder.supplier_id,
        purchase_order_id: selectedOrder.id,
        receiving_store_id: receivingStoreId,
        delivery_reference: deliveryReference.trim(),
        received_at: new Date(`${dateReceived}T00:00:00Z`).toISOString(),
        items,
        remarks: remarks.trim() || null,
      })
      await queryClient.invalidateQueries({ queryKey: ['goods-received-notes'] })
      setSelectedId(receipt.id)
      setFormOpen(false)
      resetForm()
      setNotice(`${receipt.reference} saved as a draft. Stock has not changed.`)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'The GRN could not be saved.')
    } finally {
      setSubmitting(false)
    }
  }

  const postReceipt = async (receiptId: string) => {
    setConfirmingId(receiptId)
    setActionError('')
    try {
      const receipt = await confirmGoodsReceivedNote(receiptId)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['goods-received-notes'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory'] }),
        queryClient.invalidateQueries({ queryKey: ['purchase-orders', 'outstanding'] }),
      ])
      setNotice(`${receipt.reference} posted. Accepted quantities are now in stock.`)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The GRN could not be posted.')
    } finally {
      setConfirmingId(null)
    }
  }

  const loadError =
    notesQuery.error ??
    ordersQuery.error ??
    storesQuery.error ??
    binsQuery.error ??
    inventoryError
  if (
    inventoryLoading ||
    notesQuery.isPending ||
    ordersQuery.isPending ||
    storesQuery.isPending ||
    (Boolean(receivingStoreId) && binsQuery.isPending)
  ) {
    return <PageState kind="loading" title="Loading goods receiving" />
  }
  if (loadError) {
    return (
      <PageState
        kind="error"
        title="Goods receiving data could not be loaded"
        description={loadError.message}
      />
    )
  }

  return (
    <div className="page workflow-page stock-transaction-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>Goods receiving</h1>
          <p>Receive outstanding purchase order quantities and post accepted stock.</p>
        </div>
      </div>
      {notice && <div className="workflow-notice" role="status">{notice}</div>}
      {actionError && <div className="workflow-error" role="alert">{actionError}</div>}
      {receiptDetailsQuery.error && (
        <div className="workflow-error" role="alert">
          Could not load the selected GRN details: {receiptDetailsQuery.error.message}
        </div>
      )}

      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting confirmation</span>
          <strong>{pendingCount}</strong>
          <small>Draft GRNs do not affect stock</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Posted GRNs</span>
          <strong>{postedCount}</strong>
          <small>Accepted quantities added to stock</small>
        </div>
      </div>

      {formOpen && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">NEW RECEIPT</span>
              <h2>Create Goods Received Note</h2>
            </div>
            <button
              className="icon-button"
              type="button"
              aria-label="Close GRN form"
              onClick={() => setFormOpen(false)}
            >
              <X size={17} />
            </button>
          </div>
          <form onSubmit={(event) => void saveReceipt(event)} noValidate>
            <div className="transaction-form-grid">
              <label className="workflow-field">
                <span>Outstanding purchase order <b>*</b></span>
                <select
                  value={selectedOrder?.id ?? ''}
                  onChange={(event) => {
                    setSelectedOrderId(event.target.value)
                    setLineDrafts({})
                  }}
                  required
                >
                  <option value="">Select a purchase order</option>
                  {(ordersQuery.data ?? []).map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.reference} — {order.supplier_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="workflow-field">
                <span>Supplier</span>
                <input value={selectedOrder?.supplier_name ?? ''} readOnly />
              </label>
              <label className="workflow-field">
                <span>Receiving store <b>*</b></span>
                <select
                  value={receivingStoreId}
                  onChange={(event) => {
                    setSelectedStoreId(event.target.value)
                    setLineDrafts({})
                  }}
                  required
                >
                  <option value="">Select a store</option>
                  {stores.map((store) => (
                    <option key={store.id} value={store.id}>{store.name}</option>
                  ))}
                </select>
              </label>
              <label className="workflow-field">
                <span>Delivery reference <b>*</b></span>
                <input
                  value={deliveryReference}
                  onChange={(event) => setDeliveryReference(event.target.value)}
                  maxLength={150}
                  required
                />
              </label>
              <label className="workflow-field">
                <span>Date received <b>*</b></span>
                <input
                  type="date"
                  value={dateReceived}
                  onChange={(event) => setDateReceived(event.target.value)}
                  required
                />
              </label>
              <label className="workflow-field">
                <span>Receiving officer</span>
                <input value={user?.display_name ?? ''} readOnly />
              </label>
            </div>

            <div className="transaction-lines-heading">
              <h3>Purchase order lines <span>{receiptLines.length} outstanding</span></h3>
            </div>
            {selectedOrder?.items.some((line) => line.item_id === null) && (
              <p className="inventory-field__help">
                This order includes non-stock lines; those lines are not included in the inventory GRN.
              </p>
            )}
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-edit-table">
                <thead>
                  <tr>
                    <th scope="col">ITEM</th>
                    <th scope="col">ORDERED</th>
                    <th scope="col">OUTSTANDING</th>
                    <th scope="col">RECEIVED</th>
                    <th scope="col">DAMAGED</th>
                    <th scope="col">MISSING</th>
                    <th scope="col">BIN</th>
                  </tr>
                </thead>
                <tbody>
                  {receiptLines.map((line) => {
                    const draft = getLineDraft(line)
                    const unit = inventory.find((item) => item.id === line.item_id)?.unit ?? ''
                    return (
                      <tr key={line.id}>
                        <td>
                          <strong>{inventory.find((item) => item.id === line.item_id)?.partNumber ?? line.description}</strong>
                          <small>{line.description}</small>
                        </td>
                        <td>{line.quantity_ordered} {unit}</td>
                        <td>{line.quantity_outstanding} {unit}</td>
                        {([
                          ['quantityReceived', 'Quantity received'],
                          ['quantityDamaged', 'Damaged quantity'],
                          ['quantityMissing', 'Missing quantity'],
                        ] as const).map(([field, label]) => (
                          <td key={field}>
                            <label className="sr-only" htmlFor={`${line.id}-${field}`}>{label}</label>
                            <input
                              id={`${line.id}-${field}`}
                              type="number"
                              min="0"
                              step="0.000001"
                              inputMode="decimal"
                              value={draft[field]}
                              onChange={(event) => updateLine(line.id, field, event.target.value)}
                            />
                          </td>
                        ))}
                        <td>
                          <label className="sr-only" htmlFor={`${line.id}-bin`}>Bin location</label>
                          <select
                            id={`${line.id}-bin`}
                            value={draft.binLocationId}
                            onChange={(event) => updateLine(line.id, 'binLocationId', event.target.value)}
                          >
                            <option value="">No bin</option>
                            {(binsQuery.data ?? []).map((bin: InventoryBinLocation) => (
                              <option key={bin.id} value={bin.id}>
                                {bin.code}{bin.name ? ` — ${bin.name}` : ''}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                  {receiptLines.length === 0 && (
                    <tr><td className="requisition-table__empty" colSpan={7}>Select a purchase order with outstanding stock lines.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <label className="workflow-field transaction-remarks-field">
              <span>Remarks</span>
              <textarea rows={2} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
            </label>
            {formError && <div className="workflow-error" role="alert">{formError}</div>}
            <div className="transaction-form-footer">
              <p>Saving creates a draft GRN. Stock changes only after you confirm and post it.</p>
              <div>
                <button
                  className="inventory-button inventory-button--secondary"
                  type="button"
                  onClick={() => { setFormOpen(false); setFormError('') }}
                >
                  Cancel
                </button>
                <button
                  className="inventory-button inventory-button--primary"
                  type="submit"
                  disabled={submitting}
                >
                  <PackagePlus size={15} /> {submitting ? 'Saving…' : 'Save draft GRN'}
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
              <p>{notesQuery.data?.length ?? 0} backend records</p>
            </div>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              disabled={(ordersQuery.data ?? []).length === 0}
              onClick={() => {
                resetForm()
                setFormOpen(true)
                setNotice('')
              }}
            >
              <Plus size={15} /> New GRN
            </button>
          </div>
          {(notesQuery.data ?? []).length > 0 ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-register-table">
                <thead>
                  <tr>
                    <th scope="col">GRN</th>
                    <th scope="col">PURCHASE ORDER</th>
                    <th scope="col">DATE</th>
                    <th scope="col">ITEMS</th>
                    <th scope="col">STATUS</th>
                    <th scope="col">ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {(notesQuery.data ?? []).map((receipt) => (
                    <tr key={receipt.id}>
                      <td><strong>{receipt.reference}</strong></td>
                      <td>{receipt.purchase_order_number ?? '—'}</td>
                      <td>{formatDate(receipt.received_at)}</td>
                      <td>{receipt.items.length}</td>
                      <td><ApiStatusBadge note={receipt} /></td>
                      <td>
                        <button
                          className="workflow-table-action"
                          type="button"
                          onClick={() => setSelectedId(receipt.id)}
                        >
                          <Eye size={14} /> View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState
              kind="empty"
              title="No GRNs yet"
              description="Create a goods received note from an outstanding purchase order."
            />
          )}
        </section>
        {selectedReceipt ? (
          <ReceiptDetails
            receipt={selectedReceipt}
            stores={stores}
            unitsByItemId={unitsByItemId}
            confirming={confirmingId === selectedReceipt.id}
            onConfirm={() => void postReceipt(selectedReceipt.id)}
          />
        ) : (
          <section className="transaction-panel">
            <PageState kind="empty" title="Select a GRN" description="Choose a backend note from receiving history to view its details." />
          </section>
        )}
      </div>
    </div>
  )
}
