import { createContext } from 'react'
import type { InventoryItem } from '../data/mockInventory'

export type InventoryItemFields = Omit<
  InventoryItem,
  'id' | 'currentQuantity' | 'unitValueZmw'
>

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

export type InventoryItemMutationResult =
  | { ok: true; item: InventoryItem }
  | { ok: false; error: string }

interface InventoryContextValue {
  items: InventoryItem[]
  createItem: (fields: InventoryItemFields) => InventoryItemMutationResult
  updateItem: (id: string, fields: InventoryItemFields) => InventoryItemMutationResult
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
