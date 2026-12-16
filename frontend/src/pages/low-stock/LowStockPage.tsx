import { useMemo, useState } from 'react'
import { ArrowDownToLine, Search, X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import type { InventoryItem } from '../../data/mockInventory'
import {
  getAllReplenishmentReport,
  getAllStockBalances,
  getAllLowStockItems,
  getInventoryCategories,
  getInventoryStores,
  getInventoryUnits,
} from '../../services/api/inventory'
import { mapInventoryListEntry } from '../../services/api/inventoryMapper'

function csvCell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`
}

function saveReport(
  rows: InventoryItem[],
  reportDate: string,
  suggestedQuantities: Map<string, number>,
) {
  const headers = [
    'Report date',
    'Part number',
    'Description',
    'Category',
    'Bin location',
    'Current quantity',
    'Minimum level',
    'Suggested reorder quantity',
    'Supplier',
    'Store',
  ]
  const data = rows.map((item) => [
    reportDate,
    item.partNumber,
    item.description,
    item.category,
    item.binLocation,
    item.currentQuantity,
    item.minimumLevel,
    suggestedQuantities.get(item.id) ?? '',
    item.supplier ?? '',
    item.store,
  ])
  const csv = [headers, ...data]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `clz-low-stock-${reportDate || 'report'}.csv`
  document.body.appendChild(anchor)
  anchor.click()
  window.setTimeout(() => {
    anchor.remove()
    URL.revokeObjectURL(url)
  }, 1000)
}

export function LowStockPage() {
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canExport = hasAnyPermission(['low_stock:read', 'stock_reports:read'])
  const canCreatePurchaseRequest = hasPermission('purchase_requests:manage')
  const canReadCatalogs =
    hasPermission('inventory:read') || hasPermission('inventory:search')
  const canReadBalances = hasPermission('inventory:read')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [store, setStore] = useState('')
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10))
  const itemsQuery = useQuery({
    queryKey: ['inventory', 'low-stock', store],
    queryFn: ({ signal }) => getAllLowStockItems(store || undefined, signal),
  })
  const replenishmentQuery = useQuery({
    queryKey: ['inventory', 'replenishment', store],
    queryFn: ({ signal }) =>
      getAllReplenishmentReport({ store_id: store || undefined }, signal),
  })
  const categoriesQuery = useQuery({
    queryKey: ['inventory', 'categories'],
    queryFn: ({ signal }) => getInventoryCategories(false, signal),
    enabled: canReadCatalogs,
  })
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
    enabled: canReadCatalogs,
  })
  const unitsQuery = useQuery({
    queryKey: ['inventory', 'units'],
    queryFn: ({ signal }) => getInventoryUnits(false, signal),
    enabled: canReadCatalogs,
  })
  const balancesQuery = useQuery({
    queryKey: ['inventory', 'balances', 'all', store],
    queryFn: ({ signal }) => getAllStockBalances(signal, store || undefined),
    enabled: canReadBalances && Boolean(itemsQuery.data?.length),
  })
  const categories = useMemo(
    () => categoriesQuery.data ?? [],
    [categoriesQuery.data],
  )
  const stores = useMemo(() => storesQuery.data ?? [], [storesQuery.data])
  const units = useMemo(() => unitsQuery.data ?? [], [unitsQuery.data])
  const items = useMemo(
    () =>
      (itemsQuery.data ?? []).map((entry) =>
        mapInventoryListEntry(entry, {
          categories,
          units,
          stores,
          balances: canReadBalances ? balancesQuery.data : undefined,
        }),
      ),
    [
      itemsQuery.data,
      categories,
      units,
      stores,
      canReadBalances,
      balancesQuery.data,
    ],
  )
  const categoryOptions = categories.map((record) => ({
    id: record.id,
    label: record.name,
  }))
  const storeOptions = stores.map((record) => ({
    id: record.id,
    label: record.name,
  }))
  const lowStockItems = items
  const suggestedQuantities = useMemo(
    () =>
      new Map(
        (replenishmentQuery.data?.items ?? []).map((entry) => [
          entry.item_id,
          Number(entry.suggested_reorder_quantity),
        ]),
      ),
    [replenishmentQuery.data],
  )
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return lowStockItems.filter((item) => {
      const matchesSearch =
        !query ||
        item.partNumber.toLocaleLowerCase().includes(query) ||
        item.description.toLocaleLowerCase().includes(query) ||
        item.supplier?.toLocaleLowerCase().includes(query)
      return matchesSearch && (!category || item.categoryId === category)
    })
  }, [lowStockItems, search, category])

  const clearFilters = () => {
    setSearch('')
    setCategory('')
    setStore('')
  }

  if (
    itemsQuery.isPending ||
    replenishmentQuery.isPending ||
    (canReadCatalogs &&
      (categoriesQuery.isPending || storesQuery.isPending || unitsQuery.isPending)) ||
    (canReadBalances && Boolean(itemsQuery.data?.length) && balancesQuery.isPending)
  ) {
    return <PageState kind="loading" title="Loading low-stock report" />
  }
  const loadError =
    itemsQuery.error ??
    replenishmentQuery.error ??
    (canReadCatalogs
      ? categoriesQuery.error ?? storesQuery.error ?? unitsQuery.error
      : null) ??
    (canReadBalances ? balancesQuery.error : null)
  if (loadError) {
    return (
      <PageState
        kind="error"
        title="Low-stock report could not be loaded"
        description={loadError instanceof Error ? loadError.message : 'The inventory request failed.'}
      />
    )
  }

  return (
    <div className="page workflow-page low-stock-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY · REPLENISHMENT</div>
          <h1>Low stock report</h1>
          <p>Items with a recorded balance at or below their minimum stock level.</p>
        </div>
        {canExport && (
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => saveReport(filteredItems, reportDate, suggestedQuantities)}
          >
            <ArrowDownToLine size={15} /> Export report
          </button>
        )}
      </div>
      <PageState
        kind="success"
        title="Reorder quantities use the backend formula"
        description={`Current formula: ${replenishmentQuery.data?.formula || 'not configured'}`}
      />
      <div className="low-stock-report-meta transaction-panel">
        <div>
          <span>Report date</span>
          <input
            aria-label="Report date"
            type="date"
            value={reportDate}
            onChange={(event) => setReportDate(event.target.value)}
          />
        </div>
        <div>
          <span>Qualifying items</span>
          <strong>{filteredItems.length}</strong>
        </div>
        <small>Live inventory balances · report date is selected by the user</small>
      </div>
      <section className="low-stock-filters transaction-panel" aria-label="Low stock filters">
        <label className="low-stock-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search low-stock items</span>
          <input
            type="search"
            placeholder="Search part number, description, or supplier"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => setSearch('')}>
              <X size={14} />
            </button>
          )}
        </label>
        {canReadCatalogs && (
          <>
            <label className="low-stock-filter">
              <span>Category</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">All categories</option>
                {categoryOptions.map((option) => (
                  <option value={option.id} key={option.id}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="low-stock-filter">
              <span>Store</span>
              <select value={store} onChange={(event) => setStore(event.target.value)}>
                <option value="">All stores</option>
                {storeOptions.map((option) => (
                  <option value={option.id} key={option.id}>{option.label}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {(search || category || store) && (
          <button className="inventory-clear-filters" type="button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">REPLENISHMENT REPORT</span>
            <h2>Items at or below minimum</h2>
            <p>{filteredItems.length} of {lowStockItems.length} qualifying items · API-generated reorder suggestions</p>
          </div>
        </div>
        {filteredItems.length > 0 ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table low-stock-table">
              <thead>
                <tr>
                  <th scope="col">PART NUMBER</th>
                  <th scope="col">DESCRIPTION</th>
                  <th scope="col">CATEGORY</th>
                  <th scope="col">BIN LOCATION</th>
                  <th scope="col">CURRENT QTY</th>
                  <th scope="col">MINIMUM LEVEL</th>
                  <th scope="col">SUGGESTED REORDER QTY</th>
                  <th scope="col">SUPPLIER</th>
                  <th scope="col">REPORT DATE</th>
                  {canCreatePurchaseRequest && <th scope="col">ACTION</th>}
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.partNumber}</strong></td>
                    <td>{item.description}</td>
                    <td>{item.category}</td>
                    <td>{item.binLocation}</td>
                    <td className="low-stock-quantity">{item.currentQuantity} {item.unit}</td>
                    <td>{item.minimumLevel} {item.unit}</td>
                    <td>{suggestedQuantities.has(item.id) ? `${suggestedQuantities.get(item.id)} ${item.unit}` : '—'}</td>
                    <td>{item.supplier ?? 'Not recorded'}</td>
                    <td>{reportDate || '—'}</td>
                    {canCreatePurchaseRequest && (
                      <td><Link className="workflow-table-action" to={`/purchase-requests/new?itemId=${encodeURIComponent(item.id)}`}>Create purchase request</Link></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState
            kind={lowStockItems.length ? 'empty' : 'success'}
            title={lowStockItems.length ? 'No matching items' : 'No items at or below minimum'}
            description={lowStockItems.length ? 'Try another search or clear the selected filters.' : 'Current stock balances are above their minimum levels.'}
          />
        )}
      </section>
    </div>
  )
}
