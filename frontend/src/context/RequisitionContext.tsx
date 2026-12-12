import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  initialRequisitions,
  type Requisition,
  type RequisitionEvent,
  type RequisitionLine,
  type RequisitionStatus,
} from '../data/mockRequisitions'
import { useInventory } from './useInventory'
import { useDemoRole } from './useDemoRole'
import {
  isAwaitingApproval,
  RequisitionContext,
  type NewRequisitionData,
  type RequisitionActionResult,
  type RequisitionResult,
} from './RequisitionContextValue'

let nextRequisitionNumber = 27

function makeEvent(
  status: RequisitionStatus,
  description: string,
  actor: string,
): RequisitionEvent {
  return {
    id: `event-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    date: new Date().toISOString(),
    status,
    description,
    actor,
  }
}

function validateRequisitionData(
  data: NewRequisitionData,
): string | undefined {
  if (!data.department.trim()) return 'Select a requesting department.'
  if (!data.reason.trim()) return 'Enter a reason for this requisition.'
  if (data.lines.length === 0) return 'Add at least one stock item.'

  for (const line of data.lines) {
    if (!Number.isSafeInteger(line.requestedQuantity) || line.requestedQuantity <= 0) {
      return `Enter a positive whole-number quantity for ${line.partNumber}.`
    }
  }

  return undefined
}

export function RequisitionProvider({ children }: { children: ReactNode }) {
  const [requisitions, setRequisitions] =
    useState<Requisition[]>(initialRequisitions)
  const { items, deductStock } = useInventory()
  const { can, role } = useDemoRole()

  const createRequisition = useCallback(
    (
      data: NewRequisitionData,
      status: 'Draft' | 'Pending Approval',
    ): RequisitionResult => {
      if (!can('requisitions:manage')) {
        return { ok: false, error: 'Your current demo role cannot create requisitions.' }
      }

      const error = validateRequisitionData(data)
      if (error) return { ok: false, error }

      const now = new Date().toISOString()
      const number = nextRequisitionNumber++
      const reference = `REQ-${new Date().getFullYear()}-${String(number).padStart(3, '0')}`
      const id = `req-demo-${number}`
      const timeline = [
        makeEvent('Draft', 'Draft requisition saved.', data.requestedBy),
      ]

      if (status === 'Pending Approval') {
        timeline.push(
          makeEvent('Submitted', 'Requisition submitted for review.', data.requestedBy),
          makeEvent('Pending Approval', 'Moved to the procurement approval queue.', 'System'),
        )
      }

      const requisition: Requisition = {
        ...data,
        id,
        reference,
        createdAt: now,
        status,
        lines: data.lines.map((line) => ({ ...line, issuedQuantity: 0 })),
        timeline,
      }

      setRequisitions((current) => [requisition, ...current])
      return { ok: true, requisition }
    },
    [can],
  )

  const saveDraft = useCallback(
    (data: NewRequisitionData) => createRequisition(data, 'Draft'),
    [createRequisition],
  )

  const submitRequisition = useCallback(
    (data: NewRequisitionData) => createRequisition(data, 'Pending Approval'),
    [createRequisition],
  )

  const setStatus = useCallback(
    (
      id: string,
      status: RequisitionStatus,
      description: string,
      actor: string,
    ): RequisitionActionResult => {
      const requisition = requisitions.find((record) => record.id === id)
      if (!requisition) return { ok: false, error: 'Requisition not found.' }

      setRequisitions((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                status,
                timeline: [
                  ...record.timeline,
                  makeEvent(status, description, actor),
                ],
              }
            : record,
        ),
      )
      return { ok: true as const }
    },
    [requisitions],
  )

  const approveRequisition = useCallback(
    (id: string) => {
      if (!can('requisitions:approve')) {
        return { ok: false as const, error: 'Your current demo role cannot approve requisitions.' }
      }

      const requisition = requisitions.find((record) => record.id === id)
      if (!requisition) return { ok: false as const, error: 'Requisition not found.' }
      if (!isAwaitingApproval(requisition.status)) {
        return { ok: false as const, error: 'Only submitted requisitions can be approved.' }
      }

      return setStatus(id, 'Approved', 'Approved for stores issuing.', role)
    },
    [can, requisitions, role, setStatus],
  )

  const rejectRequisition = useCallback(
    (id: string, reason: string) => {
      if (!can('requisitions:approve')) {
        return { ok: false as const, error: 'Your current demo role cannot reject requisitions.' }
      }

      const requisition = requisitions.find((record) => record.id === id)
      if (!requisition) return { ok: false as const, error: 'Requisition not found.' }
      if (!isAwaitingApproval(requisition.status)) {
        return { ok: false as const, error: 'Only submitted requisitions can be rejected.' }
      }
      const trimmedReason = reason.trim()
      if (!trimmedReason) {
        return { ok: false as const, error: 'Enter a reason for rejecting this requisition.' }
      }

      setRequisitions((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                status: 'Rejected',
                rejectionReason: trimmedReason,
                timeline: [
                  ...record.timeline,
                  makeEvent('Rejected', trimmedReason, role),
                ],
              }
            : record,
        ),
      )
      return { ok: true as const }
    },
    [can, requisitions, role],
  )

  const confirmIssue = useCallback(
    (
      id: string,
      issues: { lineId: string; quantity: number }[],
      remarks: string,
    ): RequisitionActionResult => {
      if (!can('stock:issue')) {
        return { ok: false, error: 'Your current demo role cannot issue stock.' }
      }

      const requisition = requisitions.find((record) => record.id === id)
      if (!requisition) return { ok: false, error: 'Requisition not found.' }
      if (requisition.status !== 'Approved' && requisition.status !== 'Partially Issued') {
        return { ok: false, error: 'Only approved requisitions can be physically issued.' }
      }

      const issueByLine = new Map(issues.map((issue) => [issue.lineId, issue.quantity]))
      const deductions: { itemId: string; quantity: number }[] = []
      const updatedLines: RequisitionLine[] = []
      let totalIssued = 0

      for (const line of requisition.lines) {
        const quantity = issueByLine.get(line.id) ?? 0
        if (!Number.isSafeInteger(quantity) || quantity < 0) {
          return {
            ok: false,
            error: `Enter a whole-number quantity equal to or above zero for ${line.partNumber}.`,
          }
        }

        const remaining = line.requestedQuantity - line.issuedQuantity
        if (quantity > remaining) {
          return {
            ok: false,
            error: `Issue quantity for ${line.partNumber} cannot exceed the ${remaining} remaining requested.`,
          }
        }

        if (quantity > 0) {
          const item = items.find((record) => record.id === line.itemId)
          if (!item) {
            return { ok: false, error: `Inventory item ${line.partNumber} was not found.` }
          }
          if (quantity > item.currentQuantity) {
            return {
              ok: false,
              error: `Only ${item.currentQuantity} ${item.unit} of ${line.partNumber} are currently available.`,
            }
          }
          deductions.push({ itemId: line.itemId, quantity })
          totalIssued += quantity
        }

        updatedLines.push({
          ...line,
          issuedQuantity: line.issuedQuantity + quantity,
        })
      }

      if (totalIssued === 0) {
        return { ok: false, error: 'Enter at least one positive quantity to issue.' }
      }

      const deductionResult = deductStock(deductions)
      if (!deductionResult.ok) return deductionResult

      const isFullyIssued = updatedLines.every(
        (line) => line.issuedQuantity >= line.requestedQuantity,
      )
      const status: RequisitionStatus = isFullyIssued
        ? 'Issued'
        : 'Partially Issued'
      const details = `Stores confirmed physical issue across ${deductions.length} requisition line${deductions.length === 1 ? '' : 's'}.`
      const description = remarks.trim()
        ? `${details} Remarks: ${remarks.trim()}`
        : details

      setRequisitions((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                lines: updatedLines,
                status,
                timeline: [
                  ...record.timeline,
                  makeEvent(status, description, role),
                ],
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [can, deductStock, items, requisitions, role],
  )

  const completeRequisition = useCallback(
    (id: string) => {
      if (!can('stock:issue')) {
        return { ok: false as const, error: 'Your current demo role cannot complete requisitions.' }
      }

      const requisition = requisitions.find((record) => record.id === id)
      if (!requisition) return { ok: false as const, error: 'Requisition not found.' }
      if (requisition.status !== 'Issued') {
        return { ok: false as const, error: 'Only fully issued requisitions can be completed.' }
      }

      return setStatus(id, 'Completed', 'Requisition marked complete.', role)
    },
    [can, requisitions, role, setStatus],
  )

  const value = useMemo(
    () => ({
      requisitions,
      saveDraft,
      submitRequisition,
      approveRequisition,
      rejectRequisition,
      confirmIssue,
      completeRequisition,
    }),
    [
      requisitions,
      saveDraft,
      submitRequisition,
      approveRequisition,
      rejectRequisition,
      confirmIssue,
      completeRequisition,
    ],
  )

  return (
    <RequisitionContext.Provider value={value}>
      {children}
    </RequisitionContext.Provider>
  )
}
