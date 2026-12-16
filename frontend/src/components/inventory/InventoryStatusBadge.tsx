import type { InventoryItem } from '../../data/mockInventory'
import { getInventoryStatus } from './inventoryStatus'

export function InventoryStatusBadge({ item }: { item: InventoryItem }) {
  const status = getInventoryStatus(item)
  const tone =
    status === 'In stock'
      ? 'green'
      : status === 'Low stock'
        ? 'amber'
        : status === 'Inactive'
          ? 'grey'
          : 'red'

  return (
    <span className={`inventory-status-badge inventory-status-badge--${tone}`}>
      <i aria-hidden="true" />
      {status}
    </span>
  )
}
