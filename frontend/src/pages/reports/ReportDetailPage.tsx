import { useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useAdmin } from '../../context/useAdmin'
import { useInventory } from '../../context/useInventory'
import { useQuarantine } from '../../context/useQuarantine'
import { useRequisitions } from '../../context/useRequisitions'
import { useStockTransactions } from '../../context/useStockTransactions'
import { useStocktakes } from '../../context/useStocktakes'
import {
  reportDefinitions,
  type ReportColumn,
} from '../../data/reportDefinitions'
import { reportIds } from '../../data/demoPermissions'
import { buildReportRows, type ReportRow } from '../../data/reportRows'

const pageSize = 20

function isReportId(value: string | undefined): value is (typeof reportIds)[number] {
  return reportIds.some((id) => id === value)
}

function rowValue(row: ReportRow, key: string): string | number {
  const value = row[key as keyof ReportRow]
  return typeof value === 'string' || typeof value === 'number' ? value : ''
}

function formatValue(value: string | number): string {
  if (typeof value !== 'string') return value.toLocaleString()
  if (!value) return '—'
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
  }
  return value
}

export function ReportDetailPage() {
  const { reportId: requestedReportId } = useParams()
  const validReportId = isReportId(requestedReportId)
  const reportId = validReportId ? requestedReportId : 'current-stock'
  const { items } = useInventory()
  const { requisitions } = useRequisitions()
  const { goodsReceipts, stockReturns, stockTransfers } = useStockTransactions()
  const { stocktakes } = useStocktakes()
  const { records } = useQuarantine()
  const { auditLogs } = useAdmin()
  const [search, setSearch] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [category, setCategory] = useState('')
  const [department, setDepartment] = useState('')
  const [store, setStore] = useState('')
  const [page, setPage] = useState(1)
  const [exportError, setExportError] = useState('')

  const rows = useMemo(
    () =>
      buildReportRows(reportId, {
        inventory: items,
        requisitions,
        receipts: goodsReceipts,
        stockReturns,
        stockTransfers,
        stocktakes,
        quarantineRecords: records,
        auditLogs,
      }),
    [
      reportId,
      items,
      requisitions,
      goodsReceipts,
      stockReturns,
      stockTransfers,
      stocktakes,
      records,
      auditLogs,
    ],
  )
  const categoryOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.category).filter((value): value is string => Boolean(value)))].sort(),
    [rows],
  )
  const storeOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.store).filter((value): value is string => Boolean(value)))].sort(),
    [rows],
  )
  const report = reportDefinitions[reportId]
  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return rows.filter((row) => {
      const rowDate = row.date.slice(0, 10)
      const matchesSearch =
        !query ||
        Object.values(row).some((value) =>
          String(value ?? '')
            .toLocaleLowerCase()
            .includes(query),
        )
      return (
        matchesSearch &&
        (!dateFrom || rowDate >= dateFrom) &&
        (!dateTo || rowDate <= dateTo) &&
        (!category || row.category === category) &&
        (!department || row.department === department) &&
        (!store || row.store === store)
      )
    })
  }, [rows, search, dateFrom, dateTo, category, department, store])
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const visibleRows = filteredRows.slice((page - 1) * pageSize, page * pageSize)

  async function handleExport(action: 'csv' | 'excel' | 'pdf') {
    setExportError('')
    try {
      const { exportReportCsv, exportReportExcel, exportReportPdf } = await import(
        '../../services/reports/exportReport'
      )
      if (action === 'csv')
        exportReportCsv(report.title, report.columns, filteredRows)
      if (action === 'pdf')
        await exportReportPdf(report.title, report.columns, filteredRows)
      if (action === 'excel')
        await exportReportExcel(report.title, report.columns, filteredRows)
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : 'The report could not be exported.',
      )
    }
  }

  function resetFilters() {
    setSearch('')
    setDateFrom('')
    setDateTo('')
    setCategory('')
    setDepartment('')
    setStore('')
    setPage(1)
  }

  const hasFilters = Boolean(
    search || dateFrom || dateTo || category || department || store,
  )

  if (!validReportId) {
    return (
      <div className="page workflow-page">
        <PageState
          kind="error"
          title="Report not found"
          description="Choose a report from the reporting workspace."
        />
        <Link className="inventory-button inventory-button--secondary" to="/reports">
          <ArrowLeft size={15} /> Back to reports
        </Link>
      </div>
    )
  }

  return (
    <div className="page workflow-page report-detail-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <Link className="report-back-link" to="/reports">
            <ArrowLeft size={14} /> All reports
          </Link>
          <div className="eyebrow">REPORT · ILLUSTRATIVE DATA</div>
          <h1>{report.title}</h1>
          <p>{report.description}</p>
        </div>
        <div className="report-export-actions">
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => void handleExport('csv')}
          >
            <ArrowDownToLine size={15} /> CSV
          </button>
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => void handleExport('excel')}
          >
            <FileSpreadsheet size={15} /> Excel
          </button>
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => void handleExport('pdf')}
          >
            <FileText size={15} /> PDF
          </button>
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => window.print()}
          >
            <Printer size={15} /> Print
          </button>
        </div>
      </div>

      {exportError && (
        <PageState
          kind="error"
          title="Export failed"
          description={exportError}
        />
      )}

      <section className="report-filters transaction-panel" aria-label="Report filters">
        <label className="report-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search report rows</span>
          <input
            type="search"
            value={search}
            placeholder="Search report"
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
          />
        </label>
        <label>
          <span>From</span>
          <input
            aria-label="Start date"
            type="date"
            value={dateFrom}
            onChange={(event) => {
              setDateFrom(event.target.value)
              setPage(1)
            }}
          />
        </label>
        <label>
          <span>To</span>
          <input
            aria-label="End date"
            type="date"
            value={dateTo}
            onChange={(event) => {
              setDateTo(event.target.value)
              setPage(1)
            }}
          />
        </label>
        {report.filters.category && (
          <label>
            <span>Category</span>
            <select
              value={category}
              onChange={(event) => {
                setCategory(event.target.value)
                setPage(1)
              }}
            >
              <option value="">All categories</option>
              {categoryOptions.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        )}
        {report.filters.department && (
          <label>
            <span>Department</span>
            <select
              value={department}
              onChange={(event) => {
                setDepartment(event.target.value)
                setPage(1)
              }}
            >
              <option value="">All departments</option>
              {[...new Set(rows.map((row) => row.department).filter(Boolean))].map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </select>
          </label>
        )}
        {report.filters.store && (
          <label>
            <span>Store</span>
            <select
              value={store}
              onChange={(event) => {
                setStore(event.target.value)
                setPage(1)
              }}
            >
              <option value="">All stores</option>
              {storeOptions.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        )}
        {hasFilters && (
          <button
            className="inventory-clear-filters"
            type="button"
            onClick={resetFilters}
          >
            Clear filters
          </button>
        )}
      </section>

      <section className="transaction-panel report-table-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">FILTERED REPORT</span>
            <h2>{filteredRows.length.toLocaleString()} records</h2>
            <p>Exports include all matching rows, not only the current page.</p>
          </div>
        </div>
        {filteredRows.length ? (
          <>
            <div className="transaction-table-scroll">
              <table className="transaction-table report-table">
                <thead>
                  <tr>
                    {report.columns.map((column: ReportColumn) => (
                      <th scope="col" key={column.key}>
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => (
                    <tr key={row.id}>
                      {report.columns.map((column) => (
                        <td key={column.key}>
                          {formatValue(rowValue(row, column.key))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="report-pagination">
              <span>
                Showing {Math.min((page - 1) * pageSize + 1, filteredRows.length)}–
                {Math.min(page * pageSize, filteredRows.length)} of{' '}
                {filteredRows.length}
              </span>
              <div>
                <button
                  className="inventory-button inventory-button--secondary"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {page} of {pageCount}
                </span>
                <button
                  className="inventory-button inventory-button--secondary"
                  type="button"
                  disabled={page >= pageCount}
                  onClick={() =>
                    setPage((current) => Math.min(pageCount, current + 1))
                  }
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : (
          <PageState
            kind={rows.length ? 'empty' : 'success'}
            title={rows.length ? 'No matching report rows' : 'No records available'}
            description={
              rows.length
                ? 'Change or clear the selected filters to see matching records.'
                : 'No records exist in the current illustrative data for this report.'
            }
          />
        )}
      </section>
    </div>
  )
}
