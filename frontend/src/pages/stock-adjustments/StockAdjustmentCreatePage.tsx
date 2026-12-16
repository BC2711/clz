import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockAdjustments } from '../../context/useStockAdjustments'
import {
  getInventoryBinLocations,
  getInventoryStores,
} from '../../services/api/inventory'

export function StockAdjustmentCreatePage() {
  const navigate = useNavigate()
  const {
    items,
    isLoading: inventoryLoading,
    error: inventoryError,
  } = useInventory()
  const { createAdjustment } = useStockAdjustments()
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
  })
  const [selectedItemId, setSelectedItemId] = useState('')
  const [selectedStoreId, setSelectedStoreId] = useState('')
  const [selectedBinId, setSelectedBinId] = useState('')
  const [proposedBalance, setProposedBalance] = useState('')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [supportingDocument, setSupportingDocument] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const item =
    items.find((record) => record.id === selectedItemId) ?? items[0]
  const stores = storesQuery.data ?? []
  const store =
    stores.find((record) => record.id === selectedStoreId) ?? stores[0]
  const binsQuery = useQuery({
    queryKey: ['inventory', 'bin-locations', store?.id],
    queryFn: ({ signal }) => getInventoryBinLocations(store!.id, false, signal),
    enabled: Boolean(store?.id),
  })
  const bins = binsQuery.data ?? []
  const selectedBin =
    bins.find((bin) => bin.id === selectedBinId) ?? null
  const previousBalance =
    item?.locations?.find(
      (location) =>
        location.storeId === store?.id &&
        location.binLocationId === selectedBin?.id,
    )?.quantity ?? 0

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (!item) return setError('Select an inventory item.')
    if (!store) return setError('Select a store.')
    if (!proposedBalance.trim()) return setError('Enter the proposed new balance.')
    const newBalance = Number(proposedBalance)
    if (!Number.isFinite(newBalance) || newBalance < 0) {
      return setError('The proposed balance must be a non-negative number.')
    }
    if (newBalance === previousBalance) {
      return setError('The proposed balance must differ from the current balance at this location.')
    }
    if (!reason.trim()) return setError('Enter the reason for this adjustment.')

    setSaving(true)
    try {
      const adjustment = await createAdjustment({
        item_id: item.id,
        store_id: store.id,
        bin_location_id: selectedBin?.id ?? null,
        proposed_balance: newBalance,
        reason: reason.trim(),
        notes: notes.trim() || null,
        supporting_document: supportingDocument.trim() || null,
      })
      navigate('/stock-adjustments', {
        state: {
          message: `${adjustment.reference} submitted for authorised approval. Stock has not changed.`,
        },
      })
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'The stock adjustment could not be submitted.',
      )
    } finally {
      setSaving(false)
    }
  }

  const loadError = inventoryError ?? storesQuery.error ?? binsQuery.error
  if (inventoryLoading || storesQuery.isPending || (store && binsQuery.isPending)) {
    return <PageState kind="loading" title="Loading adjustment setup data" />
  }
  if (loadError) {
    return (
      <PageState
        kind="error"
        title="Adjustment setup data could not be loaded"
        description={loadError.message}
      />
    )
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · PREPARATION</div>
          <h1>Prepare adjustment request</h1>
          <p>Submit a proposed balance change for backend-authorised review.</p>
        </div>
      </div>
      <PageState
        kind="success"
        title="Submission does not change stock"
        description="A separate authorised user must approve the request, and an adjustment manager must explicitly post it to the stock ledger."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {items.length === 0 || stores.length === 0 ? (
        <section className="transaction-panel">
          <PageState
            kind="error"
            title="Inventory or store data is unavailable"
            description="An active inventory item and store are required to prepare an adjustment."
          />
          <Link className="inventory-button inventory-button--secondary" to="/stock-adjustments">
            <ArrowLeft size={15} /> Back to adjustments
          </Link>
        </section>
      ) : (
        <form
          className="transaction-panel stock-adjustment-form-panel"
          onSubmit={(event) => void save(event)}
          noValidate
        >
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">REQUEST DETAILS</span>
              <h2>Proposed stock balance</h2>
            </div>
          </div>
          <div className="transaction-form-grid">
            <label className="workflow-field">
              <span>Item <b>*</b></span>
              <select
                value={item?.id ?? ''}
                onChange={(event) => {
                  setSelectedItemId(event.target.value)
                  setProposedBalance('')
                }}
              >
                {items.map((record) => (
                  <option key={record.id} value={record.id}>
                    {record.partNumber} — {record.description}
                  </option>
                ))}
              </select>
            </label>
            <label className="workflow-field">
              <span>Store <b>*</b></span>
              <select
                value={store?.id ?? ''}
                onChange={(event) => {
                  setSelectedStoreId(event.target.value)
                  setSelectedBinId('')
                  setProposedBalance('')
                }}
              >
                {stores.map((record) => (
                  <option key={record.id} value={record.id}>{record.name}</option>
                ))}
              </select>
            </label>
            <label className="workflow-field">
              <span>Bin location</span>
              <select
                value={selectedBin?.id ?? ''}
                onChange={(event) => {
                  setSelectedBinId(event.target.value)
                  setProposedBalance('')
                }}
              >
                <option value="">No bin</option>
                {bins.map((bin) => (
                  <option key={bin.id} value={bin.id}>
                    {bin.code}{bin.name ? ` — ${bin.name}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="workflow-field">
              <span>Current balance at location</span>
              <input value={previousBalance} readOnly aria-readonly="true" />
            </label>
            <label className="workflow-field">
              <span>Proposed new balance <b>*</b></span>
              <input
                type="number"
                min="0"
                step="0.000001"
                inputMode="decimal"
                value={proposedBalance}
                onChange={(event) => setProposedBalance(event.target.value)}
                placeholder="Enter proposed quantity"
              />
            </label>
            <label className="workflow-field">
              <span>Reason <b>*</b></span>
              <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Supporting remarks</span>
              <textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Supporting document reference</span>
              <input
                value={supportingDocument}
                onChange={(event) => setSupportingDocument(event.target.value)}
                maxLength={2000}
                placeholder="Optional reference or URL"
              />
            </label>
          </div>
          <div className="stocktake-variance-note">
            <strong>Current quantity: {previousBalance} · Proposed quantity: {proposedBalance || '—'}</strong>
            <span>After approval, posting checks the balance has not changed and records the adjustment in the permanent stock ledger.</span>
          </div>
          <div className="transaction-form-footer">
            <p>The authenticated user and timestamp are recorded by the backend.</p>
            <div>
              <Link className="inventory-button inventory-button--secondary" to="/stock-adjustments">Cancel</Link>
              <button
                className="inventory-button inventory-button--primary"
                type="submit"
                disabled={saving}
              >
                {saving ? 'Submitting…' : 'Submit for approval'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
