import { apiRequest } from './client'
import type { ApiNumber } from './inventory'

export interface RequisitionItemRecord {
  id: string
  line_number: number
  item_id: string
  item_part_number: string
  item_name: string
  unit_name: string
  quantity_requested: ApiNumber
  quantity_issued: ApiNumber
  notes: string | null
}

export interface RequisitionApprovalRecord {
  id: string
  approver_id: string
  approver_username: string
  approver_display_name: string
  decision: string
  decided_at: string
  comments: string | null
}

export interface RequisitionRecord {
  id: string
  reference: string
  requested_by_id: string
  requested_by_display_name: string
  department_id: string
  department_name: string
  status: string
  requested_at: string
  notes: string | null
  rejection_reason: string | null
  latest_approval: RequisitionApprovalRecord | null
  items: RequisitionItemRecord[]
}

interface RequisitionPage {
  items: RequisitionRecord[]
  offset: number
  limit: number
  total: number
}

export interface RequisitionHistoryRecord {
  id: string
  action: string
  actor_id: string | null
  created_at: string
  before_data: Record<string, unknown> | null
  after_data: Record<string, unknown> | null
}

export interface AvailableStockRecord {
  item_id: string
  store_id: string
  bin_location_id: string | null
  quantity_available: ApiNumber
}

export interface RequisitionCreatePayload {
  department_id: string
  items: Array<{
    item_id: string
    quantity_requested: number
    notes?: string | null
  }>
  notes: string | null
}

export interface StockIssueItemRecord {
  id: string
  line_number: number
  requisition_item_id: string
  item_id: string
  quantity_issued: ApiNumber
  store_id: string
  bin_location_id: string | null
  remarks: string | null
}

export interface StockIssueRecord {
  id: string
  reference: string
  requisition_id: string
  department_id: string
  issued_by_id: string
  issued_by_display_name: string
  status: string
  issued_at: string
  posted_at: string | null
  remarks: string | null
  items: StockIssueItemRecord[]
}

interface StockIssuePage {
  items: StockIssueRecord[]
  offset: number
  limit: number
  total: number
}

export interface StockIssueCreatePayload {
  requisition_id: string
  items: Array<{
    requisition_item_id: string
    quantity_issued: number
    store_id: string
    bin_location_id: string | null
    remarks: string | null
  }>
  remarks: string | null
}

async function getAllRequisitionPages(
  url: string,
  signal?: AbortSignal,
  params: Record<string, string | undefined> = {},
): Promise<RequisitionRecord[]> {
  const requisitions: RequisitionRecord[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await apiRequest<RequisitionPage>({
      method: 'GET',
      url,
      params: { ...params, offset, limit },
      signal,
    })
    requisitions.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }

  return requisitions
}

export function getAllRequisitions(
  status?: string,
  signal?: AbortSignal,
): Promise<RequisitionRecord[]> {
  return getAllRequisitionPages('/requisitions', signal, { status })
}

export function getPendingRequisitions(
  signal?: AbortSignal,
): Promise<RequisitionRecord[]> {
  return getAllRequisitionPages('/requisitions/pending-approval', signal)
}

export function getAwaitingIssueRequisitions(
  signal?: AbortSignal,
): Promise<RequisitionRecord[]> {
  return getAllRequisitionPages('/stock-issues/awaiting-issue', signal)
}

export function getRequisition(
  requisitionId: string,
  signal?: AbortSignal,
): Promise<RequisitionRecord> {
  return apiRequest({
    method: 'GET',
    url: `/requisitions/${encodeURIComponent(requisitionId)}`,
    signal,
  })
}

export function createRequisition(
  payload: RequisitionCreatePayload,
): Promise<RequisitionRecord> {
  return apiRequest<RequisitionRecord>({
    method: 'POST',
    url: '/requisitions',
    data: payload,
  })
}

export function addRequisitionItems(
  requisitionId: string,
  items: RequisitionCreatePayload['items'],
): Promise<RequisitionRecord> {
  return apiRequest<RequisitionRecord>({
    method: 'POST',
    url: `/requisitions/${encodeURIComponent(requisitionId)}/items`,
    data: { items },
  })
}

export function submitRequisition(requisitionId: string): Promise<RequisitionRecord> {
  return apiRequest<RequisitionRecord>({
    method: 'POST',
    url: `/requisitions/${encodeURIComponent(requisitionId)}/submit`,
  })
}

export function approveRequisition(
  requisitionId: string,
  comments: string | null,
): Promise<RequisitionRecord> {
  return apiRequest<RequisitionRecord>({
    method: 'POST',
    url: `/requisitions/${encodeURIComponent(requisitionId)}/approve`,
    data: { comments },
  })
}

export function rejectRequisition(
  requisitionId: string,
  reason: string,
): Promise<RequisitionRecord> {
  return apiRequest<RequisitionRecord>({
    method: 'POST',
    url: `/requisitions/${encodeURIComponent(requisitionId)}/reject`,
    data: { reason },
  })
}

export function cancelRequisition(requisitionId: string): Promise<RequisitionRecord> {
  return apiRequest({
    method: 'POST',
    url: `/requisitions/${encodeURIComponent(requisitionId)}/cancel`,
  })
}

export function getRequisitionApprovals(
  requisitionId: string,
  signal?: AbortSignal,
): Promise<RequisitionApprovalRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/requisitions/${encodeURIComponent(requisitionId)}/approvals`,
    signal,
  })
}

export function getRequisitionHistory(
  requisitionId: string,
  signal?: AbortSignal,
): Promise<RequisitionHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/requisitions/${encodeURIComponent(requisitionId)}/history`,
    signal,
  })
}

export function getAvailableStock(
  itemId: string,
  storeId: string,
  binLocationId?: string | null,
  signal?: AbortSignal,
): Promise<AvailableStockRecord> {
  return apiRequest({
    method: 'GET',
    url: '/stock-issues/available-stock',
    params: {
      item_id: itemId,
      store_id: storeId,
      bin_location_id: binLocationId ?? undefined,
    },
    signal,
  })
}

export async function getAllStockIssues(
  requisitionId?: string,
  signal?: AbortSignal,
): Promise<StockIssueRecord[]> {
  const issues: StockIssueRecord[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await apiRequest<StockIssuePage>({
      method: 'GET',
      url: '/stock-issues',
      params: { requisition_id: requisitionId, offset, limit },
      signal,
    })
    issues.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }

  return issues
}

export function getStockIssue(issueId: string): Promise<StockIssueRecord> {
  return apiRequest<StockIssueRecord>({
    method: 'GET',
    url: `/stock-issues/${encodeURIComponent(issueId)}`,
  })
}

export function createStockIssue(
  payload: StockIssueCreatePayload,
): Promise<StockIssueRecord> {
  return apiRequest<StockIssueRecord>({
    method: 'POST',
    url: '/stock-issues',
    data: payload,
  })
}

export function confirmStockIssue(issueId: string): Promise<StockIssueRecord> {
  return apiRequest<StockIssueRecord>({
    method: 'POST',
    url: `/stock-issues/${encodeURIComponent(issueId)}/confirm`,
  })
}
