import { createContext } from 'react'
import type {
  PurchaseOrderItemPayload,
  PurchaseOrderPayload,
  PurchaseOrderRecord,
  PurchaseRequestPayload,
  PurchaseRequestRecord,
  SupplierPayload,
  SupplierQuotationPayload,
  SupplierRecord,
} from '../services/api/procurement'

export interface ProcurementContextValue {
  suppliers: SupplierRecord[]
  purchaseRequests: PurchaseRequestRecord[]
  purchaseOrders: PurchaseOrderRecord[]
  suppliersLoading: boolean
  suppliersError: Error | null
  requestsLoading: boolean
  requestsError: Error | null
  purchaseOrdersLoading: boolean
  purchaseOrdersError: Error | null
  createSupplier: (payload: SupplierPayload) => Promise<SupplierRecord>
  updateSupplier: (
    id: string,
    payload: Partial<SupplierPayload> & { is_active?: boolean },
  ) => Promise<SupplierRecord>
  deactivateSupplier: (id: string) => Promise<SupplierRecord>
  createPurchaseRequest: (
    payload: PurchaseRequestPayload,
  ) => Promise<PurchaseRequestRecord>
  submitPurchaseRequest: (id: string) => Promise<PurchaseRequestRecord>
  decideExpenditure: (
    id: string,
    decision: 'Approved' | 'Rejected',
    comments: string | null,
  ) => Promise<PurchaseRequestRecord>
  createQuotation: (
    requestId: string,
    payload: SupplierQuotationPayload,
  ) => Promise<void>
  createPurchaseOrder: (payload: PurchaseOrderPayload) => Promise<PurchaseOrderRecord>
  addPurchaseOrderItems: (
    id: string,
    items: PurchaseOrderItemPayload[],
  ) => Promise<PurchaseOrderRecord>
  placePurchaseOrder: (id: string) => Promise<PurchaseOrderRecord>
  refreshProcurement: () => Promise<void>
}

export const ProcurementContext =
  createContext<ProcurementContextValue | null>(null)
