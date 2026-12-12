import { createContext } from 'react'
import type {
  PurchaseOrder,
  PurchaseRequest,
  PurchaseRequestLine,
  SupplierQuotation,
} from '../data/mockProcurement'

export type NewPurchaseRequest = Omit<
  PurchaseRequest,
  | 'id'
  | 'reference'
  | 'createdAt'
  | 'status'
  | 'timeline'
  | 'lines'
  | 'financeReviewer'
  | 'financeReviewedAt'
  | 'financeReviewNotes'
  | 'procurementDecisionBy'
  | 'procurementDecisionAt'
  | 'decisionReason'
> & {
  lines: Omit<PurchaseRequestLine, 'id'>[]
}

export type NewQuotation = Omit<SupplierQuotation, 'id' | 'selected'>
export const trackingStatuses = [
  'Acknowledged',
  'In Transit',
  'Delayed',
] as const
export type TrackingStatus = (typeof trackingStatuses)[number]

export function isTrackingStatus(value: string): value is TrackingStatus {
  return trackingStatuses.some((status) => status === value)
}

export type ProcurementResult =
  | { ok: true }
  | { ok: false; error: string }

export type CreatePurchaseRequestResult =
  | { ok: true; request: PurchaseRequest }
  | { ok: false; error: string }

export interface ProcurementContextValue {
  purchaseRequests: PurchaseRequest[]
  purchaseOrders: PurchaseOrder[]
  createPurchaseRequest: (
    input: NewPurchaseRequest,
  ) => CreatePurchaseRequestResult
  submitPurchaseRequest: (id: string) => ProcurementResult
  recordFinanceReview: (
    id: string,
    reviewer: string,
    notes: string,
  ) => ProcurementResult
  decidePurchaseRequest: (
    id: string,
    approver: string,
    decision: 'Approved' | 'Rejected',
    reason: string,
  ) => ProcurementResult
  addQuotation: (orderId: string, input: NewQuotation) => ProcurementResult
  recordOrderTracking: (
    orderId: string,
    status: TrackingStatus,
    note: string,
    actor: string,
  ) => ProcurementResult
}

export const ProcurementContext =
  createContext<ProcurementContextValue | null>(null)
