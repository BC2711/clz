import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Boxes,
  ClipboardList,
  Fuel,
  PackageCheck,
  ShoppingCart,
  TriangleAlert,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { DashboardFilters } from '../components/dashboard/DashboardFilters'
import { DashboardMetricCard } from '../components/dashboard/DashboardMetricCard'
import {
  DashboardTable,
  type DashboardColumn,
} from '../components/dashboard/DashboardTable'
import { PageState } from '../components/ui/PageState'
import { usePermissions } from '../context/usePermissions'
import type { DashboardDateRange } from '../data/mockDashboard'
import { getInventoryCategories, getInventoryItems, getInventoryStores } from '../services/api/inventory'
import { getAllOutstandingPurchaseOrders } from '../services/api/procurement'
import { getAllRequisitions } from '../services/api/requisitions'
import { getAllReportRows, getReportPage, type ReportFilters, type ReportRow } from '../services/api/reports'
import { fuelApi } from '../services/api/fuel'

type DashboardReportRow = ReportRow & { id: string }
const emptyReportRows: ReportRow[] = []

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function matchesSearch(search: string, ...values: unknown[]): boolean {
  const query = search.trim().toLocaleLowerCase()
  return !query || values.some((value) => String(value ?? '').toLocaleLowerCase().includes(query))
}

export function DashboardPage() {
  const { hasAnyPermission, hasPermission } = usePermissions()
  const [dateRange, setDateRange] = useState<DashboardDateRange>('90')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedStore, setSelectedStore] = useState('')
  const [search, setSearch] = useState('')
  const canReadReports = hasPermission('stock_reports:read')
  const canReadFuel = hasAnyPermission(['fuel:read', 'fuel:manage'])
  const canReadInventory = hasPermission('inventory:read')
  const canReadLowStock = canReadReports && hasPermission('low_stock:read')
  const canReadRequisitions = hasAnyPermission([
    'requisitions:read',
    'requisitions:read_approved',
    'requisitions:read_own',
  ])
  const canReadPurchaseOrders = hasAnyPermission([
    'purchase_orders:read',
    'purchase_orders:manage',
    'purchase_orders:read_outstanding',
  ])

  const stockFilters = useMemo<ReportFilters>(
    () => ({
      ...(selectedCategory ? { categoryId: selectedCategory } : {}),
      ...(selectedStore ? { storeId: selectedStore } : {}),
    }),
    [selectedCategory, selectedStore],
  )
  const movementFilters = useMemo<ReportFilters>(
    () => ({
      ...stockFilters,
      startDate: daysAgo(Number(dateRange)),
      endDate: today(),
    }),
    [dateRange, stockFilters],
  )

  const inventoryCountQuery = useQuery({
    queryKey: ['dashboard', 'inventory-count', selectedCategory, selectedStore],
    queryFn: ({ signal }) =>
      getInventoryItems(
        { categoryId: selectedCategory || undefined, storeId: selectedStore || undefined, offset: 0, limit: 1 },
        signal,
      ),
    enabled: canReadInventory,
  })
  const fuelQuery = useQuery({
    queryKey: ['fuel', 'dashboard'],
    queryFn: ({ signal }) => fuelApi.dashboard(signal),
    enabled: canReadFuel,
  })
  const stockReportQuery = useQuery({
    queryKey: ['dashboard', 'current-stock', stockFilters],
    queryFn: ({ signal }) => getAllReportRows('current-stock', stockFilters, signal),
    enabled: canReadReports,
  })
  const lowStockQuery = useQuery({
    queryKey: ['dashboard', 'low-stock', stockFilters],
    queryFn: ({ signal }) => getReportPage('low-stock', stockFilters, { offset: 0, limit: 5 }, signal),
    enabled: canReadLowStock,
  })
  const movementQuery = useQuery({
    queryKey: ['dashboard', 'stock-movements', movementFilters],
    queryFn: ({ signal }) => getReportPage('stock-movements', movementFilters, { offset: 0, limit: 6 }, signal),
    enabled: canReadReports,
  })
  const categoriesQuery = useQuery({
    queryKey: ['dashboard', 'categories'],
    queryFn: ({ signal }) => getInventoryCategories(false, signal),
    enabled: canReadInventory,
  })
  const storesQuery = useQuery({
    queryKey: ['dashboard', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
    enabled: canReadInventory,
  })
  const requisitionsQuery = useQuery({
    queryKey: ['dashboard', 'requisitions'],
    queryFn: ({ signal }) => getAllRequisitions(undefined, signal),
    enabled: canReadRequisitions,
  })
  const purchaseOrdersQuery = useQuery({
    queryKey: ['dashboard', 'outstanding-purchase-orders'],
    queryFn: ({ signal }) => getAllOutstandingPurchaseOrders(signal),
    enabled: canReadPurchaseOrders,
  })

  const stockRows = stockReportQuery.data ?? emptyReportRows
  const expiringRows = useMemo(() => {
    const now = new Date(`${today()}T00:00:00`)
    const deadline = new Date(now.getTime() + Number(dateRange) * 86_400_000)
    return stockRows
      .filter((row) => {
        if (typeof row.expiry_date !== 'string' || Number(row.quantity_on_hand) <= 0) return false
        const expiry = new Date(row.expiry_date)
        return expiry >= now && expiry <= deadline
      })
      .sort((left, right) => String(left.expiry_date).localeCompare(String(right.expiry_date)))
  }, [dateRange, stockRows])

  const pendingRequisitions = useMemo(
    () =>
      (requisitionsQuery.data ?? [])
        .filter((item) => item.status === 'Pending Approval')
        .filter((item) => item.requested_at.slice(0, 10) >= daysAgo(Number(dateRange))),
    [dateRange, requisitionsQuery.data],
  )
  const visiblePendingRequisitions = pendingRequisitions
    .filter((item) => matchesSearch(search, item.reference, item.department_name, item.requested_by_display_name, item.status))
    .slice(0, 5)
  const lowStockRows = useMemo(
    () =>
      (lowStockQuery.data?.rows ?? [])
        .filter((row) => matchesSearch(search, row.part_number, row.item, row.category, row.store))
        .map((row, index) => ({ ...row, id: `${row.part_number}-${row.store}-${index}` })),
    [lowStockQuery.data?.rows, search],
  )
  const movementRows = useMemo(
    () =>
      (movementQuery.data?.rows ?? [])
        .filter((row) => matchesSearch(search, row.reference_number, row.movement_type, row.part_number, row.item, row.store))
        .map((row, index) => ({ ...row, id: `${row.reference_number}-${row.part_number}-${index}` })),
    [movementQuery.data?.rows, search],
  )
  const orderRows = useMemo(
    () =>
      (purchaseOrdersQuery.data ?? [])
        .filter((order) => matchesSearch(search, order.reference, order.supplier_name, order.status))
        .slice(0, 5)
        .map((order) => ({
          id: order.id,
          reference: order.reference,
          supplier: order.supplier_name,
          status: order.status,
          outstandingLines: order.items.reduce(
            (total, item) => total + (Number(item.quantity_outstanding) > 0 ? 1 : 0),
            0,
          ),
        })),
    [purchaseOrdersQuery.data, search],
  )

  const requisitionColumns: DashboardColumn<(typeof pendingRequisitions)[number]>[] = [
    { key: 'reference', label: 'REFERENCE', render: (row) => <span className="dashboard-table__reference">{row.reference}</span> },
    { key: 'department', label: 'DEPARTMENT', render: (row) => row.department_name },
    { key: 'requester', label: 'REQUESTED BY', render: (row) => row.requested_by_display_name },
    { key: 'date', label: 'SUBMITTED', render: (row) => formatDate(row.requested_at) },
  ]
  const lowStockColumns: DashboardColumn<DashboardReportRow>[] = [
    { key: 'item', label: 'ITEM', render: (row) => <div className="dashboard-table__primary"><strong>{String(row.item ?? '—')}</strong><span>{String(row.part_number ?? '')}</span></div> },
    { key: 'category', label: 'CATEGORY', render: (row) => String(row.category ?? '—') },
    { key: 'store', label: 'STORE', render: (row) => String(row.store ?? '—') },
    { key: 'balance', label: 'ON HAND / MINIMUM', render: (row) => `${row.quantity_on_hand ?? '—'} / ${row.minimum_stock_level ?? '—'}` },
  ]
  const movementColumns: DashboardColumn<DashboardReportRow>[] = [
    { key: 'date', label: 'DATE', render: (row) => formatDate(String(row.created_at ?? '')) },
    { key: 'reference', label: 'REFERENCE', render: (row) => <span className="dashboard-table__reference">{String(row.reference_number ?? '—')}</span> },
    { key: 'movement', label: 'MOVEMENT', render: (row) => <div className="dashboard-table__primary"><strong>{String(row.movement_type ?? '—')}</strong><span>{String(row.part_number ?? '')} · {String(row.item ?? '')}</span></div> },
    { key: 'quantity', label: 'CHANGE', render: (row) => String(row.quantity_delta ?? '—') },
    { key: 'store', label: 'STORE', render: (row) => String(row.store ?? '—') },
  ]
  const expiryRows: DashboardReportRow[] = expiringRows.map((row, index) => ({
    ...row,
    id: `${row.part_number}-${row.store}-${index}`,
  }))
  const expiryColumns: DashboardColumn<DashboardReportRow>[] = [
    { key: 'item', label: 'ITEM', render: (row) => <div className="dashboard-table__primary"><strong>{String(row.item ?? '—')}</strong><span>{String(row.part_number ?? '')}</span></div> },
    { key: 'store', label: 'STORE', render: (row) => String(row.store ?? '—') },
    { key: 'expiry', label: 'EXPIRES', render: (row) => formatDate(String(row.expiry_date ?? '')) },
  ]
  const orderColumns: DashboardColumn<(typeof orderRows)[number]>[] = [
    { key: 'reference', label: 'ORDER', render: (row) => <span className="dashboard-table__reference">{row.reference}</span> },
    { key: 'supplier', label: 'SUPPLIER', render: (row) => row.supplier },
    { key: 'status', label: 'STATUS', render: (row) => row.status },
    { key: 'lines', label: 'OPEN LINES', render: (row) => row.outstandingLines },
  ]

  const dashboardErrors = [
    inventoryCountQuery.error,
    stockReportQuery.error,
    lowStockQuery.error,
    movementQuery.error,
    categoriesQuery.error,
    storesQuery.error,
    requisitionsQuery.error,
    purchaseOrdersQuery.error,
  ].filter((error): error is Error => error instanceof Error)

  return (
    <div className="page dashboard-page">
      <div className="page-heading dashboard-heading">
        <div>
          <div className="eyebrow">OVERVIEW</div>
          <h1>Stores dashboard</h1>
          <p>Live inventory summaries, alerts, requisitions, movements, and purchasing commitments.</p>
        </div>
      </div>

      <DashboardFilters
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        categories={categoriesQuery.data ?? []}
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
        stores={storesQuery.data ?? []}
        selectedStore={selectedStore}
        onStoreChange={setSelectedStore}
        search={search}
        onSearchChange={setSearch}
      />

      {dashboardErrors.length > 0 && (
        <PageState
          kind="error"
          title="Some dashboard data could not be loaded"
          description={dashboardErrors[0].message}
        />
      )}
      {canReadFuel && fuelQuery.error && <PageState kind="error" title="Fuel dashboard unavailable" description={fuelQuery.error.message} />}

      <section className="dashboard-metric-grid" aria-label="Inventory summary">
        {canReadFuel && (
          <DashboardMetricCard
            label="Fuel balances"
            value={fuelQuery.data ? `${fuelQuery.data.diesel_balance_litres} / ${fuelQuery.data.petrol_balance_litres} L` : '—'}
            detail="Diesel / petrol · current ledger"
            href="/fuel/dashboard"
            icon={Fuel}
            tone="green"
          />
        )}
        {canReadInventory && (
          <DashboardMetricCard
            label="Total inventory items"
            value={inventoryCountQuery.isPending ? '—' : (inventoryCountQuery.data?.total ?? 0).toLocaleString()}
            detail="Active items in the backend catalog"
            href="/inventory"
            icon={Boxes}
            tone="green"
          />
        )}
        {canReadReports && (
          <DashboardMetricCard
            label="Current stock locations"
            value={stockReportQuery.isPending ? '—' : stockRows.length.toLocaleString()}
            detail="Backend stock-balance records"
            href="/reports/current-stock"
            icon={PackageCheck}
            tone="blue"
          />
        )}
        {canReadLowStock && (
          <DashboardMetricCard
            label="Low-stock items"
            value={lowStockQuery.isPending ? '—' : (lowStockQuery.data?.total ?? 0).toLocaleString()}
            detail="At or below minimum stock"
            href="/low-stock"
            icon={TriangleAlert}
            tone="amber"
          />
        )}
        {canReadRequisitions && (
          <DashboardMetricCard
            label="Pending requisitions"
            value={requisitionsQuery.isPending ? '—' : pendingRequisitions.length.toLocaleString()}
            detail={`Pending approval · last ${dateRange} days`}
            href="/requisitions"
            icon={ClipboardList}
            tone="blue"
          />
        )}
        {canReadReports && (
          <DashboardMetricCard
            label="Expiry alerts"
            value={stockReportQuery.isPending ? '—' : expiringRows.length.toLocaleString()}
            detail={`Due within ${dateRange} days`}
            href="/reports/expired-damaged"
            icon={TriangleAlert}
            tone="amber"
          />
        )}
        {canReadPurchaseOrders && (
          <DashboardMetricCard
            label="Outstanding purchase orders"
            value={purchaseOrdersQuery.isPending ? '—' : (purchaseOrdersQuery.data?.length ?? 0).toLocaleString()}
            detail="Orders awaiting full receipt"
            href="/purchase-orders"
            icon={ShoppingCart}
            tone="purple"
          />
        )}
      </section>

      {canReadLowStock && (
        <DashboardTable
          title="Low-stock items"
          subtitle={`${(lowStockQuery.data?.total ?? 0).toLocaleString()} matching records from the backend report`}
          viewHref="/reports/low-stock"
          columns={lowStockColumns}
          rows={lowStockRows}
          emptyMessage="No low-stock items match the current filters."
        />
      )}
      <section className="dashboard-tables-grid" aria-label="Expiring stock and requisitions">
        {canReadReports && (
          <DashboardTable
            title="Expiry alerts"
            subtitle={`Items with positive balances expiring within ${dateRange} days`}
            viewHref="/reports/expired-damaged"
            columns={expiryColumns}
            rows={expiryRows.filter((row) => matchesSearch(search, row.part_number, row.item, row.store)).slice(0, 5)}
            emptyMessage={stockReportQuery.isPending ? 'Loading expiry data…' : 'No expiry alerts match the current filters.'}
          />
        )}
        {canReadRequisitions && (
          <DashboardTable
            title="Pending requisitions"
            subtitle="Requests awaiting departmental approval"
            viewHref="/requisitions"
            columns={requisitionColumns}
            rows={visiblePendingRequisitions}
            emptyMessage={requisitionsQuery.isPending ? 'Loading requisitions…' : 'No pending requisitions match the current period.'}
          />
        )}
      </section>
      {canReadReports && (
        <DashboardTable
          title="Recent stock movements"
          subtitle={`Backend ledger movements from the last ${dateRange} days`}
          viewHref="/reports/stock-movements"
          columns={movementColumns}
          rows={movementRows}
          emptyMessage={movementQuery.isPending ? 'Loading stock movements…' : 'No stock movements match the selected filters.'}
          className="dashboard-table-full"
        />
      )}
      {canReadPurchaseOrders && (
        <DashboardTable
          title="Outstanding purchase orders"
          subtitle="Purchasing records do not change stock; receipt is posted by Stores"
          viewHref="/purchase-orders"
          columns={orderColumns}
          rows={orderRows}
          emptyMessage={purchaseOrdersQuery.isPending ? 'Loading purchase orders…' : 'No outstanding purchase orders.'}
          className="dashboard-table-full"
        />
      )}
      {!canReadReports && !canReadInventory && !canReadRequisitions && !canReadPurchaseOrders && (
        <div className="transaction-panel">
          <PageState kind="empty" title="No dashboard data is available" description="Your account does not have permission to view dashboard reports." />
          <Link to="/settings" className="text-link">Ask an administrator to review your permissions.</Link>
        </div>
      )}
    </div>
  )
}
