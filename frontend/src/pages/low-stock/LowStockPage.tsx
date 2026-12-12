import { useMemo, useState } from 'react'
import { ArrowDownToLine, Search, X } from 'lucide-react'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useInventory } from '../../context/useInventory'
import { inventoryCategories, inventoryStores } from '../../data/mockInventory'

function csvCell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`
}

function saveReport(
  rows: ReturnType<typeof useInventory>['items'],
  reportDate: string,
) {
  const headers = [
    'Report date',
    'Part number',
    'Description',
    'Category',
    'Bin location',
    'Current quantity',
    'Minimum level',
    'Suggested reorder quantity (not configured)',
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
    '',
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
  const { items } = useInventory()
  const { can } = useDemoRole()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [store, setStore] = useState('')
  const [reportDate, setReportDate] = useState('2026-12-09')
  const lowStockItems = useMemo(
    () => items.filter((item) => item.currentQuantity <= item.minimumLevel),
    [items],
  )
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return lowStockItems.filter((item) => {
      const matchesSearch =
        !query ||
        item.partNumber.toLocaleLowerCase().includes(query) ||
        item.description.toLocaleLowerCase().includes(query) ||
        item.supplier?.toLocaleLowerCase().includes(query)
      return (
        matchesSearch &&
        (!category || item.category === category) &&
        (!store || item.store === store)
      )
    })
  }, [lowStockItems, search, category, store])

  const clearFilters = () => {
    setSearch('')
    setCategory('')
    setStore('')
  }

  return (
    <div className="page workflow-page low-stock-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY · REPLENISHMENT</div>
          <h1>Low stock report</h1>
          <p>Items with a recorded balance at or below their minimum stock level.</p>
        </div>
        {can('lowStock:export') && (
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => saveReport(filteredItems, reportDate)}
          >
            <ArrowDownToLine size={15} /> Export report
          </button>
        )}
      </div>
      <PageState
        kind="success"
        title="Reorder quantities are not calculated"
        description="CLZ has not confirmed a replenishment formula. Suggested reorder quantity is intentionally blank; review quantities using approved policy outside this demo."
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
        <small>Demo inventory · report date is selected by the user</small>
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
        <label className="low-stock-filter">
          <span>Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {inventoryCategories.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="low-stock-filter">
          <span>Store</span>
          <select value={store} onChange={(event) => setStore(event.target.value)}>
            <option value="">All stores</option>
            {inventoryStores.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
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
            <p>{filteredItems.length} of {lowStockItems.length} qualifying items · suggested quantities not configured</p>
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
                    <td><span className="low-stock-unset">Not set</span><small>Policy not configured</small></td>
                    <td>{item.supplier ?? 'Not recorded'}</td>
                    <td>{reportDate || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState
            kind={lowStockItems.length ? 'empty' : 'success'}
            title={lowStockItems.length ? 'No matching items' : 'No items at or below minimum'}
            description={lowStockItems.length ? 'Try another search or clear the selected filters.' : 'Current demo stock balances are above their minimum levels.'}
          />
        )}
      </section>
    </div>
  )
}
