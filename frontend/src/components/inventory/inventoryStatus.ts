import type { InventoryItem } from '../../data/mockInventory'

export type InventoryStatus =
  | 'In stock'
  | 'Low stock'
  | 'Out of stock'
  | 'Inactive'

export function getInventoryStatus(item: InventoryItem): InventoryStatus {
  if (item.isActive === false) return 'Inactive'
  if (item.stockStatus === 'out_of_stock') return 'Out of stock'
  if (item.stockStatus === 'low_stock') return 'Low stock'
  if (item.stockStatus === 'in_stock') return 'In stock'
  if (item.currentQuantity === 0) return 'Out of stock'
  if (item.currentQuantity <= item.minimumLevel) return 'Low stock'
  return 'In stock'
}
