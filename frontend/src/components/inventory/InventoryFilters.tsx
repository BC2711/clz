import { Search, X } from 'lucide-react'

interface InventoryFiltersProps {
  search: string
  onSearchChange: (value: string) => void
  category: string
  onCategoryChange: (value: string) => void
  categories: string[]
  store: string
  onStoreChange: (value: string) => void
  stores: string[]
  lowStockOnly: boolean
  onLowStockChange: (value: boolean) => void
  onClear: () => void
}

export function InventoryFilters({
  search,
  onSearchChange,
  category,
  onCategoryChange,
  categories,
  store,
  onStoreChange,
  stores,
  lowStockOnly,
  onLowStockChange,
  onClear,
}: InventoryFiltersProps) {
  const hasFilters = Boolean(search || category || store || lowStockOnly)

  return (
    <section className="inventory-filters panel" aria-label="Inventory filters">
      <label className="inventory-search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">Search by part number or description</span>
        <input
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search part number or description"
        />
        {search && (
          <button
            type="button"
            className="inventory-search__clear"
            aria-label="Clear inventory search"
            onClick={() => onSearchChange('')}
          >
            <X size={15} />
          </button>
        )}
      </label>

      <label className="inventory-select">
        <span>Category</span>
        <select
          value={category}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          <option value="">All categories</option>
          {categories.map((option) => (
            <option value={option} key={option}>{option}</option>
          ))}
        </select>
      </label>

      <label className="inventory-select">
        <span>Store</span>
        <select
          value={store}
          onChange={(event) => onStoreChange(event.target.value)}
        >
          <option value="">All stores</option>
          {stores.map((option) => (
            <option value={option} key={option}>{option}</option>
          ))}
        </select>
      </label>

      <label className="inventory-low-stock-toggle">
        <input
          type="checkbox"
          checked={lowStockOnly}
          onChange={(event) => onLowStockChange(event.target.checked)}
        />
        <span>Low stock only</span>
      </label>

      {hasFilters && (
        <button className="inventory-clear-filters" type="button" onClick={onClear}>
          Clear filters
        </button>
      )}
    </section>
  )
}
