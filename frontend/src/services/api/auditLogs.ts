import { apiRequest } from './client'

interface Page<T> {
  items: T[]
  offset: number
  limit: number
  total: number
}

export interface AuditLogRecord {
  id: string
  actor_id: string | null
  actor_username: string | null
  action: string
  module: string
  entity_type: string
  entity_id: string
  before_data: Record<string, unknown> | null
  after_data: Record<string, unknown> | null
  created_at: string
  remote_address: string | null
  request_metadata: Record<string, unknown> | null
}

export interface AuditLogFilters {
  start_date?: string
  end_date?: string
  actor_id?: string
  module?: string
  action?: string
  entity_type?: string
  entity_id?: string
}

export async function getAllAuditLogs(
  filters: AuditLogFilters = {},
  signal?: AbortSignal,
): Promise<AuditLogRecord[]> {
  const records: AuditLogRecord[] = []
  const limit = 500
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await apiRequest<Page<AuditLogRecord>>({
      method: 'GET',
      url: '/audit-logs',
      params: { ...filters, format: 'json', offset, limit },
      signal,
    })
    records.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }
  return records
}

export function exportAuditLogs(
  filters: AuditLogFilters = {},
  signal?: AbortSignal,
): Promise<Blob> {
  return exportAllPages(filters, signal)
}

async function exportAllPages(
  filters: AuditLogFilters,
  signal?: AbortSignal,
): Promise<Blob> {
  const firstPage = await apiRequest<Page<AuditLogRecord>>({
    method: 'GET',
    url: '/audit-logs',
    params: { ...filters, format: 'json', offset: 0, limit: 1 },
    signal,
  })
  const limit = 500
  const csvPages: string[] = []

  for (let offset = 0; offset < firstPage.total; offset += limit) {
    const page = await apiRequest<Blob>({
      method: 'GET',
      url: '/audit-logs',
      params: { ...filters, format: 'csv', offset, limit },
      responseType: 'blob',
      signal,
    })
    const rows = (await page.text()).replace(/^\uFEFF/, '').split(/\r?\n/)
    csvPages.push(...(offset === 0 ? rows : rows.slice(1)).filter(Boolean))
  }
  return new Blob([csvPages.join('\r\n')], { type: 'text/csv;charset=utf-8' })
}
