import { apiRequest } from './client'
import type { ApiNumber } from './inventory'

export interface Page<T> {
  items: T[]
  offset: number
  limit: number
  total: number
}

async function getAllPages<T>(
  url: string,
  signal?: AbortSignal,
  params: Record<string, string | number | boolean | undefined> = {},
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
    if (!page.items.length) break
    offset += page.items.length
  }
  return records
}

export interface SupplierRecord {
  id: string
  code: string
  name: string
  contact_name: string | null
  email: string | null
  phone: string | null
  address: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export type SupplierPayload = Pick<
  SupplierRecord,
  'code' | 'name' | 'contact_name' | 'email' | 'phone' | 'address'
>
export type SupplierUpdatePayload = Partial<SupplierPayload> & { is_active?: boolean }

export interface SupplierTransactionRecord {
  transaction_type: 'purchase_order' | 'goods_received_note' | 'quotation'
  reference: string
  status: string
  occurred_at: string
  related_id: string
  amount: ApiNumber | null
  currency_code: string | null
}

export interface ProcurementHistoryRecord {
  id: string
  action: string
  actor_id: string | null
  created_at: string
  before_data: Record<string, unknown> | null
  after_data: Record<string, unknown> | null
}

export interface PurchaseRequestItemRecord {
  id: string
  line_number: number
  item_id: string | null
  description: string
  quantity_requested: ApiNumber
  estimated_unit_price: ApiNumber | null
  currency_code: string | null
  notes: string | null
}

export interface PurchaseRequestRecord {
  id: string
  reference: string
  requested_by_id: string
  department_id: string | null
  status: string
  requested_at: string
  notes: string | null
  items: PurchaseRequestItemRecord[]
}

export interface PurchaseRequestApprovalRecord {
  id: string
  purchase_request_id: string
  approver_id: string
  approver_display_name: string
  decision: string
  decided_at: string
  comments: string | null
}

export interface PurchaseRequestItemPayload {
  item_id: string | null
  description?: string | null
  quantity_requested: number
  estimated_unit_price: number | null
  currency_code: string | null
  notes?: string | null
}

export interface PurchaseRequestPayload {
  department_id: string | null
  notes: string | null
  items: PurchaseRequestItemPayload[]
}

export interface SupplierQuotationItemRecord {
  id: string
  line_number: number
  purchase_request_item_id: string | null
  description: string
  quantity_quoted: ApiNumber
  unit_price: ApiNumber
  currency_code: string
  notes: string | null
}

export interface SupplierQuotationRecord {
  id: string
  purchase_request_id: string
  supplier_id: string
  supplier_name: string
  quote_reference: string
  received_at: string
  valid_until: string | null
  currency_code: string
  total_amount: ApiNumber | null
  document_reference: string | null
  notes: string | null
  items: SupplierQuotationItemRecord[]
}

export interface SupplierQuotationPayload {
  supplier_id: string
  quote_reference: string
  received_at: string | null
  valid_until: string | null
  currency_code: string
  total_amount: number | null
  document_reference: string | null
  notes: string | null
  items: Array<{
    purchase_request_item_id: string | null
    description: string
    quantity_quoted: number
    unit_price: number
    notes: string | null
  }>
}

export interface PurchaseOrderItemRecord {
  id: string
  line_number: number
  purchase_request_item_id: string | null
  item_id: string | null
  description: string
  quantity_ordered: ApiNumber
  unit_price: ApiNumber | null
  currency_code: string | null
  notes: string | null
  quantity_received: ApiNumber
  quantity_outstanding: ApiNumber
}

export interface PurchaseOrderRecord {
  id: string
  reference: string
  supplier_id: string
  supplier_name: string
  purchase_request_id: string | null
  supplier_quotation_id: string | null
  status: string
  ordered_at: string | null
  notes: string | null
  items: PurchaseOrderItemRecord[]
}

export interface PurchaseOrderPayload {
  supplier_id: string
  purchase_request_id: string | null
  supplier_quotation_id: string | null
  notes: string | null
}

export interface PurchaseOrderItemPayload {
  purchase_request_item_id: string | null
  item_id: string | null
  description: string | null
  quantity_ordered: number
  unit_price: number | null
  currency_code: string | null
  notes: string | null
}

export interface PurchasingCommitmentRecord {
  purchase_order_id: string
  purchase_order_reference: string
  supplier_id: string
  supplier_name: string
  status: string
  ordered_at: string
  ordered_amount: ApiNumber | null
  outstanding_amount: ApiNumber | null
  currency_code: string | null
}

export function getAllSuppliers(
  signal?: AbortSignal,
  activeOnly?: boolean,
): Promise<SupplierRecord[]> {
  return getAllPages('/suppliers', signal, { active_only: activeOnly })
}

export function getSupplier(
  id: string,
  signal?: AbortSignal,
): Promise<SupplierRecord> {
  return apiRequest({
    method: 'GET',
    url: `/suppliers/${encodeURIComponent(id)}`,
    signal,
  })
}

export function createSupplier(payload: SupplierPayload): Promise<SupplierRecord> {
  return apiRequest({ method: 'POST', url: '/suppliers', data: payload })
}

export function updateSupplier(
  id: string,
  payload: SupplierUpdatePayload,
): Promise<SupplierRecord> {
  return apiRequest({
    method: 'PATCH',
    url: `/suppliers/${encodeURIComponent(id)}`,
    data: payload,
  })
}

export function deactivateSupplier(id: string): Promise<SupplierRecord> {
  return apiRequest({ method: 'DELETE', url: `/suppliers/${encodeURIComponent(id)}` })
}

export function getSupplierTransactions(
  id: string,
  signal?: AbortSignal,
): Promise<SupplierTransactionRecord[]> {
  return getAllPages(`/suppliers/${encodeURIComponent(id)}/transactions`, signal)
}

export function getSupplierHistory(
  id: string,
  signal?: AbortSignal,
): Promise<ProcurementHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/suppliers/${encodeURIComponent(id)}/audit-history`,
    signal,
  })
}

export function getAllPurchaseRequests(
  signal?: AbortSignal,
  status?: string,
): Promise<PurchaseRequestRecord[]> {
  return getAllPages('/purchase-requests', signal, { status })
}

export function getPendingFinancePurchaseRequests(
  signal?: AbortSignal,
): Promise<PurchaseRequestRecord[]> {
  return getAllPages('/purchase-requests/pending-finance-approval', signal)
}

export function createPurchaseRequest(
  payload: PurchaseRequestPayload,
): Promise<PurchaseRequestRecord> {
  return apiRequest({ method: 'POST', url: '/purchase-requests', data: payload })
}

export function getPurchaseRequest(
  id: string,
  signal?: AbortSignal,
): Promise<PurchaseRequestRecord> {
  return apiRequest({
    method: 'GET',
    url: `/purchase-requests/${encodeURIComponent(id)}`,
    signal,
  })
}

export function addPurchaseRequestItems(
  id: string,
  items: PurchaseRequestItemPayload[],
): Promise<PurchaseRequestRecord> {
  return apiRequest({
    method: 'POST',
    url: `/purchase-requests/${encodeURIComponent(id)}/items`,
    data: { items },
  })
}

export function submitPurchaseRequest(id: string): Promise<PurchaseRequestRecord> {
  return apiRequest({
    method: 'POST',
    url: `/purchase-requests/${encodeURIComponent(id)}/submit`,
  })
}

export function decideExpenditureRequest(
  id: string,
  decision: 'Approved' | 'Rejected',
  comments: string | null,
): Promise<PurchaseRequestRecord> {
  return apiRequest({
    method: 'POST',
    url: `/purchase-requests/${encodeURIComponent(id)}/finance-decision`,
    data: { decision, comments },
  })
}

export function getPurchaseRequestApprovals(
  id: string,
  signal?: AbortSignal,
): Promise<PurchaseRequestApprovalRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/purchase-requests/${encodeURIComponent(id)}/approvals`,
    signal,
  })
}

export function getPurchaseRequestHistory(
  id: string,
  signal?: AbortSignal,
): Promise<ProcurementHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/purchase-requests/${encodeURIComponent(id)}/history`,
    signal,
  })
}

export function getPurchaseRequestQuotations(
  id: string,
  signal?: AbortSignal,
): Promise<SupplierQuotationRecord[]> {
  return getAllPages(`/purchase-requests/${encodeURIComponent(id)}/quotations`, signal)
}

export function createSupplierQuotation(
  id: string,
  payload: SupplierQuotationPayload,
): Promise<SupplierQuotationRecord> {
  return apiRequest({
    method: 'POST',
    url: `/purchase-requests/${encodeURIComponent(id)}/quotations`,
    data: payload,
  })
}

export function getAllPurchaseOrders(
  signal?: AbortSignal,
  outstandingOnly = false,
): Promise<PurchaseOrderRecord[]> {
  return getAllPages(
    outstandingOnly ? '/purchase-orders/outstanding' : '/purchase-orders',
    signal,
  )
}

export function getAllOutstandingPurchaseOrders(
  signal?: AbortSignal,
): Promise<PurchaseOrderRecord[]> {
  return getAllPurchaseOrders(signal, true)
}

export function getAllPurchasingCommitments(
  signal?: AbortSignal,
): Promise<PurchasingCommitmentRecord[]> {
  return getAllPages('/purchase-orders/commitments', signal)
}

export function createPurchaseOrder(
  payload: PurchaseOrderPayload,
): Promise<PurchaseOrderRecord> {
  return apiRequest({ method: 'POST', url: '/purchase-orders', data: payload })
}

export function getPurchaseOrder(
  id: string,
  signal?: AbortSignal,
): Promise<PurchaseOrderRecord> {
  return apiRequest({
    method: 'GET',
    url: `/purchase-orders/${encodeURIComponent(id)}`,
    signal,
  })
}

export function addPurchaseOrderItems(
  id: string,
  items: PurchaseOrderItemPayload[],
): Promise<PurchaseOrderRecord> {
  return apiRequest({
    method: 'POST',
    url: `/purchase-orders/${encodeURIComponent(id)}/items`,
    data: { items },
  })
}

export function placePurchaseOrder(id: string): Promise<PurchaseOrderRecord> {
  return apiRequest({
    method: 'POST',
    url: `/purchase-orders/${encodeURIComponent(id)}/place`,
  })
}

export function getPurchaseOrderHistory(
  id: string,
  signal?: AbortSignal,
): Promise<ProcurementHistoryRecord[]> {
  return apiRequest({
    method: 'GET',
    url: `/purchase-orders/${encodeURIComponent(id)}/history`,
    signal,
  })
}
