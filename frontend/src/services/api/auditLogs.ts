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
  return apiRequest<Blob>({
    method: 'GET',
    url: '/audit-logs',
    params: { ...filters, format: 'csv', export_all: true },
    responseType: 'blob',
    timeout: 120_000,
    signal,
  })
}
