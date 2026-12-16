import { createContext } from 'react'
import type {
  StockAdjustmentCreatePayload,
  StockAdjustmentRecord,
} from '../services/api/stockControl'

export interface StockAdjustmentContextValue {
  adjustments: StockAdjustmentRecord[]
  isLoading: boolean
  error: Error | null
  createAdjustment: (
    input: StockAdjustmentCreatePayload,
  ) => Promise<StockAdjustmentRecord>
  approveAdjustment: (
    id: string,
    comments: string,
  ) => Promise<StockAdjustmentRecord>
  postAdjustment: (id: string) => Promise<StockAdjustmentRecord>
}

export const StockAdjustmentContext =
  createContext<StockAdjustmentContextValue | null>(null)
