import { apiClient, apiRequest } from './client'
import type { ReportId } from '../../data/demoPermissions'

export type ReportName =
  | 'current-stock'
  | 'departmental-stock'
  | 'stock-movements'
  | 'goods-received'
  | 'stock-issuing'
  | 'outstanding-requisitions'
  | 'approved-rejected-requisitions'
  | 'low-stock'
  | 'stocktake-variance'
  | 'expired-damaged-stock'
  | 'disposals'
  | 'user-activity'

export type ReportFormat = 'csv' | 'xlsx' | 'pdf'
export type ReportRow = Record<string, string | number | boolean | null>

export interface ReportFilters {
  startDate?: string
  endDate?: string
  categoryId?: string
  departmentId?: string
  storeId?: string
  itemId?: string
  transactionType?: string
}

export interface ReportPagination {
  offset?: number
  limit?: number
}

export interface ReportPage {
  report: ReportName
  generated_at: string
  filters: Record<string, unknown>
  columns: string[]
  rows: ReportRow[]
  offset: number
  limit: number
  total: number
}

export const reportNameById: Record<ReportId, ReportName> = {
  'current-stock': 'current-stock',
  'departmental-stock': 'departmental-stock',
  'stock-movements': 'stock-movements',
  'goods-received': 'goods-received',
  'stock-issuing': 'stock-issuing',
  'outstanding-requisitions': 'outstanding-requisitions',
  'requisition-decisions': 'approved-rejected-requisitions',
  'low-stock': 'low-stock',
  'stocktake-variances': 'stocktake-variance',
  'expired-damaged': 'expired-damaged-stock',
  'disposal-records': 'disposals',
  'user-activity': 'user-activity',
}

function reportParams(
  filters: ReportFilters = {},
  pagination: ReportPagination = {},
  format: ReportFormat | 'json' = 'json',
): Record<string, string | number> {
  const params: Record<string, string | number> = {
    start_date: filters.startDate ?? '',
    end_date: filters.endDate ?? '',
    category_id: filters.categoryId ?? '',
    department_id: filters.departmentId ?? '',
    store_id: filters.storeId ?? '',
    item_id: filters.itemId ?? '',
    transaction_type: filters.transactionType ?? '',
    offset: pagination.offset ?? 0,
    limit: pagination.limit ?? 20,
    format,
  }
  Object.keys(params).forEach((key) => {
    if (params[key] === '') delete params[key]
  })
  return params
}

export function getReportPage(
  report: ReportName,
  filters: ReportFilters = {},
  pagination: ReportPagination = {},
  signal?: AbortSignal,
): Promise<ReportPage> {
  return apiRequest<ReportPage>({
    method: 'GET',
    url: `/reports/${report}`,
    params: reportParams(filters, pagination),
    signal,
  })
}

export async function getAllReportRows(
  report: ReportName,
  filters: ReportFilters = {},
  signal?: AbortSignal,
): Promise<ReportRow[]> {
  const rows: ReportRow[] = []
  const limit = 500
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await getReportPage(report, filters, { offset, limit }, signal)
    rows.push(...page.rows)
    total = page.total
    if (page.rows.length === 0) break
    offset += page.rows.length
  }

  return rows
}

export const reportApi = {
  currentStock: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('current-stock', filters, pagination, signal),
  departmentalStock: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('departmental-stock', filters, pagination, signal),
  stockMovements: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('stock-movements', filters, pagination, signal),
  goodsReceived: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('goods-received', filters, pagination, signal),
  stockIssuing: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('stock-issuing', filters, pagination, signal),
  outstandingRequisitions: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('outstanding-requisitions', filters, pagination, signal),
  requisitionDecisions: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('approved-rejected-requisitions', filters, pagination, signal),
  lowStock: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('low-stock', filters, pagination, signal),
  stocktakeVariances: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('stocktake-variance', filters, pagination, signal),
  expiredDamaged: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('expired-damaged-stock', filters, pagination, signal),
  disposals: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('disposals', filters, pagination, signal),
  userActivity: (filters: ReportFilters, pagination: ReportPagination, signal?: AbortSignal) =>
    getReportPage('user-activity', filters, pagination, signal),
}

export async function downloadReport(
  report: ReportName,
  filters: ReportFilters,
  format: ReportFormat,
): Promise<void> {
  const response = await apiClient.get<Blob>(`/reports/${report}`, {
    params: { ...reportParams(filters, { offset: 0 }, format), export_all: true },
    responseType: 'blob',
    timeout: 120_000,
  })
  const disposition = response.headers['content-disposition'] as string | undefined
  const fileName = disposition?.match(/filename="?([^";]+)"?/i)?.[1] ??
    `${report}.${format === 'xlsx' ? 'xlsx' : format}`
  const url = URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  window.setTimeout(() => {
    link.remove()
    URL.revokeObjectURL(url)
  }, 1000)
}
