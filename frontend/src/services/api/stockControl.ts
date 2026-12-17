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
  params: Record<string, string | number> = {},
): Promise<T[]> {
  const records: T[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await apiRequest<Page<T>>({
      method: 'GET',
      url,
      params: { ...params, offset, limit },
      signal,
    })
    records.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }
  return records
}

export interface StocktakeRecord {
  id: string
  reference: string
  store_id: string
  store_name: string
  status: 'Draft' | 'In Progress' | 'Completed'
  category_ids: string[]
  category_names: string[]
  counter_ids: string[]
  counter_names: string[]
  started_at: string | null
  completed_at: string | null
  notes: string | null
  created_by_id: string | null
  created_by_display_name: string | null
  created_at: string
  count_total: number
  first_counted_total: number
  verification_counted_total: number
}

export interface StocktakeCreatePayload {
  store_id: string
  category_ids: string[]
  counter_ids: string[]
  notes: string | null
}

export interface StocktakeBlindCountRecord {
  count_id: string
  item_id: string
  part_number: string
  description: string
  category_id: string | null
  category: string | null
  bin_location_id: string | null
  bin_location: string | null
  physical_quantity: ApiNumber | null
  counter_id: string | null
  counter: string | null
  count_date: string | null
  remarks: string | null
}

export interface StocktakeVerificationCountRecord {
  count_id: string
  item_id: string
  part_number: string
  description: string
  category_id: string | null
  category: string | null
  bin_location_id: string | null
  bin_location: string | null
  system_quantity: ApiNumber
  first_count_quantity: ApiNumber
  physical_quantity: ApiNumber | null
  variance: ApiNumber | null
  verified_by_id: string | null
  verified_by_display_name: string | null
  verified_at: string | null
  remarks: string | null
}

export interface StocktakeHistoryRecord {
  id: string
  action: string
  actor_id: string | null
  actor_display_name: string | null
  created_at: string
  before_data: Record<string, unknown> | null
  after_data: Record<string, unknown> | null
}

export interface StockAdjustmentRecord {
  id: string
  reference: string
  item_id: string
  store_id: string
  bin_location_id: string | null
  previous_balance: ApiNumber | null
  proposed_balance: ApiNumber | null
  quantity_delta: ApiNumber
  reason: string
  status: 'Pending Approval' | 'Approved' | 'Posted' | 'Rejected'
  prepared_by_id: string
  prepared_by_display_name: string
  approved_by_id: string | null
  approved_by_display_name: string | null
  approved_at: string | null
  approval_comments: string | null
  posted_at: string | null
  notes: string | null
  supporting_document: string | null
  created_at: string
}

export interface StockAdjustmentCreatePayload {
  item_id: string
  store_id: string
  bin_location_id: string | null
  proposed_balance: number
  reason: string
  notes: string | null
  supporting_document: string | null
}

export function getAllStocktakes(signal?: AbortSignal): Promise<StocktakeRecord[]> {
  return getAllPages<StocktakeRecord>('/stocktakes', signal)
}

export function getStocktake(
  stocktakeId: string,
  signal?: AbortSignal,
): Promise<StocktakeRecord> {
  return apiRequest<StocktakeRecord>({
    method: 'GET',
    url: `/stocktakes/${encodeURIComponent(stocktakeId)}`,
    signal,
  })
}

export function createStocktake(
  payload: StocktakeCreatePayload,
): Promise<StocktakeRecord> {
  return apiRequest<StocktakeRecord>({
    method: 'POST',
    url: '/stocktakes',
    data: payload,
  })
}

export function startStocktake(stocktakeId: string): Promise<StocktakeRecord> {
  return apiRequest<StocktakeRecord>({
    method: 'POST',
    url: `/stocktakes/${encodeURIComponent(stocktakeId)}/start`,
  })
}

export function assignStocktakeCounters(
  stocktakeId: string,
  assignments: Array<{ count_id: string; counter_id: string }>,
): Promise<StocktakeRecord> {
  return apiRequest<StocktakeRecord>({
    method: 'PUT',
    url: `/stocktakes/${encodeURIComponent(stocktakeId)}/assignments`,
    data: { assignments },
  })
}

export function getAllStocktakeBlindCounts(
  stocktakeId: string,
  signal?: AbortSignal,
): Promise<StocktakeBlindCountRecord[]> {
  return getAllPages<StocktakeBlindCountRecord>(
    `/stocktakes/${encodeURIComponent(stocktakeId)}/blind-counts`,
    signal,
  )
}

export function recordPhysicalCount(
  stocktakeId: string,
  countId: string,
  payload: { physical_quantity: number; remarks: string | null },
): Promise<StocktakeBlindCountRecord> {
  return apiRequest<StocktakeBlindCountRecord>({
    method: 'PUT',
    url: `/stocktakes/${encodeURIComponent(stocktakeId)}/counts/${encodeURIComponent(countId)}`,
    data: payload,
  })
}

export function getAllStocktakeVerificationCounts(
  stocktakeId: string,
  signal?: AbortSignal,
): Promise<StocktakeVerificationCountRecord[]> {
  return getAllPages<StocktakeVerificationCountRecord>(
    `/stocktakes/${encodeURIComponent(stocktakeId)}/verification-counts`,
    signal,
  )
}

export function recordVerificationCount(
  stocktakeId: string,
  countId: string,
  payload: { physical_quantity: number; remarks: string | null },
): Promise<StocktakeVerificationCountRecord> {
  return apiRequest<StocktakeVerificationCountRecord>({
    method: 'PUT',
    url: `/stocktakes/${encodeURIComponent(stocktakeId)}/verification-counts/${encodeURIComponent(countId)}`,
    data: payload,
  })
}

export function closeStocktake(stocktakeId: string): Promise<StocktakeRecord> {
  return apiRequest<StocktakeRecord>({
    method: 'POST',
    url: `/stocktakes/${encodeURIComponent(stocktakeId)}/close`,
  })
}

export function getStocktakeHistory(
  stocktakeId: string,
  signal?: AbortSignal,
): Promise<StocktakeHistoryRecord[]> {
  return apiRequest<StocktakeHistoryRecord[]>({
    method: 'GET',
    url: `/stocktakes/${encodeURIComponent(stocktakeId)}/history`,
    signal,
  })
}

export function getAllStockAdjustments(
  signal?: AbortSignal,
): Promise<StockAdjustmentRecord[]> {
  return getAllPages<StockAdjustmentRecord>('/stock-adjustments', signal)
}

export function getStockAdjustment(
  adjustmentId: string,
  signal?: AbortSignal,
): Promise<StockAdjustmentRecord> {
  return apiRequest<StockAdjustmentRecord>({
    method: 'GET',
    url: `/stock-adjustments/${encodeURIComponent(adjustmentId)}`,
    signal,
  })
}

export function getPendingStockAdjustments(
  signal?: AbortSignal,
): Promise<StockAdjustmentRecord[]> {
  return getAllPages<StockAdjustmentRecord>(
    '/stock-adjustments/pending-approval',
    signal,
  )
}

export function createStockAdjustment(
  payload: StockAdjustmentCreatePayload,
): Promise<StockAdjustmentRecord> {
  return apiRequest<StockAdjustmentRecord>({
    method: 'POST',
    url: '/stock-adjustments',
    data: payload,
  })
}

export function approveStockAdjustment(
  adjustmentId: string,
  comments: string | null,
): Promise<StockAdjustmentRecord> {
  return apiRequest<StockAdjustmentRecord>({
    method: 'POST',
    url: `/stock-adjustments/${encodeURIComponent(adjustmentId)}/approve`,
    data: { comments },
  })
}

export function postStockAdjustment(
  adjustmentId: string,
): Promise<StockAdjustmentRecord> {
  return apiRequest<StockAdjustmentRecord>({
    method: 'POST',
    url: `/stock-adjustments/${encodeURIComponent(adjustmentId)}/post`,
  })
}
