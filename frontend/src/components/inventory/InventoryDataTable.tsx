import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp, ChevronsUpDown } from 'lucide-react'

export type InventorySortDirection = 'asc' | 'desc'

export interface InventoryColumn<Row> {
  key: string
  label: string
  render: (row: Row) => ReactNode
  sortValue?: (row: Row) => string | number
  className?: string
}

interface InventoryDataTableProps<Row> {
  columns: InventoryColumn<Row>[]
  rows: Row[]
  emptyMessage: string
  sortKey?: string
  sortDirection?: InventorySortDirection
  onSort?: (column: InventoryColumn<Row>) => void
  rowKey: (row: Row) => string
  caption?: string
  className?: string
}

export function InventoryDataTable<Row>({
  columns,
  rows,
  emptyMessage,
  sortKey,
  sortDirection,
  onSort,
  rowKey,
  caption,
  className = '',
}: InventoryDataTableProps<Row>) {
  return (
    <div className={`inventory-table-scroll ${className}`}>
      <table className="inventory-table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => {
              const isSorted = column.key === sortKey
              const SortIcon = isSorted
                ? sortDirection === 'asc'
                  ? ChevronUp
                  : ChevronDown
                : ChevronsUpDown

              return (
                <th
                  scope="col"
                  className={column.className}
                  aria-sort={
                    column.sortValue && isSorted
                      ? sortDirection === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                  key={column.key}
                >
                  {column.sortValue && onSort ? (
                    <button
                      type="button"
                      className="inventory-table__sort"
                      onClick={() => onSort(column)}
                    >
                      {column.label}
                      <SortIcon size={13} aria-hidden="true" />
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length > 0 ? (
            rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td className={column.className} key={column.key}>
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td className="inventory-table__empty" colSpan={columns.length}>
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
