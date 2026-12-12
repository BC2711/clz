import type { InventoryItem } from '../../data/mockInventory'

export type InventoryStatus = 'In stock' | 'Low stock' | 'Out of stock'

export function getInventoryStatus(item: InventoryItem): InventoryStatus {
  if (item.currentQuantity === 0) return 'Out of stock'
  if (item.currentQuantity < item.minimumLevel) return 'Low stock'
  return 'In stock'
}
