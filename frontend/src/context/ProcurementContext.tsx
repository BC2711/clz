import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  initialPurchaseOrders,
  initialPurchaseRequests,
  type PurchaseOrder,
  type PurchaseRequest,
} from '../data/mockProcurement'
import { useDemoRole } from './useDemoRole'
import { useInventory } from './useInventory'
import {
  ProcurementContext,
  type NewPurchaseRequest,
  type NewQuotation,
  type ProcurementResult,
  type TrackingStatus,
} from './ProcurementContextValue'

let nextPurchaseRequestNumber = 42
let nextQuotationNumber = 4
let nextTrackingNumber = 1

function now(): string {
  return new Date().toISOString()
}

function permissionError(roleName: string): ProcurementResult {
  return {
    ok: false,
    error: `The ${roleName} demo role is not permitted to perform this action.`,
  }
}

export function ProcurementProvider({ children }: { children: ReactNode }) {
  const [purchaseRequests, setPurchaseRequests] =
    useState<PurchaseRequest[]>(initialPurchaseRequests)
  const [purchaseOrders, setPurchaseOrders] =
    useState<PurchaseOrder[]>(initialPurchaseOrders)
  const { role, can } = useDemoRole()
  const { items } = useInventory()

  const createPurchaseRequest = useCallback(
    (input: NewPurchaseRequest) => {
      if (!can('purchaseRequests:manage')) {
        return {
          ok: false as const,
          error: `The ${role} demo role cannot create purchase requests.`,
        }
      }
      if (!input.lines.length) {
        return { ok: false as const, error: 'Add at least one request line.' }
      }
      const invalidLine = input.lines.find(
        (line) =>
          !items.some((item) => item.id === line.itemId) ||
          !Number.isSafeInteger(line.quantity) ||
          line.quantity <= 0 ||
          !Number.isFinite(line.estimatedUnitCostZmw) ||
          line.estimatedUnitCostZmw < 0,
      )
      if (invalidLine) {
        return {
          ok: false as const,
          error: 'Each line needs a valid inventory item, positive whole quantity, and non-negative estimate.',
        }
      }
      const number = nextPurchaseRequestNumber++
      const createdAt = now()
      const request: PurchaseRequest = {
        ...input,
        id: `purchase-request-${number}`,
        reference: `PR-${new Date().getFullYear()}-${String(number).padStart(3, '0')}`,
        createdAt,
        status: 'Draft',
        lines: input.lines.map((line, index) => ({
          ...line,
          id: `pr-${number}-line-${index + 1}`,
        })),
        timeline: [
          {
            id: `pr-${number}-event-1`,
            date: createdAt,
            status: 'Draft',
            description: 'Purchase request draft created.',
            actor: input.requestedBy,
          },
        ],
      }
      setPurchaseRequests((current) => [request, ...current])
      return { ok: true as const, request }
    },
    [items, role, can],
  )

  const submitPurchaseRequest = useCallback(
    (id: string): ProcurementResult => {
      if (!can('purchaseRequests:manage')) {
        return permissionError(role)
      }
      const request = purchaseRequests.find((record) => record.id === id)
      if (!request) return { ok: false, error: 'Purchase request not found.' }
      if (request.status !== 'Draft') {
        return { ok: false, error: 'Only draft purchase requests can be submitted.' }
      }
      const timestamp = now()
      setPurchaseRequests((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                status: 'Pending Finance Review',
                timeline: [
                  {
                    id: `${record.id}-event-${record.timeline.length + 1}`,
                    date: timestamp,
                    status: 'Pending Finance Review',
                    description: 'Submitted to Finance for review.',
                    actor: request.requestedBy,
                  },
                  ...record.timeline,
                ],
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [purchaseRequests, role, can],
  )

  const recordFinanceReview = useCallback(
    (id: string, reviewer: string, notes: string): ProcurementResult => {
      if (!can('purchaseRequests:financeReview')) {
        return permissionError(role)
      }
      const request = purchaseRequests.find((record) => record.id === id)
      if (!request) return { ok: false, error: 'Purchase request not found.' }
      if (request.status !== 'Pending Finance Review') {
        return {
          ok: false,
          error: 'Only requests awaiting Finance review can be reviewed.',
        }
      }
      if (!reviewer.trim()) return { ok: false, error: 'Enter the finance reviewer name.' }
      const timestamp = now()
      setPurchaseRequests((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                status: 'Pending Procurement Approval',
                financeReviewer: reviewer.trim(),
                financeReviewedAt: timestamp,
                financeReviewNotes: notes.trim(),
                timeline: [
                  {
                    id: `${record.id}-event-${record.timeline.length + 1}`,
                    date: timestamp,
                    status: 'Finance Reviewed',
                    description: notes.trim() || 'Finance review recorded.',
                    actor: reviewer.trim(),
                  },
                  ...record.timeline,
                ],
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [purchaseRequests, role, can],
  )

  const decidePurchaseRequest = useCallback(
    (
      id: string,
      approver: string,
      decision: 'Approved' | 'Rejected',
      reason: string,
    ): ProcurementResult => {
      if (!can('purchaseRequests:manage')) {
        return permissionError(role)
      }
      const request = purchaseRequests.find((record) => record.id === id)
      if (!request) return { ok: false, error: 'Purchase request not found.' }
      if (request.status !== 'Pending Procurement Approval') {
        return {
          ok: false,
          error: 'Only finance-reviewed requests can receive a Procurement decision.',
        }
      }
      if (!approver.trim()) return { ok: false, error: 'Enter the Procurement decision maker.' }
      if (decision === 'Rejected' && !reason.trim()) {
        return { ok: false, error: 'Enter a reason before rejecting this request.' }
      }
      const timestamp = now()
      setPurchaseRequests((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                status: decision,
                procurementDecisionBy: approver.trim(),
                procurementDecisionAt: timestamp,
                decisionReason: reason.trim(),
                timeline: [
                  {
                    id: `${record.id}-event-${record.timeline.length + 1}`,
                    date: timestamp,
                    status: decision,
                    description: reason.trim() || `Purchase request ${decision.toLocaleLowerCase()} by Procurement.`,
                    actor: approver.trim(),
                  },
                  ...record.timeline,
                ],
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [purchaseRequests, role, can],
  )

  const addQuotation = useCallback(
    (orderId: string, input: NewQuotation): ProcurementResult => {
      if (!can('purchaseOrders:manage')) {
        return permissionError(role)
      }
      if (!input.supplier.trim() || !input.reference.trim()) {
        return { ok: false, error: 'Enter the supplier and quotation reference.' }
      }
      if (
        !Number.isFinite(input.totalZmw) ||
        input.totalZmw < 0 ||
        !Number.isSafeInteger(input.validityDays) ||
        input.validityDays < 0 ||
        !Number.isSafeInteger(input.leadTimeDays) ||
        input.leadTimeDays < 0
      ) {
        return { ok: false, error: 'Enter valid quotation amount, validity, and lead-time values.' }
      }
      const order = purchaseOrders.find((record) => record.id === orderId)
      if (!order) return { ok: false, error: 'Purchase order not found.' }
      const quotation = {
        ...input,
        id: `po-quote-${nextQuotationNumber++}`,
        selected: false,
      }
      setPurchaseOrders((current) =>
        current.map((record) =>
          record.id === orderId
            ? { ...record, quotations: [quotation, ...record.quotations] }
            : record,
        ),
      )
      return { ok: true }
    },
    [purchaseOrders, role, can],
  )

  const recordOrderTracking = useCallback(
    (
      orderId: string,
      status: TrackingStatus,
      note: string,
      actor: string,
    ): ProcurementResult => {
      if (!can('purchaseOrders:manage')) {
        return permissionError(role)
      }
      const order = purchaseOrders.find((record) => record.id === orderId)
      if (!order) return { ok: false, error: 'Purchase order not found.' }
      if (order.status === 'Received') {
        return {
          ok: false,
          error: 'A received order cannot be changed through tracking. Use the Goods Receiving record.',
        }
      }
      if (!note.trim() || !actor.trim()) {
        return { ok: false, error: 'Enter a tracking note and responsible officer.' }
      }
      const timestamp = now()
      setPurchaseOrders((current) =>
        current.map((record) =>
          record.id === orderId
            ? {
                ...record,
                status,
                tracking: [
                  {
                    id: `po-track-${nextTrackingNumber++}`,
                    date: timestamp,
                    status,
                    note: note.trim(),
                    actor: actor.trim(),
                  },
                  ...record.tracking,
                ],
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [purchaseOrders, role, can],
  )

  const value = useMemo(
    () => ({
      purchaseRequests,
      purchaseOrders,
      createPurchaseRequest,
      submitPurchaseRequest,
      recordFinanceReview,
      decidePurchaseRequest,
      addQuotation,
      recordOrderTracking,
    }),
    [
      purchaseRequests,
      purchaseOrders,
      createPurchaseRequest,
      submitPurchaseRequest,
      recordFinanceReview,
      decidePurchaseRequest,
      addQuotation,
      recordOrderTracking,
    ],
  )

  return (
    <ProcurementContext.Provider value={value}>
      {children}
    </ProcurementContext.Provider>
  )
}
