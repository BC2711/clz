import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'
import { getDepartment } from '../../services/api/departments'
import { getInventoryItem, getInventoryItems } from '../../services/api/inventory'

interface DraftLine {
  key: string
  itemId: string
  description: string
  quantity: string
  estimate: string
}

export function PurchaseRequestCreatePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { user } = useAuth()
  const { hasPermission } = usePermissions()
  const { items, isLoading: inventoryLoading, error: inventoryError } = useInventory()
  const { createPurchaseRequest } = useProcurement()
  const departmentIds = user?.department_ids ?? []
  const departmentsQuery = useQueries({
    queries: departmentIds.map((id) => ({
      queryKey: ['departments', id],
      queryFn: ({ signal }: { signal: AbortSignal }) => getDepartment(id, signal),
    })),
  })
  const departments = departmentsQuery.flatMap((query) => query.data ? [query.data] : [])
  const [departmentId, setDepartmentId] = useState(departmentIds[0] ?? '')
  const [notes, setNotes] = useState('')
  const [itemSearch, setItemSearch] = useState('')
  const [selectedItems, setSelectedItems] = useState<Record<string, { id: string; part_number: string; name: string }>>({})
  const linkedItemId = searchParams.get('itemId') ?? ''
  const linkedItem = useQuery({
    queryKey: ['inventory', 'purchase-request-item', linkedItemId],
    queryFn: ({ signal }) => getInventoryItem(linkedItemId, signal),
    enabled: !!linkedItemId && hasPermission('purchase_requests:manage'),
  })
  const itemSearchQuery = useQuery({
    queryKey: ['inventory', 'purchase-request-search', itemSearch.trim()],
    queryFn: ({ signal }) => getInventoryItems({ search: itemSearch.trim(), limit: 50 }, signal),
    enabled: !!itemSearch.trim() && hasPermission('purchase_requests:manage'),
  })
  const [lines, setLines] = useState<DraftLine[]>([
    {
      key: 'request-line-1',
      itemId: searchParams.get('itemId') ?? '',
      description: '',
      quantity: '1',
      estimate: '',
    },
  ])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const itemOptions = new Map([
    ...items.map((item) => [item.id, { id: item.id, part_number: item.partNumber, name: item.description }] as const),
    ...Object.values(selectedItems).map((item) => [item.id, item] as const),
    ...(linkedItem.data ? [[linkedItem.data.id, linkedItem.data] as const] : []),
    ...(itemSearchQuery.data?.items ?? []).map((item) => [item.id, item] as const),
  ])

  const updateLine = (key: string, change: Partial<DraftLine>) => {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...change } : line))
  }
  const saveDraft = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (!hasPermission('purchase_requests:manage')) {
      setError('Your account cannot create purchasing expenditure requests.')
      return
    }
    if (!lines.length) return setError('Add at least one request line.')
    const invalid = lines.find((line) =>
      (!line.itemId && !line.description.trim()) ||
      !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0 ||
      (line.estimate.trim() !== '' && (!Number.isFinite(Number(line.estimate)) || Number(line.estimate) < 0)),
    )
    if (invalid) {
      setError('Each request line needs an inventory item or description, positive quantity, and valid optional estimate.')
      return
    }
    setSaving(true)
    try {
      const request = await createPurchaseRequest({
        department_id: departmentId || null,
        notes: notes.trim() || null,
        items: lines.map((line) => ({
          item_id: line.itemId || null,
          description: line.description.trim() || null,
          quantity_requested: Number(line.quantity),
          estimated_unit_price: line.estimate.trim() ? Number(line.estimate) : null,
          currency_code: line.estimate.trim() ? 'ZMW' : null,
          notes: null,
        })),
      })
      navigate(`/purchase-requests/${request.id}`)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The purchase request could not be created.')
    } finally {
      setSaving(false)
    }
  }

  if (!hasPermission('purchase_requests:manage')) {
    return <PageState kind="error" title="Purchase request permission required" />
  }
  if (inventoryLoading || departmentsQuery.some((query) => query.isPending)) {
    return <PageState kind="loading" title="Loading purchase request setup" />
  }
  if (inventoryError || linkedItem.error || departmentsQuery.some((query) => query.error)) {
    const loadError = inventoryError ?? linkedItem.error ?? departmentsQuery.find((query) => query.error)?.error
    return <PageState kind="error" title="Purchase request setup could not be loaded" description={loadError instanceof Error ? loadError.message : 'Please try again.'} />
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div><div className="eyebrow">PROCUREMENT · EXPENDITURE REQUEST</div><h1>New purchase request</h1><p>Create an itemised purchasing request for a separate Finance expenditure decision.</p></div>
      </div>
      <PageState kind="success" title="Draft only until submitted" description="Saving creates a backend draft. Submitting sends it to Finance; no stock is reserved or deducted." />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <form className="transaction-panel" onSubmit={(event) => void saveDraft(event)}>
        <div className="transaction-panel-heading"><div><span className="transaction-kicker">REQUEST DETAILS</span><h2>{user?.display_name ?? 'Authenticated requester'}</h2></div></div>
        <div className="transaction-form-grid">
          <label className="workflow-field"><span>Department</span>
            <select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
              <option value="">Not specified</option>
              {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select>
          </label>
          <label className="workflow-field"><span>Business need / justification</span><textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
        </div>
        <div className="purchase-request-lines-heading">
          <div><span className="transaction-kicker">REQUEST LINES</span><h3>Items and estimates</h3></div>
          <button className="inventory-button inventory-button--secondary" type="button" onClick={() => setLines((current) => [...current, { key: `line-${Date.now()}`, itemId: '', description: '', quantity: '1', estimate: '' }])}><Plus size={14} /> Add item</button>
        </div>
        <label className="workflow-field"><span>Search inventory items</span><input type="search" value={itemSearch} onChange={(event) => setItemSearch(event.target.value)} placeholder="Search by item code or name" /></label>
        {itemSearchQuery.isFetching && <p>Searching inventory…</p>}
        {itemSearchQuery.error && <div className="workflow-error" role="alert">{itemSearchQuery.error.message}</div>}
        {itemSearch.trim() && itemSearchQuery.data && itemSearchQuery.data.total > 50 && <p>Showing the first 50 results. Refine your search to find other items.</p>}
        <div className="transaction-table-scroll">
          <table className="transaction-table purchase-request-lines-table">
            <thead><tr><th>INVENTORY ITEM (OPTIONAL)</th><th>DESCRIPTION</th><th>QUANTITY</th><th>EST. UNIT PRICE (ZMW)</th><th>ACTION</th></tr></thead>
            <tbody>{lines.map((line, index) => (
              <tr key={line.key}>
                <td><label className="sr-only" htmlFor={`${line.key}-item`}>Request item {index + 1}</label>
                  <select id={`${line.key}-item`} value={line.itemId} onChange={(event) => {
                    const item = itemOptions.get(event.target.value)
                    if (item) setSelectedItems((current) => ({ ...current, [item.id]: item }))
                    updateLine(line.key, { itemId: event.target.value })
                  }}>
                    <option value="">Choose inventory item</option>
                    {[...itemOptions.values()].filter((item) => !('is_active' in item) || item.is_active).map((item) => <option key={item.id} value={item.id}>{item.part_number} — {item.name}</option>)}
                  </select>
                </td>
                <td><label className="sr-only" htmlFor={`${line.key}-description`}>Description {index + 1}</label><input id={`${line.key}-description`} value={line.description} onChange={(event) => updateLine(line.key, { description: event.target.value })} /></td>
                <td><label className="sr-only" htmlFor={`${line.key}-quantity`}>Quantity {index + 1}</label><input id={`${line.key}-quantity`} type="number" min="0.000001" step="0.000001" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} /></td>
                <td><label className="sr-only" htmlFor={`${line.key}-estimate`}>Estimated unit price {index + 1}</label><input id={`${line.key}-estimate`} type="number" min="0" step="0.01" value={line.estimate} onChange={(event) => updateLine(line.key, { estimate: event.target.value })} placeholder="Optional" /></td>
                <td><button className="workflow-table-action workflow-table-action--danger" type="button" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}><Trash2 size={14} /> Remove</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="transaction-form-footer">
          <p>Request is created under {user?.display_name ?? 'your authenticated account'}.</p>
          <div><Link className="inventory-button inventory-button--secondary" to="/purchase-requests"><ArrowLeft size={14} /> Cancel</Link><button className="inventory-button inventory-button--primary" disabled={saving}>{saving ? 'Saving…' : 'Save draft'}</button></div>
        </div>
      </form>
    </div>
  )
}
