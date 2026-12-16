import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  getAllInventoryItems,
  getAllStockBalances,
  getInventoryCategories,
  getInventoryStores,
  getInventoryUnits,
} from '../services/api/inventory'
import { mapInventoryListEntry } from '../services/api/inventoryMapper'
import { usePermissions } from './usePermissions'
import { InventoryContext } from './InventoryContextValue'
import type {
  StockAdjustmentResult,
  StockDeduction,
  StockDeductionResult,
} from './InventoryContextValue'

export function InventoryProvider({ children }: { children: ReactNode }) {
  const { hasPermission } = usePermissions()
  const canReadInventory = hasPermission('inventory:read')
  const inventoryQuery = useQuery({
    queryKey: ['inventory', 'all'],
    queryFn: async ({ signal }) => {
      const [records, categories, units, stores, balances] = await Promise.all([
        getAllInventoryItems({}, signal),
        getInventoryCategories(false, signal),
        getInventoryUnits(false, signal),
        getInventoryStores(false, signal),
        getAllStockBalances(signal),
      ])
      const lookups = { categories, units, stores, balances }
      return records.map((record) => mapInventoryListEntry(record, lookups))
    },
    enabled: canReadInventory,
  })

  const deductStock = (_deductions: StockDeduction[]): StockDeductionResult => ({
    ok: false,
    error: 'Stock issuing must be completed through the stock issue API.',
  })

  const transferToQuarantine = (_itemId: string, _quantity: number): StockDeductionResult => ({
    ok: false,
    error: 'Quarantine transfers must be completed through the stock transfer API.',
  })

  const applyStockAdjustment = (
    _itemId: string,
    _expectedPreviousQuantity: number,
    _proposedQuantity: number,
  ): StockAdjustmentResult => ({
    ok: false,
    error: 'Stock adjustments must be completed through the stock adjustment API.',
  })

  return (
    <InventoryContext.Provider
      value={{
        items: inventoryQuery.data ?? [],
        isLoading: canReadInventory && inventoryQuery.isPending,
        error: inventoryQuery.error,
        deductStock,
        transferToQuarantine,
        applyStockAdjustment,
      }}
    >
      {children}
    </InventoryContext.Provider>
  )
}
