import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

export interface DashboardColumn<Row> {
  key: string
  label: string
  render: (row: Row) => ReactNode
  className?: string
}

interface DashboardTableProps<Row extends { id: string }> {
  title: string
  subtitle: string
  viewHref: string
  viewLabel?: string
  columns: DashboardColumn<Row>[]
  rows: Row[]
  emptyMessage: string
  className?: string
}

export function DashboardTable<Row extends { id: string }>({
  title,
  subtitle,
  viewHref,
  viewLabel = 'View all',
  columns,
  rows,
  emptyMessage,
  className = '',
}: DashboardTableProps<Row>) {
  return (
    <article className={`panel dashboard-table-panel ${className}`}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <Link to={viewHref} className="text-link">
          {viewLabel} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <div className="dashboard-table-scroll">
        <table className="dashboard-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th scope="col" className={column.className} key={column.key}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.map((row) => (
                <tr key={row.id}>
                  {columns.map((column) => (
                    <td className={column.className} key={column.key}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length} className="dashboard-table__empty">
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </article>
  )
}
