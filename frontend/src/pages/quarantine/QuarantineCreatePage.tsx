import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import {
  getInventoryBinLocations,
  getInventoryStores,
} from '../../services/api/inventory'
import {
  createQuarantineRecord,
  type QuarantineRecord,
} from '../../services/api/stockOperations'

const reasons: QuarantineRecord['reason_type'][] = [
  'Expired',
  'Damaged',
  'Obsolete',
  'Unwanted',
]

function sourceKey(storeId: string, binId: string | null): string {
  return `${storeId}|${binId ?? ''}`
}

export function QuarantineCreatePage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { items } = useInventory()
  const [itemId, setItemId] = useState('')
  const [sourceKeyValue, setSourceKeyValue] = useState('')
  const [quarantineStoreId, setQuarantineStoreId] = useState('')
  const [quarantineBinId, setQuarantineBinId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [reasonType, setReasonType] = useState<QuarantineRecord['reason_type']>('Damaged')
  const [reason, setReason] = useState('')
  const [condition, setCondition] = useState('')
  const [error, setError] = useState('')

  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
  })
  const binsQuery = useQuery({
    queryKey: ['inventory', 'store-bin-locations', storesQuery.data?.map((store) => store.id)],
    queryFn: async ({ signal }) => {
      const entries = await Promise.all(
        (storesQuery.data ?? []).map(async (store) => ({
          storeId: store.id,
          bins: await getInventoryBinLocations(store.id, false, signal),
        })),
      )
      return entries.flatMap((entry) => entry.bins.map((bin) => ({ ...bin, storeId: entry.storeId })))
    },
    enabled: Boolean(storesQuery.data?.length),
  })
  const createMutation = useMutation({
    mutationFn: createQuarantineRecord,
    onSuccess: async (created) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['quarantine-records'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', 'all'] }),
      ])
      navigate(`/quarantine-disposal/${created.id}`, {
        state: { message: 'Stock was transferred to the quarantine location and recorded.' },
      })
    },
    onError: (cause: Error) => setError(cause.message),
  })

  const stores = storesQuery.data ?? []
  const bins = binsQuery.data ?? []
  const selectedItem = items.find((item) => item.id === itemId)
  const sourceLocations = selectedItem?.locations?.filter((location) => location.quantity > 0) ?? []
  const selectedSource = sourceLocations.find(
    (location) => sourceKey(location.storeId, location.binLocationId) === sourceKeyValue,
  )
  const quarantineBins = bins.filter((bin) => bin.storeId === quarantineStoreId && bin.is_quarantine)
  const isLoading = storesQuery.isLoading || binsQuery.isLoading
  const loadError = storesQuery.error ?? binsQuery.error

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    const parsedQuantity = Number(quantity)
    if (!selectedItem || !selectedSource) {
      setError('Select an item with a source location that has available stock.')
      return
    }
    if (!quarantineStoreId || !quarantineBinId) {
      setError('Select an active quarantine store and bin.')
      return
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      setError('Enter a positive quantity to quarantine.')
      return
    }
    if (parsedQuantity > selectedSource.quantity) {
      setError(`Only ${selectedSource.quantity} is available at the selected source location.`)
      return
    }
    if (!reason.trim()) {
      setError('Enter the reason for quarantine.')
      return
    }

    createMutation.mutate({
      item_id: selectedItem.id,
      source_store_id: selectedSource.storeId,
      source_bin_location_id: selectedSource.binLocationId,
      quarantine_store_id: quarantineStoreId,
      quarantine_bin_location_id: quarantineBinId,
      quantity_quarantined: parsedQuantity,
      reason_type: reasonType,
      reason: reason.trim(),
      condition: condition.trim() || null,
    })
  }

  if (isLoading) {
    return <div className="page workflow-page"><PageState kind="loading" /></div>
  }
  if (loadError) {
    return (
      <div className="page workflow-page">
        <PageState kind="error" title="Could not load quarantine locations" description={loadError.message} />
      </div>
    )
  }

  return (
    <div className="page workflow-page quarantine-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">QUARANTINE · IDENTIFICATION</div>
          <h1>Transfer stock to quarantine</h1>
          <p>Creating this record immediately moves the specified quantity to the selected quarantine bin.</p>
        </div>
        <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal">
          <ArrowLeft size={15} /> Back to register
        </Link>
      </div>
      <form className="transaction-panel quarantine-form" onSubmit={submit}>
        {error && <div className="workflow-error" role="alert">{error}</div>}
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">QUARANTINE TRANSFER</span>
            <h2>Item, condition, and location</h2>
          </div>
        </div>
        <div className="transaction-form-grid quarantine-form-grid">
          <label className="workflow-field">
            <span>Item <b>*</b></span>
            <select required value={itemId} onChange={(event) => { setItemId(event.target.value); setSourceKeyValue('') }}>
              <option value="">Select inventory item</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.partNumber} — {item.description}
                </option>
              ))}
            </select>
          </label>
          <label className="workflow-field">
            <span>Source location <b>*</b></span>
            <select required value={sourceKeyValue} onChange={(event) => setSourceKeyValue(event.target.value)} disabled={!selectedItem}>
              <option value="">Select source location</option>
              {sourceLocations.map((location) => (
                <option key={sourceKey(location.storeId, location.binLocationId)} value={sourceKey(location.storeId, location.binLocationId)}>
                  {location.storeName}{location.binLocationCode ? ` · ${location.binLocationCode}` : ''} ({location.quantity} available)
                </option>
              ))}
            </select>
          </label>
          <label className="workflow-field">
            <span>Quantity to quarantine <b>*</b></span>
            <input required type="number" min="0.000001" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
          </label>
          <label className="workflow-field">
            <span>Reason type <b>*</b></span>
            <select value={reasonType} onChange={(event) => setReasonType(event.target.value as QuarantineRecord['reason_type'])}>
              {reasons.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="workflow-field">
            <span>Quarantine store <b>*</b></span>
            <select value={quarantineStoreId} onChange={(event) => { setQuarantineStoreId(event.target.value); setQuarantineBinId('') }}>
              <option value="">Select quarantine store</option>
              {stores.filter((store) => bins.some((bin) => bin.storeId === store.id && bin.is_quarantine)).map((store) => (
                <option key={store.id} value={store.id}>{store.name}</option>
              ))}
            </select>
          </label>
          <label className="workflow-field">
            <span>Quarantine bin <b>*</b></span>
            <select value={quarantineBinId} onChange={(event) => setQuarantineBinId(event.target.value)} disabled={!quarantineStoreId}>
              <option value="">Select quarantine bin</option>
              {quarantineBins.map((bin) => <option key={bin.id} value={bin.id}>{bin.code}</option>)}
            </select>
          </label>
          <label className="workflow-field">
            <span>Condition notes</span>
            <input value={condition} onChange={(event) => setCondition(event.target.value)} placeholder="Optional observed condition" />
          </label>
          <label className="workflow-field quarantine-form-grid__wide">
            <span>Reason for quarantine <b>*</b></span>
            <textarea required value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
        </div>
        {selectedItem && selectedSource && (
          <div className="workflow-notice quarantine-source-note">
            Source: {selectedSource.storeName} · {selectedSource.binLocationCode ?? 'No bin'} · {selectedSource.quantity} {selectedItem.unit} available.
          </div>
        )}
        <div className="requisition-form-footer">
          <span>Stock balance changes when the record is created.</span>
          <div>
            <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal">Cancel</Link>
            <button className="inventory-button inventory-button--primary" type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Transferring…' : 'Transfer to quarantine'} <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
