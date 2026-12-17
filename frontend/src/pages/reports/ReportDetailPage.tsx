import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowDownToLine,
  ArrowLeft,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import { usePermissions } from '../../context/usePermissions'
import { reportDefinitions } from '../../data/reportDefinitions'
import { reportIds } from '../../data/demoPermissions'
import { ApiError } from '../../services/api/client'
import {
  downloadReport,
  getReportPage,
  reportNameById,
  type ReportFilters,
  type ReportFormat,
  type ReportRow,
} from '../../services/api/reports'
import {
  getInventoryCategories,
  getInventoryStores,
} from '../../services/api/inventory'

const pageSize = 20

function isReportId(value: string | undefined): value is (typeof reportIds)[number] {
  return reportIds.some((id) => id === value)
}

function formatValue(value: ReportRow[string]): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return value.toLocaleString()
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
  }
  return value
}

function columnLabel(key: string): string {
  return key
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function ReportDetailPage() {
  const { reportId: requestedReportId } = useParams()
  const validReportId = isReportId(requestedReportId)
  const reportId = validReportId ? requestedReportId : 'current-stock'
  const report = reportDefinitions[reportId]
  const { user } = useAuth()
  const { can, hasPermission } = usePermissions()
  const canRead = can(report.permission)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [departmentId, setDepartmentId] = useState(
    user?.department_ids.length === 1 ? user.department_ids[0] : '',
  )
  const [storeId, setStoreId] = useState('')
  const [page, setPage] = useState(1)
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState<ReportFormat | null>(null)
  const canFilterDates = !['current-stock', 'low-stock'].includes(reportId)
  const filters = useMemo<ReportFilters>(
    () => ({
      ...(canFilterDates && dateFrom ? { startDate: dateFrom } : {}),
      ...(canFilterDates && dateTo ? { endDate: dateTo } : {}),
      ...(report.filters.category && categoryId ? { categoryId } : {}),
      ...(report.filters.department && departmentId ? { departmentId } : {}),
      ...(report.filters.store && storeId ? { storeId } : {}),
    }),
    [
      canFilterDates,
      dateFrom,
      dateTo,
      report.filters.category,
      report.filters.department,
      report.filters.store,
      categoryId,
      departmentId,
      storeId,
    ],
  )
  const reportQuery = useQuery({
    queryKey: ['reports', reportNameById[reportId], filters, page],
    queryFn: ({ signal }) =>
      getReportPage(
        reportNameById[reportId],
        filters,
        { offset: (page - 1) * pageSize, limit: pageSize },
        signal,
      ),
    enabled: canRead && !(dateFrom && dateTo && dateFrom > dateTo),
  })
  const categoriesQuery = useQuery({
    queryKey: ['report-filters', 'categories'],
    queryFn: ({ signal }) => getInventoryCategories(false, signal),
    enabled: canRead && Boolean(report.filters.category),
  })
  const storesQuery = useQuery({
    queryKey: ['report-filters', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
    enabled: canRead && Boolean(report.filters.store),
  })
  const result = reportQuery.data
  const pageCount = Math.max(1, Math.ceil((result?.total ?? 0) / pageSize))
  const canExport = reportId !== 'user-activity' || hasPermission('audit_logs:export')
  const categoryCatalogForbidden =
    categoriesQuery.error instanceof ApiError && categoriesQuery.error.status === 403
  const storeCatalogForbidden =
    storesQuery.error instanceof ApiError && storesQuery.error.status === 403
  const unexpectedFilterError =
    (categoriesQuery.error && !categoryCatalogForbidden) ||
    (storesQuery.error && !storeCatalogForbidden)

  async function handleExport(format: ReportFormat) {
    setExportError('')
    setExporting(format)
    try {
      await downloadReport(reportNameById[reportId], filters, format)
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : 'The report could not be exported.',
      )
    } finally {
      setExporting(null)
    }
  }

  function resetFilters() {
    setDateFrom('')
    setDateTo('')
    setCategoryId('')
    setDepartmentId(user?.department_ids.length === 1 ? user.department_ids[0] : '')
    setStoreId('')
    setPage(1)
  }

  const hasFilters = Boolean(dateFrom || dateTo || categoryId || departmentId || storeId)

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
          <div className="eyebrow">LIVE REPORT</div>
          <h1>{report.title}</h1>
          <p>{report.description}</p>
        </div>
        <div className="report-export-actions">
          {canExport && (
            <>
              <button
                className="inventory-button inventory-button--secondary"
                type="button"
                disabled={!canRead || exporting !== null || Boolean(dateFrom && dateTo && dateFrom > dateTo)}
                onClick={() => void handleExport('csv')}
              >
                <ArrowDownToLine size={15} /> {exporting === 'csv' ? 'Exporting…' : 'CSV'}
              </button>
              <button
                className="inventory-button inventory-button--secondary"
                type="button"
                disabled={!canRead || exporting !== null || Boolean(dateFrom && dateTo && dateFrom > dateTo)}
                onClick={() => void handleExport('xlsx')}
              >
                <FileSpreadsheet size={15} /> {exporting === 'xlsx' ? 'Exporting…' : 'Excel'}
              </button>
              <button
                className="inventory-button inventory-button--secondary"
                type="button"
                disabled={!canRead || exporting !== null || Boolean(dateFrom && dateTo && dateFrom > dateTo)}
                onClick={() => void handleExport('pdf')}
              >
                <FileText size={15} /> {exporting === 'pdf' ? 'Exporting…' : 'PDF'}
              </button>
            </>
          )}
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={() => window.print()}
          >
            <Printer size={15} /> Print
          </button>
        </div>
      </div>

      {exportError && <PageState kind="error" title="Export failed" description={exportError} />}
      {dateFrom && dateTo && dateFrom > dateTo && (
        <PageState kind="error" title="Invalid date range" description="The start date must be on or before the end date." />
      )}
      {!canRead && (
        <PageState kind="error" title="Report access required" description="Your account does not have permission to view this report." />
      )}
      {reportQuery.error && (
        <PageState
          kind="error"
          title="Report could not be loaded"
          description={reportQuery.error instanceof Error ? reportQuery.error.message : 'The reporting service returned an error.'}
        />
      )}

      <section className="report-filters transaction-panel" aria-label="Report filters">
        {canFilterDates && (
          <>
            <label>
              <span>From</span>
              <input aria-label="Start date" type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(1) }} />
            </label>
            <label>
              <span>To</span>
              <input aria-label="To date" type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setPage(1) }} />
            </label>
          </>
        )}
        {report.filters.category && (
          <label>
            <span>Category</span>
            {categoryCatalogForbidden ? (
              <input aria-label="Category ID" value={categoryId} placeholder="Filter by category ID" onChange={(event) => { setCategoryId(event.target.value.trim()); setPage(1) }} />
            ) : (
              <select value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(1) }}>
                <option value="">All categories</option>
                {(categoriesQuery.data ?? []).map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
            )}
          </label>
        )}
        {report.filters.department && (
          <label>
            <span>Department ID</span>
            <input aria-label="Department ID" value={departmentId} placeholder="Filter by department ID" onChange={(event) => { setDepartmentId(event.target.value.trim()); setPage(1) }} />
          </label>
        )}
        {report.filters.store && (
          <label>
            <span>Store</span>
            {storeCatalogForbidden ? (
              <input aria-label="Store ID" value={storeId} placeholder="Filter by store ID" onChange={(event) => { setStoreId(event.target.value.trim()); setPage(1) }} />
            ) : (
              <select value={storeId} onChange={(event) => { setStoreId(event.target.value); setPage(1) }}>
                <option value="">All stores</option>
                {(storesQuery.data ?? []).map((store) => (
                  <option key={store.id} value={store.id}>{store.name}</option>
                ))}
              </select>
            )}
          </label>
        )}
        {hasFilters && (
          <button className="inventory-clear-filters" type="button" onClick={resetFilters}>
            Clear filters
          </button>
        )}
      </section>

      {unexpectedFilterError && (
        <PageState
          kind="error"
          title="Report filter options could not be loaded"
          description="You may still enter a department ID. Category and store filters require access to the corresponding catalogs."
        />
      )}

      <section className="transaction-panel report-table-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">BACKEND REPORT</span>
            <h2>{(result?.total ?? 0).toLocaleString()} records</h2>
            <p>Filters and pagination are applied by the reporting API.</p>
          </div>
        </div>
        {reportQuery.isPending ? (
          <PageState kind="loading" title="Loading report" />
        ) : result?.rows.length ? (
          <>
            <div className="transaction-table-scroll">
              <table className="transaction-table report-table">
                <thead>
                  <tr>{result.columns.map((column) => <th scope="col" key={column}>{columnLabel(column)}</th>)}</tr>
                </thead>
                <tbody>
                  {result.rows.map((row, index) => (
                    <tr key={`${String(row.reference ?? row.part_number ?? '')}-${result.offset + index}`}>
                      {result.columns.map((column) => <td key={column}>{formatValue(row[column])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="report-pagination">
              <span>Showing {result.offset + 1}–{Math.min(result.offset + result.rows.length, result.total)} of {result.total.toLocaleString()}</span>
              <div>
                <button className="inventory-button inventory-button--secondary" type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
                <span>Page {page} of {pageCount}</span>
                <button className="inventory-button inventory-button--secondary" type="button" disabled={page >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next</button>
              </div>
            </div>
          </>
        ) : (
          <PageState
            kind={result?.rows.length === 0 ? 'empty' : 'success'}
            title={result?.rows.length === 0 ? 'No matching report rows' : 'No records available'}
            description={result?.rows.length === 0 ? 'Change or clear the selected filters to see matching records.' : 'No records are available for this report.'}
          />
        )}
      </section>
    </div>
  )
}
