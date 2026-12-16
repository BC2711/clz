import type {
  InventoryItem,
  InventoryLocation,
} from '../../data/mockInventory'
import type {
  InventoryCategory,
  InventoryStore,
  InventorySupplier,
  InventoryUnit,
  ItemListEntry,
  ItemRecord,
  StockBalance,
} from './inventory'

export interface InventoryLookups {
  categories: InventoryCategory[]
  units: InventoryUnit[]
  stores: InventoryStore[]
  suppliers?: InventorySupplier[]
  balances?: StockBalance[]
}

function numericValue(value: number | string | null): number {
  if (value === null) return 0
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) {
    throw new Error('The inventory API returned an invalid numeric value.')
  }
  return parsed
}

function locationsForItem(
  itemId: string,
  lookups: InventoryLookups,
): InventoryLocation[] | undefined {
  if (!lookups.balances) return undefined

  const storeById = new Map(lookups.stores.map((store) => [store.id, store]))
  return lookups.balances
    .filter((balance) => balance.item_id === itemId)
    .map((balance) => ({
      storeId: balance.store_id,
      storeName:
        storeById.get(balance.store_id)?.name ?? balance.store_code,
      binLocationId: balance.bin_location_id,
      binLocationCode: balance.bin_location_code,
      quantity: numericValue(balance.quantity_on_hand),
    }))
}

function mapItem(
  item: ItemRecord,
  quantity: number,
  stockStatus: ItemListEntry['stock_status'] | undefined,
  lookups: InventoryLookups,
): InventoryItem {
  const locations = locationsForItem(item.id, lookups)
  const storeNames = [...new Set(locations?.map((location) => location.storeName) ?? [])]
  const binNames = [
    ...new Set(
      locations
        ?.map((location) => location.binLocationCode)
        .filter((code): code is string => Boolean(code)) ?? [],
    ),
  ]
  const unit = lookups.units.find((record) => record.id === item.unit_id)
  const category = item.category_id
    ? lookups.categories.find((record) => record.id === item.category_id)?.name
    : undefined
  const supplier = item.supplier_id
    ? lookups.suppliers?.find((record) => record.id === item.supplier_id)?.name
    : undefined

  return {
    id: item.id,
    partNumber: item.part_number,
    description: item.name,
    category: category ?? (item.category_id ? 'Unavailable category' : 'Uncategorized'),
    categoryId: item.category_id,
    currentQuantity: quantity,
    unit: unit?.symbol || unit?.name || 'Unknown unit',
    unitId: item.unit_id,
    store: locations
      ? storeNames.join(', ') || 'No location assigned'
      : '',
    binLocation: locations
      ? binNames.join(', ') || 'No bin assigned'
      : '',
    minimumLevel: numericValue(item.minimum_stock_level),
    maximumLevel:
      item.maximum_stock_level === null
        ? null
        : numericValue(item.maximum_stock_level),
    expiryDate: item.expiry_date ?? undefined,
    supplier: supplier ?? (item.supplier_id ? 'Supplier linked' : undefined),
    supplierId: item.supplier_id,
    isActive: item.is_active,
    stockStatus:
      stockStatus ??
      (quantity <= 0
        ? 'out_of_stock'
        : quantity <= numericValue(item.minimum_stock_level)
          ? 'low_stock'
          : 'in_stock'),
    locations,
  }
}

export function mapInventoryListEntry(
  item: ItemListEntry,
  lookups: InventoryLookups,
): InventoryItem {
  return mapItem(
    item,
    numericValue(item.quantity_on_hand),
    item.stock_status,
    lookups,
  )
}

export function mapInventoryItemRecord(
  item: ItemRecord,
  quantity: number,
  lookups: InventoryLookups,
): InventoryItem {
  return mapItem(item, quantity, undefined, lookups)
}

export function sumStockBalances(balances: StockBalance[]): number {
  return balances.reduce(
    (total, balance) => total + numericValue(balance.quantity_on_hand),
    0,
  )
}
