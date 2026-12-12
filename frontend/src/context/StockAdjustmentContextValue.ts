import { createContext } from 'react'
import type { StockAdjustment } from '../data/mockStockControls'

export type NewStockAdjustment = Omit<
  StockAdjustment,
  | 'id'
  | 'reference'
  | 'status'
  | 'approvedBy'
  | 'approvedAt'
  | 'postedAt'
>

export type StockAdjustmentResult =
  | { ok: true }
  | { ok: false; error: string }

export interface StockAdjustmentContextValue {
  adjustments: StockAdjustment[]
  createAdjustment: (
    input: NewStockAdjustment,
    submitForApproval: boolean,
  ) => StockAdjustment
  submitDraftAdjustment: (id: string) => StockAdjustmentResult
  approveAdjustment: (
    id: string,
    approverName: string,
  ) => StockAdjustmentResult
  postAdjustment: (id: string) => StockAdjustmentResult
}

export const StockAdjustmentContext =
  createContext<StockAdjustmentContextValue | null>(null)
