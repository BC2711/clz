import { useMemo, useState } from 'react'
import {
  Boxes,
  ClipboardList,
  CircleDollarSign,
  PackageCheck,
  ShieldCheck,
  Tags,
  TriangleAlert,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { DashboardFilters } from '../components/dashboard/DashboardFilters'
import { DashboardMetricCard } from '../components/dashboard/DashboardMetricCard'
import {
  CategoryDistributionChart,
  MonthlyMovementChart,
  StockLevelsChart,
  type CategoryStockDatum,
  type MonthlyMovementDatum,
  type StockLevelDatum,
} from '../components/dashboard/DashboardCharts'
import {
  DashboardTable,
  type DashboardColumn,
} from '../components/dashboard/DashboardTable'
import { PageState } from '../components/ui/PageState'
import {
  categories,
  dashboardDataSource,
  daysUntil,
  formatDashboardDate,
  inventoryItems,
  pendingApprovals,
  pendingGoodsReceipts,
  pendingRequisitions,
  recentSystemActivities,
  stockMovements,
  stockValuationEnabled,
  stores,
  type DashboardDateRange,
  type DashboardItem,
  type DashboardTransaction,
} from '../data/mockDashboard'

const categoryColors = ['#39744c', '#759c7f', '#a5bba8', '#d3dfd4', '#91aeb2']

type ExpiringItem = DashboardItem & { expiryDate: string; daysRemaining: number }
type SearchableRecord = {
  id: string
  searchText: string
}

function isWithinRange(date: string, range: DashboardDateRange): boolean {
  const ageInDays = (Date.now() - new Date(date).getTime()) / 86_400_000
  return ageInDays >= 0 && ageInDays <= Number(range)
}

function matchesSearch(search: string, ...values: string[]): boolean {
  if (!search.trim()) return true
  const query = search.trim().toLocaleLowerCase()
  return values.some((value) => value.toLocaleLowerCase().includes(query))
}

function matchesLocation(
  record: { category: string; store: string },
  category: string,
  store: string,
): boolean {
  return (
    (!category || record.category === category) &&
    (!store || record.store === store)
  )
}

function getStockLevels(
  items: DashboardItem[],
  selectedCategories: string[],
): StockLevelDatum[] {
  return selectedCategories.map((category) => {
    const categoryItems = items.filter((item) => item.category === category)
    return {
      category,
      belowMinimum: categoryItems.filter((item) => item.onHand < item.minimum).length,
      atMinimum: categoryItems.filter((item) => item.onHand === item.minimum).length,
      aboveMinimum: categoryItems.filter((item) => item.onHand > item.minimum).length,
    }
  }).filter(
    (category) =>
      category.belowMinimum + category.atMinimum + category.aboveMinimum > 0,
  )
}

function getCategoryDistribution(
  items: DashboardItem[],
  selectedCategories: string[],
): CategoryStockDatum[] {
  return selectedCategories
    .map((category, index) => ({
      category,
      itemCount: items.filter((item) => item.category === category).length,
      color: categoryColors[index % categoryColors.length],
    }))
    .filter((category) => category.itemCount > 0)
}

function getMonthlyMovement(
  transactions: DashboardTransaction[],
  range: DashboardDateRange,
): MonthlyMovementDatum[] {
  const firstDay = new Date()
  firstDay.setHours(0, 0, 0, 0)
  firstDay.setDate(firstDay.getDate() - Number(range))
  const firstMonth = new Date(firstDay.getFullYear(), firstDay.getMonth(), 1)
  const currentMonth = new Date()
  currentMonth.setDate(1)
  currentMonth.setHours(0, 0, 0, 0)

  const months: Date[] = []
  for (
    const month = new Date(firstMonth);
    month <= currentMonth;
    month.setMonth(month.getMonth() + 1)
  ) {
    months.push(new Date(month))
  }

  return months.map((month) => {
    const monthTransactions = transactions.filter((transaction) => {
      const date = new Date(transaction.date)
      return (
        date >= firstDay &&
        date.getFullYear() === month.getFullYear() &&
        date.getMonth() === month.getMonth()
      )
    })
    return {
      month: new Intl.DateTimeFormat('en', { month: 'short' }).format(month),
      received: monthTransactions.filter(
        (transaction) => transaction.type === 'Goods received',
      ).length,
      issued: monthTransactions.filter(
        (transaction) => transaction.type === 'Stock issued',
      ).length,
    }
  })
}

function formatCurrency(value: number): string {
  return `ZMW ${value.toLocaleString('en', { maximumFractionDigits: 0 })}`
}

function statusTone(status: string): string {
  const normalizedStatus = status.toLocaleLowerCase()
  if (
    normalizedStatus.includes('await') ||
    normalizedStatus.includes('pending') ||
    normalizedStatus.includes('partial')
  ) {
    return 'amber'
  }
  if (normalizedStatus.includes('today')) return 'blue'
  return 'green'
}

function statusBadge(status: string) {
  return <span className={`status-badge status-badge--${statusTone(status)}`}>{status}</span>
}

function TableViewLink({ to, label = 'View' }: { to: string; label?: string }) {
  return (
    <Link className="dashboard-row-link" to={to}>
      {label}
    </Link>
  )
}

export function DashboardPage() {
  const [dateRange, setDateRange] = useState<DashboardDateRange>('90')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedStore, setSelectedStore] = useState('')
  const [search, setSearch] = useState('')

  const selectedCategories = selectedCategory ? [selectedCategory] : categories
  const selectedItems = useMemo(
    () =>
      inventoryItems.filter((item) =>
        matchesLocation(item, selectedCategory, selectedStore),
      ),
    [selectedCategory, selectedStore],
  )
  const lowStockItems = useMemo(
    () => selectedItems.filter((item) => item.onHand < item.minimum),
    [selectedItems],
  )
  const movements = useMemo(
    () =>
      stockMovements
        .filter(
          (item) =>
            isWithinRange(item.date, dateRange) &&
            matchesLocation(item, selectedCategory, selectedStore),
        )
        .sort((left, right) => right.date.localeCompare(left.date)),
    [dateRange, selectedCategory, selectedStore],
  )
  const requisitions = useMemo(
    () =>
      pendingRequisitions.filter(
        (item) =>
          isWithinRange(item.date, dateRange) &&
          matchesLocation(item, selectedCategory, selectedStore),
      ),
    [dateRange, selectedCategory, selectedStore],
  )
  const approvals = useMemo(
    () =>
      pendingApprovals.filter(
        (item) =>
          isWithinRange(item.date, dateRange) &&
          matchesLocation(item, selectedCategory, selectedStore),
      ),
    [dateRange, selectedCategory, selectedStore],
  )
  const goodsReceipts = useMemo(
    () =>
      pendingGoodsReceipts.filter(
        (item) =>
          isWithinRange(item.date, dateRange) &&
          matchesLocation(item, selectedCategory, selectedStore),
      ),
    [dateRange, selectedCategory, selectedStore],
  )
  const activities = useMemo(
    () =>
      recentSystemActivities.filter(
        (item) =>
          isWithinRange(item.date, dateRange) &&
          matchesLocation(item, selectedCategory, selectedStore),
      ),
    [dateRange, selectedCategory, selectedStore],
  )

  const expiringItems = useMemo<ExpiringItem[]>(
    () =>
      selectedItems
        .filter((item): item is DashboardItem & { expiryDate: string } =>
          Boolean(item.expiryDate),
        )
        .map((item) => ({ ...item, daysRemaining: daysUntil(item.expiryDate) }))
        .filter(
          (item) =>
            item.daysRemaining >= 0 &&
            item.daysRemaining <= Number(dateRange),
        )
        .sort((left, right) => left.daysRemaining - right.daysRemaining),
    [dateRange, selectedItems],
  )

  const searchable = useMemo(() => {
    const query = search.trim()
    const filterRows = <Row extends SearchableRecord>(
      rows: Row[],
    ): Row[] =>
      rows.filter((row) => matchesSearch(query, row.searchText))

    return {
      lowStock: filterRows(
        lowStockItems.map((item) => ({
          ...item,
          searchText: `${item.sku} ${item.name} ${item.category} ${item.store}`,
        })),
      ),
      expiring: filterRows(
        expiringItems.map((item) => ({
          ...item,
          searchText: `${item.sku} ${item.name} ${item.category} ${item.store}`,
        })),
      ),
      movements: filterRows(
        movements.map((item) => ({
          ...item,
          searchText: `${item.reference} ${item.type} ${item.item} ${item.category} ${item.store} ${item.user}`,
        })),
      ),
      requisitions: filterRows(
        requisitions.map((item) => ({
          ...item,
          searchText: `${item.reference} ${item.department} ${item.category} ${item.store} ${item.requestedBy} ${item.status}`,
        })),
      ),
      receipts: filterRows(
        goodsReceipts.map((item) => ({
          ...item,
          searchText: `${item.reference} ${item.supplier} ${item.category} ${item.store} ${item.status}`,
        })),
      ),
      activities: filterRows(
        activities.map((item) => ({
          ...item,
          searchText: `${item.activity} ${item.actor} ${item.module} ${item.category} ${item.store}`,
        })),
      ),
    }
  }, [
    activities,
    expiringItems,
    goodsReceipts,
    lowStockItems,
    movements,
    requisitions,
    search,
  ])

  const stockValue = selectedItems.reduce(
    (sum, item) => sum + item.onHand * item.unitValueZmw,
    0,
  )
  const categoryCount = new Set(selectedItems.map((item) => item.category)).size
  const chartStockLevels = getStockLevels(selectedItems, selectedCategories)
  const chartCategoryDistribution = getCategoryDistribution(
    selectedItems,
    selectedCategories,
  )
  const monthlyMovement = getMonthlyMovement(movements, dateRange)
  const periodLabel = dateRange === '30' ? 'Last 30 days' : `Last ${dateRange} days`

  const lowStockColumns: DashboardColumn<(typeof searchable.lowStock)[number]>[] = [
    {
      key: 'item',
      label: 'ITEM',
      render: (item) => (
        <div className="dashboard-table__primary">
          <strong>{item.name}</strong>
          <span>{item.sku}</span>
        </div>
      ),
    },
    { key: 'category', label: 'CATEGORY', render: (item) => item.category },
    { key: 'store', label: 'STORE', render: (item) => item.store },
    {
      key: 'level',
      label: 'ON HAND',
      render: (item) => (
        <span className="dashboard-table__low-level">
          {item.onHand} {item.unit}
        </span>
      ),
    },
    { key: 'minimum', label: 'MINIMUM', render: (item) => `${item.minimum} ${item.unit}` },
    {
      key: 'action',
      label: '',
      className: 'dashboard-table__action',
      render: () => <TableViewLink to="/inventory" />,
    },
  ]

  const expiringColumns: DashboardColumn<(typeof searchable.expiring)[number]>[] = [
    {
      key: 'item',
      label: 'ITEM',
      render: (item) => (
        <div className="dashboard-table__primary">
          <strong>{item.name}</strong>
          <span>{item.sku}</span>
        </div>
      ),
    },
    { key: 'store', label: 'STORE', render: (item) => item.store },
    {
      key: 'expiry',
      label: 'BEST BEFORE',
      render: (item) => (
        <div className="dashboard-table__primary">
          <strong>{formatDashboardDate(item.expiryDate)}</strong>
          <span>{item.daysRemaining} days remaining</span>
        </div>
      ),
    },
    {
      key: 'action',
      label: '',
      className: 'dashboard-table__action',
      render: () => <TableViewLink to="/quarantine-disposal" />,
    },
  ]

  const movementColumns: DashboardColumn<(typeof searchable.movements)[number]>[] = [
    {
      key: 'date',
      label: 'DATE',
      render: (item) => formatDashboardDate(item.date),
    },
    {
      key: 'reference',
      label: 'REFERENCE',
      render: (item) => <span className="dashboard-table__reference">{item.reference}</span>,
    },
    {
      key: 'movement',
      label: 'MOVEMENT',
      render: (item) => (
        <div className="dashboard-table__primary">
          <strong>{item.type}</strong>
          <span>{item.item}</span>
        </div>
      ),
    },
    { key: 'store', label: 'STORE', render: (item) => item.store },
    {
      key: 'quantity',
      label: 'QTY',
      render: (item) => {
        const unit = inventoryItems.find(
          (inventoryItem) => inventoryItem.name === item.item,
        )?.unit
        return unit ? `${item.quantity} ${unit}` : `${item.quantity} items`
      },
    },
    {
      key: 'action',
      label: '',
      className: 'dashboard-table__action',
      render: (item) => (
        <TableViewLink
          to={
            item.type === 'Goods received'
              ? '/goods-receiving'
              : item.type === 'Stock issued'
                ? '/stock-issuing'
                : '/stock-transfers'
          }
        />
      ),
    },
  ]

  const requisitionColumns: DashboardColumn<
    (typeof searchable.requisitions)[number]
  >[] = [
    {
      key: 'reference',
      label: 'REFERENCE',
      render: (item) => <span className="dashboard-table__reference">{item.reference}</span>,
    },
    {
      key: 'department',
      label: 'DEPARTMENT',
      render: (item) => (
        <div className="dashboard-table__primary">
          <strong>{item.department}</strong>
          <span>By {item.requestedBy}</span>
        </div>
      ),
    },
    { key: 'store', label: 'STORE', render: (item) => item.store },
    { key: 'date', label: 'SUBMITTED', render: (item) => formatDashboardDate(item.date) },
    { key: 'status', label: 'STATUS', render: (item) => statusBadge(item.status) },
    {
      key: 'action',
      label: '',
      className: 'dashboard-table__action',
      render: () => <TableViewLink to="/requisitions" />,
    },
  ]

  const receiptColumns: DashboardColumn<(typeof searchable.receipts)[number]>[] = [
    {
      key: 'reference',
      label: 'PURCHASE ORDER',
      render: (item) => <span className="dashboard-table__reference">{item.reference}</span>,
    },
    {
      key: 'supplier',
      label: 'SUPPLIER',
      render: (item) => (
        <div className="dashboard-table__primary">
          <strong>{item.supplier}</strong>
          <span>{item.store}</span>
        </div>
      ),
    },
    { key: 'date', label: 'EXPECTED', render: (item) => formatDashboardDate(item.date) },
    { key: 'status', label: 'STATUS', render: (item) => statusBadge(item.status) },
    {
      key: 'action',
      label: '',
      className: 'dashboard-table__action',
      render: () => <TableViewLink to="/goods-receiving" />,
    },
  ]

  const activityColumns: DashboardColumn<
    (typeof searchable.activities)[number]
  >[] = [
    {
      key: 'activity',
      label: 'ACTIVITY',
      render: (item) => (
        <div className="dashboard-table__primary">
          <strong>{item.activity}</strong>
          <span>{item.module}</span>
        </div>
      ),
    },
    { key: 'actor', label: 'PERFORMED BY', render: (item) => item.actor },
    { key: 'store', label: 'STORE', render: (item) => item.store },
    { key: 'date', label: 'DATE', render: (item) => formatDashboardDate(item.date) },
    {
      key: 'action',
      label: '',
      className: 'dashboard-table__action',
      render: () => <TableViewLink to="/audit-logs" />,
    },
  ]

  return (
    <div className="page dashboard-page">
      <div className="page-heading dashboard-heading">
        <div>
          <div className="eyebrow">OVERVIEW</div>
          <h1>Stores dashboard</h1>
          <p>Monitor stock, task queues, and store activity at a glance.</p>
        </div>
        <span className="demo-tag demo-tag--large">
          <span /> {dashboardDataSource === 'mock' ? 'DEMO DATA' : 'LIVE DATA'}
        </span>
      </div>

      <PageState
        kind="success"
        title="Sample dashboard data"
        description="Figures and records are illustrative CLZ examples, not live API data. Dashboard filters apply to the sample records."
      />

      <DashboardFilters
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        categories={categories}
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
        stores={stores}
        selectedStore={selectedStore}
        onStoreChange={setSelectedStore}
        search={search}
        onSearchChange={setSearch}
      />

      <section className="dashboard-metric-grid" aria-label="Inventory summary">
        <DashboardMetricCard
          label="Total registered items"
          value={selectedItems.length.toLocaleString()}
          detail="In the current selection"
          href="/inventory"
          icon={Boxes}
          tone="green"
        />
        <DashboardMetricCard
          label="Stock categories"
          value={categoryCount.toLocaleString()}
          detail="Categories represented"
          href="/categories"
          icon={Tags}
          tone="blue"
        />
        {stockValuationEnabled && (
          <DashboardMetricCard
            label="Total stock value"
            value={formatCurrency(stockValue)}
            detail="Illustrative ZMW valuation"
            href="/reports"
            icon={CircleDollarSign}
            tone="purple"
          />
        )}
        <DashboardMetricCard
          label="Below minimum stock"
          value={lowStockItems.length.toLocaleString()}
          detail="Items for review"
          href="/low-stock"
          icon={TriangleAlert}
          tone="amber"
        />
        <DashboardMetricCard
          label="Pending requisitions"
          value={requisitions.length.toLocaleString()}
          detail={periodLabel}
          href="/requisitions"
          icon={ClipboardList}
          tone="blue"
        />
        <DashboardMetricCard
          label="Procurement approvals"
          value={approvals.length.toLocaleString()}
          detail={`Pending · ${periodLabel.toLowerCase()}`}
          href="/procurement-approvals"
          icon={ShieldCheck}
          tone="purple"
        />
        <DashboardMetricCard
          label="Pending goods receipts"
          value={goodsReceipts.length.toLocaleString()}
          detail={periodLabel}
          href="/goods-receiving"
          icon={PackageCheck}
          tone="green"
        />
      </section>

      <section className="dashboard-charts-grid" aria-label="Stock overview charts">
        <StockLevelsChart data={chartStockLevels} />
        <CategoryDistributionChart data={chartCategoryDistribution} />
      </section>

      <MonthlyMovementChart data={monthlyMovement} periodLabel={periodLabel} />

      <section className="dashboard-tables-grid" aria-label="Stock alerts">
        <DashboardTable
          title="Low-stock items"
          subtitle="On-hand quantity is below the item's listed minimum"
          viewHref="/low-stock"
          columns={lowStockColumns}
          rows={searchable.lowStock.slice(0, 5)}
          emptyMessage="No low-stock items match the current filters."
        />
        <DashboardTable
          title="Expiring stock alerts"
          subtitle={`Items with a recorded expiry in the next ${dateRange} days`}
          viewHref="/quarantine-disposal"
          columns={expiringColumns}
          rows={searchable.expiring.slice(0, 5)}
          emptyMessage="No expiring items match the current filters."
        />
      </section>

      <section className="dashboard-tables-grid" aria-label="Work queues and stock movements">
        <DashboardTable
          title="Pending requisitions"
          subtitle={`${searchable.requisitions.length} matching sample request${searchable.requisitions.length === 1 ? '' : 's'}`}
          viewHref="/requisitions"
          columns={requisitionColumns}
          rows={searchable.requisitions.slice(0, 5)}
          emptyMessage="No pending requisitions match the current filters."
        />
        <DashboardTable
          title="Pending goods receipts"
          subtitle={`${searchable.receipts.length} matching sample purchase order${searchable.receipts.length === 1 ? '' : 's'} awaiting receipt`}
          viewHref="/goods-receiving"
          columns={receiptColumns}
          rows={searchable.receipts.slice(0, 5)}
          emptyMessage="No pending goods receipts match the current filters."
        />
      </section>

      <DashboardTable
        title="Recent stock movements"
        subtitle="Receipts, issues, and transfers within the selected period"
        viewHref="/stock-issuing"
        columns={movementColumns}
        rows={searchable.movements.slice(0, 6)}
        emptyMessage="No stock movements match the current filters."
        className="dashboard-table-full"
      />

      <DashboardTable
        title="Recent system activities"
        subtitle="Sample activity log entries for the selected stores and period"
        viewHref="/audit-logs"
        columns={activityColumns}
        rows={searchable.activities.slice(0, 5)}
        emptyMessage="No system activities match the current filters."
        className="dashboard-table-full"
      />

      <div className="dashboard-note">
        <span>Stock valuation card:</span> {stockValuationEnabled ? 'enabled for this demo' : 'not enabled'}.
        Live values and any valuation rules must come from the connected CLZ API.
        <Link to="/settings">System settings</Link>
      </div>
    </div>
  )
}
