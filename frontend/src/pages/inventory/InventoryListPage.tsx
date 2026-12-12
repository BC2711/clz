import { useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  Eye,
  Pencil,
  Plus,
  Printer,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { InventoryDataTable } from '../../components/inventory/InventoryDataTable'
import type {
  InventoryColumn,
  InventorySortDirection,
} from '../../components/inventory/InventoryDataTable'
import { InventoryFilters } from '../../components/inventory/InventoryFilters'
import { InventoryStatusBadge } from '../../components/inventory/InventoryStatusBadge'
import { getInventoryStatus } from '../../components/inventory/inventoryStatus'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useInventory } from '../../context/useInventory'
import {
  inventoryCategories,
  inventoryStores,
  type InventoryItem,
} from '../../data/mockInventory'

const pageSizes = [10, 25, 50]

function formatDate(value?: string): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${value}T00:00:00`))
}

function escapeCsvValue(value: string | number): string {
  const text = String(value).replace(/"/g, '""')
  return `"${text}"`
}

function downloadCsv(items: InventoryItem[]) {
  const headers = [
    'Part number',
    'Description',
    'Category',
    'Current quantity',
    'Unit',
    'Store',
    'Bin location',
    'Minimum stock level',
    'Maximum stock level',
    'Expiry date',
    'Supplier',
    'Status',
  ]
  const rows = items.map((item) => [
    item.partNumber,
    item.description,
    item.category,
    item.currentQuantity,
    item.unit,
    item.store,
    item.binLocation,
    item.minimumLevel,
    item.maximumLevel,
    item.expiryDate ?? '',
    item.supplier ?? '',
    getInventoryStatus(item),
  ])
  const csv = [headers, ...rows]
    .map((row) => row.map(escapeCsvValue).join(','))
    .join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `clz-inventory-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(anchor)
  anchor.click()
  window.setTimeout(() => {
    anchor.remove()
    URL.revokeObjectURL(url)
  }, 1000)
}

export function InventoryListPage() {
  const { items } = useInventory()
  const { can } = useDemoRole()
  const canManageItems = can('inventory:manage')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [store, setStore] = useState('')
  const [lowStockOnly, setLowStockOnly] = useState(false)
  const [sortKey, setSortKey] = useState('partNumber')
  const [sortDirection, setSortDirection] =
    useState<InventorySortDirection>('asc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const columns = useMemo<InventoryColumn<InventoryItem>[]>(
    () => [
      {
        key: 'partNumber',
        label: 'PART NUMBER',
        sortValue: (item) => item.partNumber,
        className: 'inventory-table__part-number',
        render: (item) => (
          <Link className="inventory-part-link" to={`/inventory/${item.id}`}>
            {item.partNumber}
          </Link>
        ),
      },
      {
        key: 'description',
        label: 'ITEM DESCRIPTION',
        sortValue: (item) => item.description,
        className: 'inventory-table__description',
        render: (item) => item.description,
      },
      {
        key: 'category',
        label: 'CATEGORY',
        sortValue: (item) => item.category,
        render: (item) => item.category,
      },
      {
        key: 'currentQuantity',
        label: 'CURRENT QTY',
        sortValue: (item) => item.currentQuantity,
        className: 'inventory-table__numeric',
        render: (item) => (
          <span
            className={
              item.currentQuantity < item.minimumLevel
                ? 'inventory-quantity--low'
                : ''
            }
          >
            {item.currentQuantity.toLocaleString()}
          </span>
        ),
      },
      {
        key: 'unit',
        label: 'UNIT',
        sortValue: (item) => item.unit,
        render: (item) => item.unit,
      },
      {
        key: 'store',
        label: 'STORE',
        sortValue: (item) => item.store,
        render: (item) => item.store,
      },
      {
        key: 'binLocation',
        label: 'BIN LOCATION',
        sortValue: (item) => item.binLocation,
        render: (item) => item.binLocation,
      },
      {
        key: 'minimumLevel',
        label: 'MIN',
        sortValue: (item) => item.minimumLevel,
        className: 'inventory-table__numeric',
        render: (item) => item.minimumLevel.toLocaleString(),
      },
      {
        key: 'maximumLevel',
        label: 'MAX',
        sortValue: (item) => item.maximumLevel,
        className: 'inventory-table__numeric',
        render: (item) => item.maximumLevel.toLocaleString(),
      },
      {
        key: 'expiryDate',
        label: 'EXPIRY DATE',
        sortValue: (item) => item.expiryDate ?? '',
        render: (item) => item.expiryDate ? formatDate(item.expiryDate) : '—',
      },
      {
        key: 'status',
        label: 'STATUS',
        render: (item) => <InventoryStatusBadge item={item} />,
      },
      {
        key: 'actions',
        label: 'ACTIONS',
        className: 'inventory-table__actions',
        render: (item) => (
          <div className="inventory-row-actions">
            <Link
              to={`/inventory/${item.id}`}
              aria-label={`View ${item.partNumber}`}
              title="View item"
            >
              <Eye size={16} />
            </Link>
            {canManageItems && (
              <Link
                to={`/inventory/${item.id}/edit`}
                aria-label={`Edit ${item.partNumber}`}
                title="Edit item"
              >
                <Pencil size={15} />
              </Link>
            )}
          </div>
        ),
      },
    ],
    [canManageItems],
  )

  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return items.filter((item) => {
      const matchesSearch =
        !query ||
        item.partNumber.toLocaleLowerCase().includes(query) ||
        item.description.toLocaleLowerCase().includes(query)
      const matchesCategory = !category || item.category === category
      const matchesStore = !store || item.store === store
      const matchesStock =
        !lowStockOnly || getInventoryStatus(item) !== 'In stock'
      return matchesSearch && matchesCategory && matchesStore && matchesStock
    })
  }, [items, search, category, store, lowStockOnly])

  const sortedItems = useMemo(() => {
    const column = columns.find((item) => item.key === sortKey)
    const getSortValue = column?.sortValue
    if (!getSortValue) return filteredItems

    return [...filteredItems].sort((left, right) => {
      const leftValue = getSortValue(left)
      const rightValue = getSortValue(right)
      const result =
        typeof leftValue === 'number' && typeof rightValue === 'number'
          ? leftValue - rightValue
          : String(leftValue).localeCompare(String(rightValue))
      return sortDirection === 'asc' ? result : -result
    })
  }, [columns, filteredItems, sortDirection, sortKey])

  const pageCount = Math.max(1, Math.ceil(sortedItems.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const visibleItems = sortedItems.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  )
  const firstItem =
    sortedItems.length === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const lastItem = Math.min(currentPage * pageSize, sortedItems.length)

  const handleSort = (column: InventoryColumn<InventoryItem>) => {
    if (!column.sortValue) return
    setPage(1)
    if (sortKey === column.key) {
      setSortDirection((current) => current === 'asc' ? 'desc' : 'asc')
    } else {
      setSortKey(column.key)
      setSortDirection('asc')
    }
  }

  const clearFilters = () => {
    setPage(1)
    setSearch('')
    setCategory('')
    setStore('')
    setLowStockOnly(false)
  }

  const handlePageSizeChange = (nextPageSize: number) => {
    setPage(1)
    setPageSize(nextPageSize)
  }

  return (
    <div className="page inventory-page">
      <div className="page-heading inventory-page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>Inventory items</h1>
          <p>Browse stock records, quantities, and storage locations.</p>
        </div>
        <div className="inventory-page-heading__actions">
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => downloadCsv(sortedItems)}
          >
            <ArrowDownToLine size={16} /> Export CSV
          </button>
          <button
            className="inventory-button inventory-button--secondary inventory-print-button"
            type="button"
            onClick={() => window.print()}
          >
            <Printer size={16} /> Print
          </button>
          {canManageItems && (
            <Link className="inventory-button inventory-button--primary" to="/inventory/new">
              <Plus size={16} /> Add item
            </Link>
          )}
        </div>
      </div>

      <PageState
        kind="success"
        title="Demo inventory preview"
        description="These sample records are held in memory for this tab only. Changes are not sent to or saved by a CLZ API."
      />

      <InventoryFilters
        search={search}
        onSearchChange={(value) => {
          setPage(1)
          setSearch(value)
        }}
        category={category}
        onCategoryChange={(value) => {
          setPage(1)
          setCategory(value)
        }}
        categories={inventoryCategories}
        store={store}
        onStoreChange={(value) => {
          setPage(1)
          setStore(value)
        }}
        stores={inventoryStores}
        lowStockOnly={lowStockOnly}
        onLowStockChange={(value) => {
          setPage(1)
          setLowStockOnly(value)
        }}
        onClear={clearFilters}
      />

      <section className="inventory-results panel" aria-label="Inventory results">
        <div className="inventory-results__header">
          <div>
            <h2>Stock register</h2>
            <p>
              Showing {firstItem}–{lastItem} of {sortedItems.length} sample items
            </p>
          </div>
          <label className="inventory-page-size">
            <span>Rows</span>
            <select
              value={pageSize}
              onChange={(event) => handlePageSizeChange(Number(event.target.value))}
            >
              {pageSizes.map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
            <span>per page</span>
          </label>
        </div>

        <InventoryDataTable
          columns={columns}
          rows={visibleItems}
          rowKey={(item) => item.id}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={handleSort}
          caption="CLZ inventory stock register"
          emptyMessage="No inventory items match these filters. Try changing your search or clearing the filters."
        />

        <div className="inventory-pagination">
          <span>
            {sortedItems.length === 0
              ? 'No results'
              : `Showing ${firstItem}–${lastItem} of ${sortedItems.length}`}
          </span>
          <div className="inventory-pagination__controls">
            <button
              className="inventory-button inventory-button--secondary"
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
            >
              Previous
            </button>
            <span>Page {currentPage} of {pageCount}</span>
            <button
              className="inventory-button inventory-button--secondary"
              type="button"
              disabled={currentPage >= pageCount}
              onClick={() => setPage(currentPage + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
