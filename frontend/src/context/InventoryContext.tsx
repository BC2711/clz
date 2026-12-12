import { useCallback, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  initialInventoryItems,
  type InventoryItem,
} from '../data/mockInventory'
import {
  InventoryContext,
  type InventoryItemFields,
  type StockDeduction,
} from './InventoryContextValue'
import { useDemoRole } from './useDemoRole'

let nextDemoItemNumber = 1

export function InventoryProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<InventoryItem[]>(() => [
    ...initialInventoryItems,
  ])
  const { can } = useDemoRole()
  const itemsRef = useRef(items)

  const commitItems = useCallback(
    (update: (current: InventoryItem[]) => InventoryItem[]) => {
      const next = update(itemsRef.current)
      itemsRef.current = next
      setItems(next)
    },
    [],
  )

  const createItem = useCallback(
    (fields: InventoryItemFields) => {
      if (!can('inventory:manage')) {
        return { ok: false as const, error: 'Your current demo role cannot manage inventory items.' }
      }

      const item: InventoryItem = {
        ...fields,
        id: `demo-item-${nextDemoItemNumber++}`,
        currentQuantity: 0,
        unitValueZmw: 0,
      }

      commitItems((current) => [...current, item])
      return { ok: true as const, item }
    },
    [can, commitItems],
  )

  const updateItem = useCallback(
    (id: string, fields: InventoryItemFields) => {
      if (!can('inventory:manage')) {
        return { ok: false as const, error: 'Your current demo role cannot manage inventory items.' }
      }

      const currentItem = itemsRef.current.find((item) => item.id === id)
      if (!currentItem) {
        return { ok: false as const, error: 'The inventory item could not be found.' }
      }

      const item = { ...currentItem, ...fields }
      commitItems((current) =>
        current.map((record) => (record.id === id ? item : record)),
      )
      return { ok: true as const, item }
    },
    [can, commitItems],
  )

  const deductStock = useCallback(
    (deductions: StockDeduction[]) => {
      const totals = new Map<string, number>()

      for (const deduction of deductions) {
        if (!Number.isSafeInteger(deduction.quantity) || deduction.quantity <= 0) {
          return { ok: false as const, error: 'Issued quantities must be positive whole numbers.' }
        }
        totals.set(
          deduction.itemId,
          (totals.get(deduction.itemId) ?? 0) + deduction.quantity,
        )
      }

      for (const [itemId, quantity] of totals) {
        const item = itemsRef.current.find((record) => record.id === itemId)
        if (!item) {
          return { ok: false as const, error: 'An inventory item could not be found.' }
        }
        if (quantity > item.currentQuantity) {
          return {
            ok: false as const,
            error: `${item.partNumber} has only ${item.currentQuantity} ${item.unit} available.`,
          }
        }
      }

      commitItems((current) =>
        current.map((item) => ({
          ...item,
          currentQuantity:
            item.currentQuantity - (totals.get(item.id) ?? 0),
        })),
      )
      return { ok: true as const }
    },
    [commitItems],
  )

  const transferToQuarantine = useCallback(
    (itemId: string, quantity: number) => {
      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        return {
          ok: false as const,
          error: 'Quarantine transfer quantities must be positive whole numbers.',
        }
      }
      const currentItem = itemsRef.current.find((item) => item.id === itemId)
      if (!currentItem) {
        return { ok: false as const, error: 'The inventory item could not be found.' }
      }
      if (quantity > currentItem.currentQuantity) {
        return {
          ok: false as const,
          error: `${currentItem.partNumber} has only ${currentItem.currentQuantity} available to transfer.`,
        }
      }

      commitItems((current) =>
        current.map((item) =>
          item.id === itemId
            ? { ...item, currentQuantity: item.currentQuantity - quantity }
            : item,
        ),
      )
      return { ok: true as const }
    },
    [commitItems],
  )

  const applyStockAdjustment = useCallback(
    (
      itemId: string,
      expectedPreviousQuantity: number,
      proposedQuantity: number,
    ) => {
      if (
        !Number.isSafeInteger(expectedPreviousQuantity) ||
        expectedPreviousQuantity < 0 ||
        !Number.isSafeInteger(proposedQuantity) ||
        proposedQuantity < 0
      ) {
        return {
          ok: false as const,
          error: 'Stock balances must be non-negative whole numbers.',
        }
      }

      const currentItem = itemsRef.current.find((item) => item.id === itemId)
      if (!currentItem) {
        return { ok: false as const, error: 'The inventory item could not be found.' }
      }
      if (currentItem.currentQuantity !== expectedPreviousQuantity) {
        return {
          ok: false as const,
          error: `The current balance for ${currentItem.partNumber} changed. Review the adjustment before posting.`,
        }
      }

      commitItems((current) =>
        current.map((item) =>
          item.id === itemId
            ? { ...item, currentQuantity: proposedQuantity }
            : item,
        ),
      )
      return { ok: true as const }
    },
    [commitItems],
  )

  const value = useMemo(
    () => ({
      items,
      createItem,
      updateItem,
      deductStock,
      transferToQuarantine,
      applyStockAdjustment,
    }),
    [
      items,
      createItem,
      updateItem,
      deductStock,
      transferToQuarantine,
      applyStockAdjustment,
    ],
  )

  return (
    <InventoryContext.Provider value={value}>
      {children}
    </InventoryContext.Provider>
  )
}

