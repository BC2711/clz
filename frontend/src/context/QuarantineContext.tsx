import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  initialQuarantineRecords,
  type QuarantineRecord,
} from '../data/mockQuarantine'
import { useDemoRole } from './useDemoRole'
import { useInventory } from './useInventory'
import {
  QuarantineContext,
  type NewQuarantineRecord,
  type QuarantineResult,
} from './QuarantineContextValue'

let nextQuarantineNumber = 3

function now(): string {
  return new Date().toISOString()
}

function permissionError(roleName: string): QuarantineResult {
  return {
    ok: false,
    error: `The ${roleName} demo role is not permitted to perform this action.`,
  }
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  )
}

export function QuarantineProvider({ children }: { children: ReactNode }) {
  const [records, setRecords] =
    useState<QuarantineRecord[]>(initialQuarantineRecords)
  const { role, can } = useDemoRole()
  const { items, transferToQuarantine: transferInventoryToQuarantine } =
    useInventory()

  const createRecord = useCallback(
    (input: NewQuarantineRecord) => {
      if (!can('quarantine:identify')) {
        return {
          ok: false as const,
          error: `The ${role} demo role cannot identify stock for quarantine.`,
        }
      }
      const item = items.find((record) => record.id === input.itemId)
      if (!item) return { ok: false as const, error: 'Select a valid inventory item.' }
      if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
        return { ok: false as const, error: 'Enter a positive whole quantity.' }
      }
      if (input.quantity > item.currentQuantity) {
        return {
          ok: false as const,
          error: `${item.partNumber} has only ${item.currentQuantity} available to quarantine.`,
        }
      }
      if (!input.reason.trim() || !input.identifiedBy.trim()) {
        return { ok: false as const, error: 'Enter the quarantine reason and identifying officer.' }
      }
      const number = nextQuarantineNumber++
      const timestamp = now()
      const id = `quarantine-demo-${number}`
      const record: QuarantineRecord = {
        ...input,
        id,
        reference: `QTN-${new Date().getFullYear()}-${String(number).padStart(3, '0')}`,
        quantity: input.quantity,
        reason: input.reason.trim(),
        identifiedBy: input.identifiedBy.trim(),
        identifiedAt: timestamp,
        sourceStore: item.store,
        sourceBin: item.binLocation,
        status: 'Identified',
        transferAt: undefined,
        inspectionFindings: '',
        recommendation: '',
        timeline: [
          {
            id: `${id}-event-1`,
            date: timestamp,
            status: 'Identified',
            note: 'Item identified; it has not yet been moved to quarantine.',
            actor: input.identifiedBy.trim(),
          },
        ],
      }
      setRecords((current) => [record, ...current])
      return { ok: true as const, id }
    },
    [items, role, can],
  )

  const transferToQuarantine = useCallback(
    (id: string): QuarantineResult => {
      if (!can('quarantine:transfer')) {
        return permissionError(role)
      }
      const record = records.find((item) => item.id === id)
      if (!record) return { ok: false, error: 'Quarantine record not found.' }
      if (record.status !== 'Identified') {
        return { ok: false, error: 'Only identified items can be transferred to quarantine.' }
      }
      const inventoryResult = transferInventoryToQuarantine(
        record.itemId,
        record.quantity,
      )
      if (!inventoryResult.ok) return inventoryResult
      const timestamp = now()
      setRecords((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'Quarantined',
                transferAt: timestamp,
                timeline: [
                  {
                    id: `${item.id}-event-${item.timeline.length + 1}`,
                    date: timestamp,
                    status: 'Quarantined',
                    note: `Confirmed transfer of ${item.quantity} to ${item.quarantineLocation}.`,
                    actor: item.identifiedBy,
                  },
                  ...item.timeline,
                ],
              }
            : item,
        ),
      )
      return { ok: true }
    },
    [records, role, can, transferInventoryToQuarantine],
  )

  const recordInspection = useCallback(
    (
      id: string,
      findings: string,
      recommendation: string,
      inspector: string,
    ): QuarantineResult => {
      if (!can('quarantine:inspect')) {
        return permissionError(role)
      }
      const record = records.find((item) => item.id === id)
      if (!record) return { ok: false, error: 'Quarantine record not found.' }
      if (record.status !== 'Quarantined') {
        return { ok: false, error: 'Inspection is available only after transfer to quarantine.' }
      }
      if (!findings.trim() || !recommendation.trim() || !inspector.trim()) {
        return {
          ok: false,
          error: 'Enter inspection findings, a recommendation, and the inspecting officer.',
        }
      }
      const timestamp = now()
      setRecords((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                inspectionFindings: findings.trim(),
                recommendation: recommendation.trim(),
                inspectionOfficer: inspector.trim(),
                timeline: [
                  {
                    id: `${item.id}-event-${item.timeline.length + 1}`,
                    date: timestamp,
                    status: item.status,
                    note: 'Inspection findings and recommendation recorded.',
                    actor: inspector.trim(),
                  },
                  ...item.timeline,
                ],
              }
            : item,
        ),
      )
      return { ok: true }
    },
    [records, role, can],
  )

  const submitForDisposalApproval = useCallback(
    (id: string): QuarantineResult => {
      if (!can('quarantine:inspect')) {
        return permissionError(role)
      }
      const record = records.find((item) => item.id === id)
      if (!record) return { ok: false, error: 'Quarantine record not found.' }
      if (record.status !== 'Quarantined') {
        return { ok: false, error: 'Only quarantined items can be submitted for disposal approval.' }
      }
      if (
        !record.inspectionFindings.trim() ||
        !record.recommendation.trim() ||
        !record.inspectionOfficer?.trim()
      ) {
        return {
          ok: false,
          error: 'Record inspection findings, a recommendation, and the inspecting officer before submitting.',
        }
      }
      const timestamp = now()
      setRecords((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'Pending Disposal Approval',
                submittedAt: timestamp,
                timeline: [
                  {
                    id: `${item.id}-event-${item.timeline.length + 1}`,
                    date: timestamp,
                    status: 'Pending Disposal Approval',
                    note: 'Submitted to the authorised disposal approver.',
                    actor: item.identifiedBy,
                  },
                  ...item.timeline,
                ],
              }
            : item,
        ),
      )
      return { ok: true }
    },
    [records, role, can],
  )

  const approveDisposal = useCallback(
    (id: string, approver: string): QuarantineResult => {
      if (!can('disposal:approve')) {
        return permissionError(role)
      }
      const record = records.find((item) => item.id === id)
      if (!record) return { ok: false, error: 'Quarantine record not found.' }
      if (record.status !== 'Pending Disposal Approval') {
        return { ok: false, error: 'Only pending disposal requests can be authorised.' }
      }
      if (!approver.trim()) {
        return { ok: false, error: 'Enter the authorised disposal approver name.' }
      }
      const timestamp = now()
      setRecords((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'Approved for Disposal',
                authorizedApprover: approver.trim(),
                approvedAt: timestamp,
                timeline: [
                  {
                    id: `${item.id}-event-${item.timeline.length + 1}`,
                    date: timestamp,
                    status: 'Approved for Disposal',
                    note: 'Disposal authorised; final stock record update is still required.',
                    actor: approver.trim(),
                  },
                  ...item.timeline,
                ],
              }
            : item,
        ),
      )
      return { ok: true }
    },
    [records, role, can],
  )

  const finalizeDisposal = useCallback(
    (
      id: string,
      disposalDate: string,
      responsibleOfficer: string,
    ): QuarantineResult => {
      if (!can('disposal:finalize')) {
        return permissionError(role)
      }
      const record = records.find((item) => item.id === id)
      if (!record) return { ok: false, error: 'Quarantine record not found.' }
      if (record.status !== 'Approved for Disposal') {
        return { ok: false, error: 'Disposal must be authorised before the final stock record update.' }
      }
      if (!validDate(disposalDate)) {
        return { ok: false, error: 'Enter a valid disposal date.' }
      }
      if (!responsibleOfficer.trim()) {
        return { ok: false, error: 'Enter the responsible disposal officer.' }
      }
      const timestamp = now()
      setRecords((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'Disposed',
                disposalDate,
                responsibleOfficer: responsibleOfficer.trim(),
                finalStockRecordUpdatedAt: timestamp,
                timeline: [
                  {
                    id: `${item.id}-event-${item.timeline.length + 1}`,
                    date: timestamp,
                    status: 'Disposed',
                    note: `Disposal recorded for ${disposalDate}; quarantined balance closed in the demo register.`,
                    actor: responsibleOfficer.trim(),
                  },
                  ...item.timeline,
                ],
              }
            : item,
        ),
      )
      return { ok: true }
    },
    [records, role, can],
  )

  const value = useMemo(
    () => ({
      records,
      createRecord,
      transferToQuarantine,
      recordInspection,
      submitForDisposalApproval,
      approveDisposal,
      finalizeDisposal,
    }),
    [
      records,
      createRecord,
      transferToQuarantine,
      recordInspection,
      submitForDisposalApproval,
      approveDisposal,
      finalizeDisposal,
    ],
  )

  return (
    <QuarantineContext.Provider value={value}>
      {children}
    </QuarantineContext.Provider>
  )
}
