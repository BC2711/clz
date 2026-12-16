import { CalendarDays, Search, Tags, Warehouse, X } from 'lucide-react'
import type { DashboardDateRange } from '../../data/mockDashboard'

interface DashboardFiltersProps {
  dateRange: DashboardDateRange
  onDateRangeChange: (value: DashboardDateRange) => void
  categories: Array<{ id: string; name: string }>
  selectedCategory: string
  onCategoryChange: (value: string) => void
  stores: Array<{ id: string; name: string }>
  selectedStore: string
  onStoreChange: (value: string) => void
  search: string
  onSearchChange: (value: string) => void
}

export function DashboardFilters({
  dateRange,
  onDateRangeChange,
  categories,
  selectedCategory,
  onCategoryChange,
  stores,
  selectedStore,
  onStoreChange,
  search,
  onSearchChange,
}: DashboardFiltersProps) {
  return (
    <section className="dashboard-toolbar panel" aria-label="Dashboard filters">
      <div className="dashboard-search">
        <Search size={16} aria-hidden="true" />
        <label className="sr-only" htmlFor="dashboard-search-input">
          Search dashboard tables
        </label>
        <input
          id="dashboard-search-input"
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search items, references, people..."
        />
        {search && (
          <button
            type="button"
            className="dashboard-search__clear"
            aria-label="Clear search"
            onClick={() => onSearchChange('')}
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div className="dashboard-toolbar__filters">
        <label className="dashboard-filter">
          <CalendarDays size={15} aria-hidden="true" />
          <span className="sr-only">Date range</span>
          <select
            value={dateRange}
            onChange={(event) =>
              onDateRangeChange(event.target.value as DashboardDateRange)
            }
          >
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="180">Last 180 days</option>
          </select>
        </label>

        <label className="dashboard-filter">
          <Tags size={15} aria-hidden="true" />
          <span className="sr-only">Category</span>
          <select
            value={selectedCategory}
            onChange={(event) => onCategoryChange(event.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option value={category.id} key={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>

        <label className="dashboard-filter">
          <Warehouse size={15} aria-hidden="true" />
          <span className="sr-only">Store</span>
          <select
            value={selectedStore}
            onChange={(event) => onStoreChange(event.target.value)}
          >
            <option value="">All stores</option>
            {stores.map((store) => (
              <option value={store.id} key={store.id}>
                {store.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  )
}
