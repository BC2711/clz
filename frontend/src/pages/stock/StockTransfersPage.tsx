import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, Eye, Plus, X } from 'lucide-react'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { TransactionStatusBadge } from '../../components/transactions/TransactionStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import {
  getInventoryBinLocations,
  getInventoryStores,
} from '../../services/api/inventory'
import {
  confirmStockTransfer,
  createStockTransfer,
  getAllStockTransfers,
} from '../../services/api/stockOperations'

function locationKey(storeId: string, binId: string | null): string {
  return `${storeId}|${binId ?? ''}`
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function StockTransfersPage() {
  const queryClient = useQueryClient()
  const { items } = useInventory()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [itemId, setItemId] = useState('')
  const [sourceKey, setSourceKey] = useState('')
  const [destinationStoreId, setDestinationStoreId] = useState('')
  const [destinationBinId, setDestinationBinId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const transfersQuery = useQuery({
    queryKey: ['stock-transfers'],
    queryFn: ({ signal }) => getAllStockTransfers(signal),
  })
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
  })
  const binsQuery = useQuery({
    queryKey: ['inventory', 'store-bin-locations', storesQuery.data?.map((store) => store.id)],
    queryFn: async ({ signal }) => {
      const storeBins = await Promise.all(
        (storesQuery.data ?? []).map(async (store) => ({
          storeId: store.id,
          bins: await getInventoryBinLocations(store.id, false, signal),
        })),
      )
      return storeBins.flatMap((entry) => entry.bins.map((bin) => ({ ...bin, storeId: entry.storeId })))
    },
    enabled: Boolean(storesQuery.data?.length),
  })
  const createMutation = useMutation({
    mutationFn: createStockTransfer,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['stock-transfers'] })
      setSelectedId(created.id)
      setFormOpen(false)
      setError('')
      setNotice(`${created.reference} saved as a draft transfer.`)
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const confirmMutation = useMutation({
    mutationFn: confirmStockTransfer,
    onSuccess: async (confirmed) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['stock-transfers'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', 'all'] }),
      ])
      setSelectedId(confirmed.id)
      setNotice(`${confirmed.reference} confirmed and posted to stock.`)
      setError('')
      setConfirmId(null)
    },
    onError: (cause: Error) => {
      setError(cause.message)
      setNotice('')
      setConfirmId(null)
    },
  })

  const transfers = transfersQuery.data ?? []
  const stores = storesQuery.data ?? []
  const bins = binsQuery.data ?? []
  const selectedItem = items.find((item) => item.id === itemId)
  const sourceLocations = selectedItem?.locations?.filter((location) => location.quantity > 0) ?? []
  const selectedSource = sourceLocations.find(
    (location) => locationKey(location.storeId, location.binLocationId) === sourceKey,
  )
  const destinationBins = bins.filter((bin) => bin.storeId === destinationStoreId)
  const selectedTransfer =
    transfers.find((record) => record.id === selectedId) ?? transfers[0]
  const pendingConfirmation = transfers.find((record) => record.id === confirmId)
  const pendingCount = transfers.filter((record) => record.status === 'Draft').length
  const confirmedCount = transfers.filter((record) => record.status === 'Confirmed').length
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const storeById = useMemo(
    () => new Map((storesQuery.data ?? []).map((store) => [store.id, store])),
    [storesQuery.data],
  )
  const binById = useMemo(
    () => new Map((binsQuery.data ?? []).map((bin) => [bin.id, bin])),
    [binsQuery.data],
  )
  const isLoading = transfersQuery.isLoading || storesQuery.isLoading || binsQuery.isLoading
  const loadError = transfersQuery.error ?? storesQuery.error ?? binsQuery.error

  function displayLocation(storeId: string, binId: string | null): string {
    const store = storeById.get(storeId)
    const bin = binId ? binById.get(binId) : undefined
    return [store?.name ?? storeId, bin?.code].filter(Boolean).join(' · ')
  }

  const saveTransfer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    const parsedQuantity = Number(quantity)
    if (!selectedItem) return setError('Select a valid inventory item.')
    if (!selectedSource) return setError('Select a source location with available stock.')
    if (!destinationStoreId) return setError('Select a destination store.')
    if (
      selectedSource.storeId === destinationStoreId &&
      selectedSource.binLocationId === (destinationBinId || null)
    ) {
      return setError('Source and destination locations must be different.')
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      return setError('Enter a positive quantity to transfer.')
    }
    if (parsedQuantity > selectedSource.quantity) {
      return setError(`Only ${selectedSource.quantity} is available at the selected source location.`)
    }

    createMutation.mutate({
      remarks: remarks.trim() || null,
      items: [
        {
          item_id: selectedItem.id,
          from_store_id: selectedSource.storeId,
          from_bin_location_id: selectedSource.binLocationId,
          to_store_id: destinationStoreId,
          to_bin_location_id: destinationBinId || null,
          quantity_transferred: parsedQuantity,
        },
      ],
    })
  }

  if (isLoading) {
    return <div className="page workflow-page"><PageState kind="loading" /></div>
  }
  if (loadError) {
    return (
      <div className="page workflow-page">
        <PageState kind="error" title="Could not load stock transfers" description={loadError.message} />
      </div>
    )
  }

  return (
    <div className="page workflow-page stock-transaction-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>Stock transfers</h1>
          <p>Prepare transfers between stores and bin locations, then post completed movements.</p>
        </div>
      </div>
      {notice && <div className="workflow-notice" role="status">{notice}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <div className="workflow-metric-grid workflow-metric-grid--two">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Pending confirmation</span>
          <strong>{pendingCount}</strong>
          <small>Draft transfers not yet posted</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Posted transfers</span>
          <strong>{confirmedCount}</strong>
          <small>Completed movements in the stock ledger</small>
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
              <span>Item <b>*</b></span>
              <select
                value={itemId}
                onChange={(event) => {
                  setItemId(event.target.value)
                  setSourceKey('')
                }}
              >
                <option value="">Select inventory item</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>{item.partNumber} — {item.description}</option>
                ))}
              </select>
            </label>
            <label className="workflow-field">
              <span>Source location <b>*</b></span>
              <select value={sourceKey} onChange={(event) => setSourceKey(event.target.value)} disabled={!selectedItem}>
                <option value="">Select source location</option>
                {sourceLocations.map((location) => (
                  <option key={locationKey(location.storeId, location.binLocationId)} value={locationKey(location.storeId, location.binLocationId)}>
                    {location.storeName}{location.binLocationCode ? ` · ${location.binLocationCode}` : ''} ({location.quantity} available)
                  </option>
                ))}
              </select>
            </label>
            <label className="workflow-field">
              <span>Destination store <b>*</b></span>
              <select
                value={destinationStoreId}
                onChange={(event) => {
                  setDestinationStoreId(event.target.value)
                  setDestinationBinId('')
                }}
              >
                <option value="">Select destination store</option>
                {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
              </select>
            </label>
            <label className="workflow-field">
              <span>Destination bin</span>
              <select value={destinationBinId} onChange={(event) => setDestinationBinId(event.target.value)} disabled={!destinationStoreId}>
                <option value="">No bin selected</option>
                {destinationBins.map((bin) => <option key={bin.id} value={bin.id}>{bin.code}</option>)}
              </select>
            </label>
            <label className="workflow-field">
              <span>Quantity <b>*</b></span>
              <input type="number" min="0.000001" step="any" inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            </label>
            <label className="workflow-field transaction-full-width">
              <span>Remarks</span>
              <textarea rows={2} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
            </label>
            <div className="transaction-form-footer transaction-full-width">
              <p>Transfers are saved as drafts and affect stock balances only after confirmation.</p>
              <div>
                <button className="inventory-button inventory-button--secondary" type="button" onClick={() => { setFormOpen(false); setError('') }}>
                  Cancel
                </button>
                <button className="inventory-button inventory-button--primary" type="submit" disabled={createMutation.isPending}>
                  <ArrowLeftRight size={14} /> {createMutation.isPending ? 'Saving…' : 'Save pending transfer'}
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
              <p>{transfers.length} records</p>
            </div>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              onClick={() => { setFormOpen(true); setError(''); setNotice('') }}
            >
              <Plus size={15} /> New transfer
            </button>
          </div>
          {transfers.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table transaction-register-table">
                <thead>
                  <tr><th>REFERENCE</th><th>SOURCE</th><th>DESTINATION</th><th>ITEMS</th><th>STATUS</th><th>ACTION</th></tr>
                </thead>
                <tbody>
                  {transfers.map((record) => (
                    <tr key={record.id}>
                      <td><strong>{record.reference}</strong></td>
                      <td>{record.items[0] ? displayLocation(record.items[0].from_store_id, record.items[0].from_bin_location_id) : '—'}</td>
                      <td>{record.items[0] ? displayLocation(record.items[0].to_store_id, record.items[0].to_bin_location_id) : '—'}</td>
                      <td>{record.items.length}</td>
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
            <PageState kind="empty" title="No transfer records" description="Prepare a transfer to start the location history." />
          )}
        </section>
        {selectedTransfer ? (
          <section className="transaction-panel transaction-details">
            <div className="transaction-panel-heading">
              <div>
                <span className="transaction-kicker">STOCK TRANSFER</span>
                <h2>{selectedTransfer.reference}</h2>
              </div>
              <TransactionStatusBadge status={selectedTransfer.status === 'Confirmed' ? 'Confirmed' : 'Pending confirmation'} source="api" />
            </div>
            <dl className="transaction-meta-grid">
              <div><dt>Transfer date</dt><dd>{formatDate(selectedTransfer.transfer_date)}</dd></div>
              <div><dt>Requested by</dt><dd>{selectedTransfer.requested_by_id}</dd></div>
            </dl>
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead><tr><th>ITEM</th><th>SOURCE</th><th>DESTINATION</th><th>QUANTITY</th></tr></thead>
                <tbody>
                  {selectedTransfer.items.map((line) => {
                    const item = itemById.get(line.item_id)
                    return (
                      <tr key={line.id}>
                        <td>{item?.partNumber ?? line.item_id} · {item?.description ?? 'Inventory item'}</td>
                        <td>{displayLocation(line.from_store_id, line.from_bin_location_id)}</td>
                        <td>{displayLocation(line.to_store_id, line.to_bin_location_id)}</td>
                        <td>{String(line.quantity_transferred)} {item?.unit ?? ''}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {selectedTransfer.remarks && <p className="transaction-remarks"><strong>Remarks:</strong> {selectedTransfer.remarks}</p>}
            {selectedTransfer.status === 'Draft' && (
              <div className="transaction-confirm-row">
                <span>Confirm only after the physical transfer is completed.</span>
                <button className="inventory-button inventory-button--primary" type="button" onClick={() => setConfirmId(selectedTransfer.id)}>
                  Confirm transfer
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
          title="Confirm this stock transfer?"
          description="This posts the transfer and updates both source and destination stock balances."
          confirmLabel={confirmMutation.isPending ? 'Confirming…' : 'Confirm and post transfer'}
          onConfirm={() => confirmMutation.mutate(pendingConfirmation.id)}
          onCancel={() => setConfirmId(null)}
        />
      )}
    </div>
  )
}
