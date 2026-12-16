import { createContext } from 'react'
import type { InventoryItem } from '../data/mockInventory'

export interface StockDeduction {
  itemId: string
  quantity: number
}

export type StockDeductionResult =
  | { ok: true }
  | { ok: false; error: string }

export type StockAdjustmentResult =
  | { ok: true }
  | { ok: false; error: string }

interface InventoryContextValue {
  items: InventoryItem[]
  isLoading: boolean
  error: Error | null
  deductStock: (deductions: StockDeduction[]) => StockDeductionResult
  transferToQuarantine: (
    itemId: string,
    quantity: number,
  ) => StockDeductionResult
  applyStockAdjustment: (
    itemId: string,
    expectedPreviousQuantity: number,
    proposedQuantity: number,
  ) => StockAdjustmentResult
}

export const InventoryContext =
  createContext<InventoryContextValue | null>(null)
