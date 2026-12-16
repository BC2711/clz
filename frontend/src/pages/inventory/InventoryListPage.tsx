import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  Eye,
  Pencil,
  Plus,
  Printer,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { InventoryDataTable } from '../../components/inventory/InventoryDataTable'
import type {
  InventoryColumn,
  InventorySortDirection,
} from '../../components/inventory/InventoryDataTable'
import {
  InventoryFilters,
  type InventoryFilterOption,
} from '../../components/inventory/InventoryFilters'
import { InventoryStatusBadge } from '../../components/inventory/InventoryStatusBadge'
import { getInventoryStatus } from '../../components/inventory/inventoryStatus'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import type { InventoryItem } from '../../data/mockInventory'
import {
  getAllInventoryItems,
  getAllStockBalances,
  getInventoryCategories,
  getInventoryItems,
  getInventoryStores,
  getInventoryUnits,
  type InventoryItemFilters,
  type InventorySortField,
} from '../../services/api/inventory'
import { mapInventoryListEntry } from '../../services/api/inventoryMapper'

const pageSizes = [10, 25, 50]
const sortFields: Record<string, InventorySortField> = {
  partNumber: 'part_number',
  description: 'name',
  currentQuantity: 'quantity_on_hand',
  minimumLevel: 'minimum_stock_level',
  maximumLevel: 'maximum_stock_level',
  expiryDate: 'expiry_date',
}

function formatDate(value?: string): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${value}T00:00:00`))
}

function escapeCsvValue(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`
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
    item.maximumLevel ?? '',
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
  const { can, hasPermission } = usePermissions()
  const canManageItems = can('inventory:manage')
  const canReadInventory = hasPermission('inventory:read')
  const canSearchInventory = hasPermission('inventory:search')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [category, setCategory] = useState('')
  const [store, setStore] = useState('')
  const [lowStockOnly, setLowStockOnly] = useState(false)
  const [includeInactive, setIncludeInactive] = useState(false)
  const [sortKey, setSortKey] = useState('partNumber')
  const [sortDirection, setSortDirection] =
    useState<InventorySortDirection>('asc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [exportError, setExportError] = useState('')
  const [isExporting, setIsExporting] = useState(false)

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      250,
    )
    return () => window.clearTimeout(timeout)
  }, [search])

  const categoriesQuery = useQuery({
    queryKey: ['inventory', 'categories'],
    queryFn: ({ signal }) => getInventoryCategories(false, signal),
  })
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
  })
  const unitsQuery = useQuery({
    queryKey: ['inventory', 'units'],
    queryFn: ({ signal }) => getInventoryUnits(true, signal),
  })

  const filters: Omit<InventoryItemFilters, 'offset' | 'limit'> = {
    search: debouncedSearch || undefined,
    categoryId: category || undefined,
    storeId: store || undefined,
    stockStatus: lowStockOnly ? 'low_stock' : undefined,
    includeInactive: includeInactive && canManageItems,
    sortBy: sortFields[sortKey] ?? 'part_number',
    sortOrder: sortDirection,
  }
  const itemsQuery = useQuery({
    queryKey: ['inventory', 'items', filters, page, pageSize],
    queryFn: ({ signal }) =>
      getInventoryItems(
        {
          ...filters,
          offset: (page - 1) * pageSize,
          limit: pageSize,
        },
        signal,
      ),
    enabled: canReadInventory || (canSearchInventory && Boolean(debouncedSearch)),
  })
  const balancesQuery = useQuery({
    queryKey: ['inventory', 'balances', 'all'],
    queryFn: ({ signal }) => getAllStockBalances(signal),
    enabled:
      canReadInventory &&
      Boolean(itemsQuery.data?.items.length),
  })

  const categories = useMemo(
    () => categoriesQuery.data ?? [],
    [categoriesQuery.data],
  )
  const stores = useMemo(() => storesQuery.data ?? [], [storesQuery.data])
  const units = useMemo(() => unitsQuery.data ?? [], [unitsQuery.data])
  const entries = useMemo(
    () => itemsQuery.data?.items ?? [],
    [itemsQuery.data?.items],
  )
  const items = useMemo(() => {
    const mapped = entries.map((entry) =>
      mapInventoryListEntry(entry, {
        categories,
        units,
        stores,
        balances: canReadInventory ? balancesQuery.data : undefined,
      }),
    )
    if (canReadInventory || !store) return mapped
    const selectedStore = stores.find((record) => record.id === store)
    return mapped.map((item) => ({
      ...item,
      store: selectedStore?.name ?? '',
      binLocation: '',
    }))
  }, [
    entries,
    categories,
    units,
    stores,
    canReadInventory,
    balancesQuery.data,
    store,
  ])
  const categoryOptions: InventoryFilterOption[] = categories.map((record) => ({
    id: record.id,
    label: record.name,
  }))
  const storeOptions: InventoryFilterOption[] = stores.map((record) => ({
    id: record.id,
    label: record.name,
  }))
  const pageCount = Math.max(
    1,
    Math.ceil((itemsQuery.data?.total ?? 0) / pageSize),
  )
  const totalItems = itemsQuery.data?.total ?? 0
  const currentPage = Math.min(page, pageCount)
  const firstItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const lastItem = Math.min(currentPage * pageSize, totalItems)

  useEffect(() => {
    if (page > pageCount) setPage(pageCount)
  }, [page, pageCount])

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
              item.isActive !== false &&
              item.currentQuantity <= item.minimumLevel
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
        render: (item) => item.unit,
      },
      {
        key: 'store',
        label: 'STORE',
        render: (item) => item.store || '—',
      },
      {
        key: 'binLocation',
        label: 'BIN LOCATION',
        render: (item) => item.binLocation || '—',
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
        sortValue: (item) => item.maximumLevel ?? Number.NEGATIVE_INFINITY,
        className: 'inventory-table__numeric',
        render: (item) => item.maximumLevel?.toLocaleString() ?? 'Not set',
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

  const handleSort = (column: InventoryColumn<InventoryItem>) => {
    if (!sortFields[column.key]) return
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
    setIncludeInactive(false)
  }

  const handleExport = async () => {
    setIsExporting(true)
    setExportError('')
    try {
      const entries = await getAllInventoryItems(filters)
      const exportItems = entries.map((entry) =>
        mapInventoryListEntry(entry, {
          categories,
          units,
          stores,
          balances: canReadInventory ? balancesQuery.data : undefined,
        }),
      )
      downloadCsv(exportItems)
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : 'The inventory export failed.',
      )
    } finally {
      setIsExporting(false)
    }
  }

  const catalogError =
    categoriesQuery.error ?? storesQuery.error ?? unitsQuery.error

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
            onClick={() => void handleExport()}
            disabled={isExporting || (!canReadInventory && !debouncedSearch)}
          >
            <ArrowDownToLine size={16} />
            {isExporting ? 'Exporting…' : 'Export CSV'}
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
        categories={categoryOptions}
        store={store}
        onStoreChange={(value) => {
          setPage(1)
          setStore(value)
        }}
        stores={storeOptions}
        lowStockOnly={lowStockOnly}
        onLowStockChange={(value) => {
          setPage(1)
          setLowStockOnly(value)
        }}
        includeInactive={includeInactive}
        onIncludeInactiveChange={
          canManageItems
            ? (value) => {
                setPage(1)
                setIncludeInactive(value)
              }
            : undefined
        }
        onClear={clearFilters}
      />

      {catalogError && (
        <PageState
          kind="error"
          title="Inventory filters could not be loaded"
          description={
            catalogError instanceof Error
              ? catalogError.message
              : 'The inventory catalog request failed.'
          }
        />
      )}
      {!canReadInventory && !debouncedSearch && (
        <PageState
          kind="empty"
          title="Search to view inventory"
          description="Enter a part number or description. Your account is restricted to matching inventory records."
        />
      )}
      {itemsQuery.isPending &&
        (canReadInventory || Boolean(debouncedSearch)) && (
          <PageState kind="loading" />
        )}
      {itemsQuery.isError && (
        <PageState
          kind="error"
          title="Inventory could not be loaded"
          description={
            itemsQuery.error instanceof Error
              ? itemsQuery.error.message
              : 'The inventory request failed.'
          }
        >
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => void itemsQuery.refetch()}
          >
            Retry
          </button>
        </PageState>
      )}
      {canReadInventory && balancesQuery.isError && (
        <PageState
          kind="error"
          title="Stock locations could not be loaded"
          description={
            balancesQuery.error instanceof Error
              ? balancesQuery.error.message
              : 'The stock balance request failed.'
          }
        />
      )}

      <section className="inventory-results panel" aria-label="Inventory results">
        <div className="inventory-results__header">
          <div>
            <h2>Stock register</h2>
            <p>
              Showing {firstItem}–{lastItem} of {totalItems} items
              {itemsQuery.isFetching ? ' · Updating' : ''}
            </p>
          </div>
          <label className="inventory-page-size">
            <span>Rows</span>
            <select
              value={pageSize}
              onChange={(event) => {
                setPage(1)
                setPageSize(Number(event.target.value))
              }}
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
          rows={items}
          rowKey={(item) => item.id}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={handleSort}
          caption="CLZ inventory stock register"
          emptyMessage={
            !canReadInventory && !debouncedSearch
              ? 'Enter a search term to find inventory items.'
              : 'No inventory items match these filters. Try changing your search or clearing the filters.'
          }
        />

        <div className="inventory-pagination">
          <span>
            {totalItems === 0
              ? 'No results'
              : `Showing ${firstItem}–${lastItem} of ${totalItems}`}
          </span>
          <div className="inventory-pagination__controls">
            <button
              className="inventory-button inventory-button--secondary"
              type="button"
              disabled={currentPage <= 1 || itemsQuery.isPending}
              onClick={() => setPage(currentPage - 1)}
            >
              Previous
            </button>
            <span>Page {currentPage} of {pageCount}</span>
            <button
              className="inventory-button inventory-button--secondary"
              type="button"
              disabled={currentPage >= pageCount || itemsQuery.isPending}
              onClick={() => setPage(currentPage + 1)}
            >
              Next
            </button>
          </div>
        </div>
        {exportError && <div className="workflow-error" role="alert">{exportError}</div>}
      </section>
    </div>
  )
}
