import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { initialStockAdjustments } from '../data/mockStockControls'
import { useInventory } from './useInventory'
import {
  StockAdjustmentContext,
  type NewStockAdjustment,
  type StockAdjustmentResult,
} from './StockAdjustmentContextValue'

let nextAdjustmentNumber = 27

export function StockAdjustmentProvider({
  children,
}: {
  children: ReactNode
}) {
  const [adjustments, setAdjustments] = useState(initialStockAdjustments)
  const { applyStockAdjustment } = useInventory()

  const createAdjustment = useCallback(
    (input: NewStockAdjustment, submitForApproval: boolean) => {
      const number = nextAdjustmentNumber++
      const adjustment = {
        ...input,
        id: `adjustment-demo-${number}`,
        reference: `ADJ-${new Date().getFullYear()}-${String(number).padStart(3, '0')}`,
        status: submitForApproval ? 'Pending Approval' as const : 'Draft' as const,
      }
      setAdjustments((current) => [adjustment, ...current])
      return adjustment
    },
    [],
  )

  const submitDraftAdjustment = useCallback(
    (id: string): StockAdjustmentResult => {
      const adjustment = adjustments.find((record) => record.id === id)
      if (!adjustment) return { ok: false, error: 'Adjustment request not found.' }
      if (adjustment.status !== 'Draft') {
        return { ok: false, error: 'Only draft adjustments can be submitted.' }
      }
      setAdjustments((current) =>
        current.map((record) =>
          record.id === id
            ? { ...record, status: 'Pending Approval' }
            : record,
        ),
      )
      return { ok: true }
    },
    [adjustments],
  )

  const approveAdjustment = useCallback(
    (id: string, approverName: string): StockAdjustmentResult => {
      const adjustment = adjustments.find((record) => record.id === id)
      if (!adjustment) return { ok: false, error: 'Adjustment request not found.' }
      if (adjustment.status !== 'Pending Approval') {
        return {
          ok: false,
          error: 'Only pending adjustment requests can be approved.',
        }
      }
      const submittedApprover = approverName.trim()
      if (!submittedApprover) {
        return { ok: false, error: 'Enter the authorised approver name.' }
      }
      if (
        submittedApprover.toLocaleLowerCase() !==
        adjustment.authorisedApprover.trim().toLocaleLowerCase()
      ) {
        return {
          ok: false,
          error: 'The approver name does not match the authorised approver on this request.',
        }
      }

      setAdjustments((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                status: 'Approved',
                approvedBy: submittedApprover,
                approvedAt: new Date().toISOString(),
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [adjustments],
  )

  const postAdjustment = useCallback(
    (id: string): StockAdjustmentResult => {
      const adjustment = adjustments.find((record) => record.id === id)
      if (!adjustment) return { ok: false, error: 'Adjustment request not found.' }
      if (adjustment.status !== 'Approved') {
        return {
          ok: false,
          error: 'An adjustment must be approved before it can be posted.',
        }
      }

      const result = applyStockAdjustment(
        adjustment.itemId,
        adjustment.previousBalance,
        adjustment.proposedBalance,
      )
      if (!result.ok) return result

      setAdjustments((current) =>
        current.map((record) =>
          record.id === id
            ? {
                ...record,
                status: 'Posted',
                postedAt: new Date().toISOString(),
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [adjustments, applyStockAdjustment],
  )

  const value = useMemo(
    () => ({
      adjustments,
      createAdjustment,
      submitDraftAdjustment,
      approveAdjustment,
      postAdjustment,
    }),
    [
      adjustments,
      createAdjustment,
      submitDraftAdjustment,
      approveAdjustment,
      postAdjustment,
    ],
  )

  return (
    <StockAdjustmentContext.Provider value={value}>
      {children}
    </StockAdjustmentContext.Provider>
  )
}
