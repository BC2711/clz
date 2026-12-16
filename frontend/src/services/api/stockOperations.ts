import { apiRequest } from './client'
import type { ApiNumber } from './inventory'

interface Page<T> {
  items: T[]
  offset: number
  limit: number
  total: number
}

async function getAllPages<T>(
  url: string,
  signal?: AbortSignal,
): Promise<T[]> {
  const records: T[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await apiRequest<Page<T>>({
      method: 'GET',
      url,
      params: { offset, limit },
      signal,
    })
    records.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }
  return records
}

export interface StockReturnItemRecord {
  id: string
  item_id: string
  store_id: string
  bin_location_id: string | null
  stock_issue_item_id: string | null
  quantity_returned: ApiNumber
  quantity_accepted: ApiNumber
  condition: string | null
}

export interface StockReturnRecord {
  id: string
  reference: string
  department_id: string
  stock_issue_id: string | null
  returned_by_id: string
  returned_at: string
  status: string
  posted_at: string | null
  remarks: string | null
  items: StockReturnItemRecord[]
}

export interface StockReturnCreatePayload {
  department_id: string
  returned_at?: string | null
  remarks?: string | null
  items: Array<{
    item_id: string
    store_id: string
    bin_location_id: string | null
    stock_issue_item_id?: string | null
    quantity_returned: number
    condition: string
  }>
}

export interface StockReturnConfirmationPayload {
  items: Array<{
    stock_return_item_id: string
    quantity_accepted: number
  }>
}

export interface StockTransferItemRecord {
  id: string
  item_id: string
  from_store_id: string
  from_bin_location_id: string | null
  to_store_id: string
  to_bin_location_id: string | null
  quantity_transferred: ApiNumber
}

export interface StockTransferRecord {
  id: string
  reference: string
  requested_by_id: string
  transfer_date: string
  status: string
  posted_at: string | null
  remarks: string | null
  items: StockTransferItemRecord[]
}

export interface StockTransferCreatePayload {
  remarks?: string | null
  items: Array<{
    item_id: string
    from_store_id: string
    from_bin_location_id: string | null
    to_store_id: string
    to_bin_location_id: string | null
    quantity_transferred: number
  }>
}

export interface QuarantineRecord {
  id: string
  item_id: string
  store_id: string
  bin_location_id: string | null
  source_store_id: string | null
  source_bin_location_id: string | null
  stock_transfer_id: string | null
  quantity_quarantined: ApiNumber
  quantity_disposed: ApiNumber
  reason_type: 'Expired' | 'Damaged' | 'Obsolete' | 'Unwanted'
  reason: string
  condition: string | null
  status: string
  recorded_at: string
  recorded_by_id: string | null
  inspected_by_id: string | null
  inspected_at: string | null
  inspection_findings: string | null
  recommendation: string | null
}

export interface QuarantineCreatePayload {
  item_id: string
  source_store_id: string
  source_bin_location_id: string | null
  quarantine_store_id: string
  quarantine_bin_location_id: string
  quantity_quarantined: number
  reason_type: QuarantineRecord['reason_type']
  reason: string
  condition: string | null
}

export interface DisposalRequestRecord {
  id: string
  reference: string
  requested_by_id: string
  status: string
  reason: string
  requested_at: string
  posted_at: string | null
  disposed_by_id: string | null
  approved_by_id: string | null
  approved_at: string | null
  items: Array<{
    id: string
    quarantine_record_id: string | null
    item_id: string
    store_id: string
    bin_location_id: string | null
    quantity_to_dispose: ApiNumber
    notes: string | null
  }>
  approvals: Array<{
    id: string
    approver_id: string
    decision: string
    decided_at: string
    comments: string | null
  }>
}

export interface StockOperationHistoryRecord {
  id: string
  action: string
  actor_id: string | null
  created_at: string
  before_data: Record<string, unknown> | null
  after_data: Record<string, unknown> | null
}

export interface StockTransactionRecord {
  id: string
  item_id: string
  item_part_number: string
  store_id: string
  store_code: string
  bin_location_id: string | null
  bin_location_code: string | null
  transaction_type: string
  quantity_in: ApiNumber
  quantity_out: ApiNumber
  previous_balance: ApiNumber
  new_balance: ApiNumber
  reference_number: string
  responsible_user_id: string | null
  transaction_at: string
  remarks: string | null
}

export function getAllStockReturns(signal?: AbortSignal): Promise<StockReturnRecord[]> {
  return getAllPages('/stock-returns', signal)
}

export function getStockReturn(returnId: string): Promise<StockReturnRecord> {
  return apiRequest({
    method: 'GET',
    url: `/stock-returns/${encodeURIComponent(returnId)}`,
  })
}

export function createStockReturn(
  payload: StockReturnCreatePayload,
): Promise<StockReturnRecord> {
  return apiRequest({
    method: 'POST',
    url: '/stock-returns',
    data: payload,
  })
}

export function confirmStockReturn(
  returnId: string,
  payload: StockReturnConfirmationPayload,
): Promise<StockReturnRecord> {
  return apiRequest({
    method: 'POST',
    url: `/stock-returns/${encodeURIComponent(returnId)}/confirm`,
    data: payload,
  })
}

export function getStockReturnHistory(
  returnId: string,
  signal?: AbortSignal,
): Promise<StockOperationHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/stock-returns/${encodeURIComponent(returnId)}/history`,
    signal,
  })
}

export function getStockReturnLedger(
  returnId: string,
  signal?: AbortSignal,
): Promise<StockTransactionRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/stock-returns/${encodeURIComponent(returnId)}/ledger`,
    signal,
  })
}

export function getAllStockTransfers(signal?: AbortSignal): Promise<StockTransferRecord[]> {
  return getAllPages('/stock-transfers', signal)
}

export function getStockTransfer(transferId: string): Promise<StockTransferRecord> {
  return apiRequest({
    method: 'GET',
    url: `/stock-transfers/${encodeURIComponent(transferId)}`,
  })
}

export function createStockTransfer(
  payload: StockTransferCreatePayload,
): Promise<StockTransferRecord> {
  return apiRequest({
    method: 'POST',
    url: '/stock-transfers',
    data: payload,
  })
}

export function confirmStockTransfer(transferId: string): Promise<StockTransferRecord> {
  return apiRequest({
    method: 'POST',
    url: `/stock-transfers/${encodeURIComponent(transferId)}/confirm`,
  })
}

export function getStockTransferHistory(
  transferId: string,
  signal?: AbortSignal,
): Promise<StockOperationHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/stock-transfers/${encodeURIComponent(transferId)}/history`,
    signal,
  })
}

export function getStockTransferLedger(
  transferId: string,
  signal?: AbortSignal,
): Promise<StockTransactionRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/stock-transfers/${encodeURIComponent(transferId)}/ledger`,
    signal,
  })
}

export function getAllQuarantineRecords(signal?: AbortSignal): Promise<QuarantineRecord[]> {
  return getAllPages('/quarantine-records', signal)
}

export function getQuarantineRecord(recordId: string): Promise<QuarantineRecord> {
  return apiRequest({
    method: 'GET',
    url: `/quarantine-records/${encodeURIComponent(recordId)}`,
  })
}

export function createQuarantineRecord(
  payload: QuarantineCreatePayload,
): Promise<QuarantineRecord> {
  return apiRequest({
    method: 'POST',
    url: '/quarantine-records',
    data: payload,
  })
}

export function inspectQuarantineRecord(
  recordId: string,
  payload: { findings: string; recommendation: string },
): Promise<QuarantineRecord> {
  return apiRequest({
    method: 'POST',
    url: `/quarantine-records/${encodeURIComponent(recordId)}/inspection`,
    data: payload,
  })
}

export function getQuarantineRecordHistory(
  recordId: string,
  signal?: AbortSignal,
): Promise<StockOperationHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/quarantine-records/${encodeURIComponent(recordId)}/history`,
    signal,
  })
}

export function getQuarantineRecordLedger(
  recordId: string,
  signal?: AbortSignal,
): Promise<StockTransactionRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/quarantine-records/${encodeURIComponent(recordId)}/ledger`,
    signal,
  })
}

export function getAllDisposalRequests(
  signal?: AbortSignal,
): Promise<DisposalRequestRecord[]> {
  return getAllPages('/disposal-requests', signal)
}

export function getPendingDisposalRequests(
  signal?: AbortSignal,
): Promise<DisposalRequestRecord[]> {
  return getAllPages('/disposal-requests/pending-approval', signal)
}

export function getDisposalRequest(requestId: string): Promise<DisposalRequestRecord> {
  return apiRequest({
    method: 'GET',
    url: `/disposal-requests/${encodeURIComponent(requestId)}`,
  })
}

export function createDisposalRequest(payload: {
  reason: string
  items: Array<{
    quarantine_record_id: string
    quantity_to_dispose: number
    notes?: string | null
  }>
}): Promise<DisposalRequestRecord> {
  return apiRequest({
    method: 'POST',
    url: '/disposal-requests',
    data: payload,
  })
}

export function decideDisposalRequest(
  requestId: string,
  payload: { decision: 'Approved' | 'Rejected'; comments?: string | null },
): Promise<DisposalRequestRecord> {
  return apiRequest({
    method: 'POST',
    url: `/disposal-requests/${encodeURIComponent(requestId)}/decision`,
    data: payload,
  })
}

export function completeDisposalRequest(
  requestId: string,
): Promise<DisposalRequestRecord> {
  return apiRequest({
    method: 'POST',
    url: `/disposal-requests/${encodeURIComponent(requestId)}/complete`,
  })
}

export function getDisposalRequestHistory(
  requestId: string,
  signal?: AbortSignal,
): Promise<StockOperationHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/disposal-requests/${encodeURIComponent(requestId)}/history`,
    signal,
  })
}

export function getDisposalRequestLedger(
  requestId: string,
  signal?: AbortSignal,
): Promise<StockTransactionRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/disposal-requests/${encodeURIComponent(requestId)}/ledger`,
    signal,
  })
}
