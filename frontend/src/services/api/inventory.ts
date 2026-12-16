import { apiRequest } from './client'

export type ApiNumber = number | string
export type InventoryStockStatus = 'in_stock' | 'low_stock' | 'out_of_stock'
export type InventorySortField =
  | 'part_number'
  | 'name'
  | 'quantity_on_hand'
  | 'minimum_stock_level'
  | 'maximum_stock_level'
  | 'expiry_date'
  | 'stock_status'

export interface ItemRecord {
  id: string
  part_number: string
  name: string
  description: string | null
  category_id: string | null
  unit_id: string
  minimum_stock_level: ApiNumber
  maximum_stock_level: ApiNumber | null
  expiry_date: string | null
  supplier_id: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ItemListEntry extends ItemRecord {
  quantity_on_hand: ApiNumber
  stock_status: InventoryStockStatus
}

export interface ItemListResponse {
  items: ItemListEntry[]
  offset: number
  limit: number
  total: number
}

export interface ItemCreatePayload {
  part_number: string
  name: string
  description?: string | null
  category_id: string | null
  unit_id: string
  minimum_stock_level: number
  maximum_stock_level: number | null
  expiry_date: string | null
  supplier_id: string | null
}

export type ItemUpdatePayload = Partial<ItemCreatePayload> & {
  is_active?: boolean
}

export interface InventoryCategory {
  id: string
  code: string
  name: string
  description: string | null
  parent_id: string | null
  is_active: boolean
}

export interface InventoryUnit {
  id: string
  code: string
  name: string
  symbol: string | null
  is_active: boolean
}

export interface InventoryStore {
  id: string
  code: string
  name: string
  description: string | null
  is_active: boolean
}

export interface InventoryBinLocation {
  id: string
  store_id: string
  code: string
  name: string | null
  is_active: boolean
  is_quarantine: boolean
}

export interface InventorySupplier {
  id: string
  code: string
  name: string
  is_active: boolean
}

export interface StockBalance {
  item_id: string
  item_part_number: string
  item_name: string
  minimum_stock_level: ApiNumber
  store_id: string
  store_code: string
  bin_location_id: string | null
  bin_location_code: string | null
  quantity_on_hand: ApiNumber
  stock_status: InventoryStockStatus
  updated_at: string
}

export interface StockMovement {
  id: string
  item_id: string
  item_part_number: string
  store_id: string
  store_code: string
  bin_location_id: string | null
  bin_location_code: string | null
  transaction_type: 'receipt' | 'issue' | 'return' | 'transfer' | 'adjustment' | 'disposal'
  quantity_in: ApiNumber
  quantity_out: ApiNumber
  previous_balance: ApiNumber
  new_balance: ApiNumber
  reference_number: string
  responsible_user_id: string | null
  transaction_at: string
  remarks: string | null
}

export interface ReorderFormula {
  expression: string | null
}

export interface InventoryConventions {
  part_number_pattern: string | null
  bin_location_pattern: string | null
}

export interface ReplenishmentLocation {
  store_id: string
  store_code: string
  bin_location_id: string | null
  bin_location_code: string | null
  quantity_on_hand: ApiNumber
}

export interface ReplenishmentItem {
  item_id: string
  part_number: string
  description: string
  category_id: string | null
  category: string | null
  current_quantity: ApiNumber
  minimum_level: ApiNumber
  suggested_reorder_quantity: ApiNumber
  supplier_id: string | null
  supplier: string | null
  locations: ReplenishmentLocation[]
}

export interface ReplenishmentReport {
  generated_at: string
  formula: string
  items: ReplenishmentItem[]
  offset: number
  limit: number
  total: number
}

export interface StockTransactionFilters {
  item_id?: string
  store_id?: string
  bin_location_id?: string
  transaction_type?: StockMovement['transaction_type']
  from_time?: string
  to_time?: string
  offset?: number
  limit?: number
}

export interface InventoryItemFilters {
  search?: string
  categoryId?: string
  storeId?: string
  stockStatus?: InventoryStockStatus
  includeInactive?: boolean
  offset?: number
  limit?: number
  sortBy?: InventorySortField
  sortOrder?: 'asc' | 'desc'
}

export function getInventoryItems(
  filters: InventoryItemFilters = {},
  signal?: AbortSignal,
): Promise<ItemListResponse> {
  return apiRequest<ItemListResponse>({
    method: 'GET',
    url: '/inventory/items',
    params: {
      search: filters.search,
      category_id: filters.categoryId,
      store_id: filters.storeId,
      stock_status: filters.stockStatus,
      include_inactive: filters.includeInactive,
      offset: filters.offset ?? 0,
      limit: filters.limit ?? 50,
      sort_by: filters.sortBy,
      sort_order: filters.sortOrder,
    },
    signal,
  })
}

export function getLowStockItems(
  filters: Pick<InventoryItemFilters, 'storeId' | 'offset' | 'limit'> = {},
  signal?: AbortSignal,
): Promise<ItemListResponse> {
  return apiRequest<ItemListResponse>({
    method: 'GET',
    url: '/inventory/stock-balances/low-stock',
    params: {
      store_id: filters.storeId,
      offset: filters.offset ?? 0,
      limit: filters.limit ?? 50,
    },
    signal,
  })
}

export async function getAllLowStockItems(
  storeId?: string,
  signal?: AbortSignal,
): Promise<ItemListEntry[]> {
  const items: ItemListEntry[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await getLowStockItems({ storeId, offset, limit }, signal)
    items.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }

  return items
}

export async function getAllInventoryItems(
  filters: Omit<InventoryItemFilters, 'offset' | 'limit'> = {},
  signal?: AbortSignal,
): Promise<ItemListEntry[]> {
  const items: ItemListEntry[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await getInventoryItems({ ...filters, offset, limit }, signal)
    items.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }

  return items
}

async function getCatalogPages<T>(
  url: string,
  includeInactive: boolean,
  signal?: AbortSignal,
): Promise<T[]> {
  const records: T[] = []
  const limit = 200
  let offset = 0
  let page: T[]
  do {
    page = await apiRequest<T[]>({
      method: 'GET',
      url,
      params: { include_inactive: includeInactive, offset, limit },
      signal,
    })
    records.push(...page)
    offset += page.length
  } while (page.length === limit)
  return records
}

export function getInventoryCategories(
  includeInactive = false,
  signal?: AbortSignal,
): Promise<InventoryCategory[]> {
  return getCatalogPages<InventoryCategory>(
    '/inventory/categories',
    includeInactive,
    signal,
  )
}

export function getInventoryUnits(
  includeInactive = false,
  signal?: AbortSignal,
): Promise<InventoryUnit[]> {
  return getCatalogPages<InventoryUnit>('/inventory/units', includeInactive, signal)
}

export function getInventoryStores(
  includeInactive = false,
  signal?: AbortSignal,
): Promise<InventoryStore[]> {
  return getCatalogPages<InventoryStore>('/inventory/stores', includeInactive, signal)
}

export function getInventoryBinLocations(
  storeId: string,
  includeInactive = false,
  signal?: AbortSignal,
): Promise<InventoryBinLocation[]> {
  return getCatalogPages<InventoryBinLocation>(
    `/inventory/stores/${encodeURIComponent(storeId)}/bin-locations`,
    includeInactive,
    signal,
  )
}

export function createInventoryCategory(payload: {
  code: string
  name: string
  description: string | null
  parent_id: string | null
}): Promise<InventoryCategory> {
  return apiRequest({
    method: 'POST',
    url: '/inventory/categories',
    data: payload,
  })
}

export function updateInventoryCategory(
  categoryId: string,
  payload: Partial<{
    code: string
    name: string
    description: string | null
    parent_id: string | null
    is_active: boolean
  }>,
): Promise<InventoryCategory> {
  return apiRequest({
    method: 'PATCH',
    url: `/inventory/categories/${encodeURIComponent(categoryId)}`,
    data: payload,
  })
}

export function deactivateInventoryCategory(categoryId: string): Promise<void> {
  return apiRequest({
    method: 'DELETE',
    url: `/inventory/categories/${encodeURIComponent(categoryId)}`,
  })
}

export function createInventoryUnit(payload: {
  code: string
  name: string
  symbol: string | null
}): Promise<InventoryUnit> {
  return apiRequest({
    method: 'POST',
    url: '/inventory/units',
    data: payload,
  })
}

export function updateInventoryUnit(
  unitId: string,
  payload: Partial<{
    code: string
    name: string
    symbol: string | null
    is_active: boolean
  }>,
): Promise<InventoryUnit> {
  return apiRequest({
    method: 'PATCH',
    url: `/inventory/units/${encodeURIComponent(unitId)}`,
    data: payload,
  })
}

export function deactivateInventoryUnit(unitId: string): Promise<void> {
  return apiRequest({
    method: 'DELETE',
    url: `/inventory/units/${encodeURIComponent(unitId)}`,
  })
}

export function createInventoryStore(payload: {
  code: string
  name: string
  description: string | null
}): Promise<InventoryStore> {
  return apiRequest({
    method: 'POST',
    url: '/inventory/stores',
    data: payload,
  })
}

export function updateInventoryStore(
  storeId: string,
  payload: Partial<{
    code: string
    name: string
    description: string | null
    is_active: boolean
  }>,
): Promise<InventoryStore> {
  return apiRequest({
    method: 'PATCH',
    url: `/inventory/stores/${encodeURIComponent(storeId)}`,
    data: payload,
  })
}

export function deactivateInventoryStore(storeId: string): Promise<void> {
  return apiRequest({
    method: 'DELETE',
    url: `/inventory/stores/${encodeURIComponent(storeId)}`,
  })
}

export function createInventoryBinLocation(
  storeId: string,
  payload: { code: string; name: string | null; is_quarantine: boolean },
): Promise<InventoryBinLocation> {
  return apiRequest({
    method: 'POST',
    url: `/inventory/stores/${encodeURIComponent(storeId)}/bin-locations`,
    data: payload,
  })
}

export function updateInventoryBinLocation(
  binLocationId: string,
  payload: Partial<{
    code: string
    name: string | null
    is_active: boolean
    is_quarantine: boolean
  }>,
): Promise<InventoryBinLocation> {
  return apiRequest({
    method: 'PATCH',
    url: `/inventory/bin-locations/${encodeURIComponent(binLocationId)}`,
    data: payload,
  })
}

export function deactivateInventoryBinLocation(binLocationId: string): Promise<void> {
  return apiRequest({
    method: 'DELETE',
    url: `/inventory/bin-locations/${encodeURIComponent(binLocationId)}`,
  })
}

export async function getInventorySuppliers(
  activeOnly = true,
  signal?: AbortSignal,
): Promise<InventorySupplier[]> {
  const response = await apiRequest<{
    items: InventorySupplier[]
    offset: number
    limit: number
    total: number
  }>({
    method: 'GET',
    url: '/suppliers',
    params: { offset: 0, limit: 200, active_only: activeOnly },
    signal,
  })
  return response.items
}

export function getInventoryItem(
  itemId: string,
  signal?: AbortSignal,
): Promise<ItemRecord> {
  return apiRequest<ItemRecord>({
    method: 'GET',
    url: `/inventory/items/${encodeURIComponent(itemId)}`,
    signal,
  })
}

export function createInventoryItem(
  payload: ItemCreatePayload,
): Promise<ItemRecord> {
  return apiRequest<ItemRecord>({
    method: 'POST',
    url: '/inventory/items',
    data: payload,
  })
}

export function updateInventoryItem(
  itemId: string,
  payload: ItemUpdatePayload,
): Promise<ItemRecord> {
  return apiRequest<ItemRecord>({
    method: 'PATCH',
    url: `/inventory/items/${encodeURIComponent(itemId)}`,
    data: payload,
  })
}

export function deactivateInventoryItem(itemId: string): Promise<void> {
  return apiRequest<void>({
    method: 'DELETE',
    url: `/inventory/items/${encodeURIComponent(itemId)}`,
  })
}

export async function getAllStockBalances(
  signal?: AbortSignal,
  storeId?: string,
): Promise<StockBalance[]> {
  const balances: StockBalance[] = []
  const limit = 200
  let offset = 0
  let page: StockBalance[]
  do {
    page = await apiRequest<StockBalance[]>({
      method: 'GET',
      url: '/inventory/stock-balances',
      params: { store_id: storeId, offset, limit },
      signal,
    })
    balances.push(...page)
    offset += page.length
  } while (page.length === limit)
  return balances
}

export function getInventoryReorderFormula(
  signal?: AbortSignal,
): Promise<ReorderFormula> {
  return apiRequest({
    method: 'GET',
    url: '/inventory/reorder-formula',
    signal,
  })
}

export function updateInventoryReorderFormula(
  expression: string | null,
): Promise<ReorderFormula> {
  return apiRequest({
    method: 'PUT',
    url: '/inventory/reorder-formula',
    data: { expression },
  })
}

export function getInventoryConventions(
  signal?: AbortSignal,
): Promise<InventoryConventions> {
  return apiRequest({
    method: 'GET',
    url: '/inventory/conventions',
    signal,
  })
}

export function updateInventoryConventions(
  conventions: InventoryConventions,
): Promise<InventoryConventions> {
  return apiRequest({
    method: 'PUT',
    url: '/inventory/conventions',
    data: conventions,
  })
}

export function getReplenishmentReport(
  filters: {
    search?: string
    category_id?: string
    store_id?: string
    offset?: number
    limit?: number
  } = {},
  signal?: AbortSignal,
): Promise<ReplenishmentReport> {
  return apiRequest({
    method: 'GET',
    url: '/inventory/replenishment',
    params: filters,
    signal,
  })
}

export async function getAllReplenishmentReport(
  filters: Omit<Parameters<typeof getReplenishmentReport>[0], 'offset' | 'limit'> = {},
  signal?: AbortSignal,
): Promise<ReplenishmentReport> {
  const items: ReplenishmentItem[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY
  let report: ReplenishmentReport | undefined

  while (offset < total) {
    report = await getReplenishmentReport({ ...filters, offset, limit }, signal)
    items.push(...report.items)
    total = report.total
    if (report.items.length === 0) break
    offset += report.items.length
  }

  if (!report) {
    report = await getReplenishmentReport({ ...filters, offset: 0, limit }, signal)
  }
  return { ...report, items, offset: 0, limit, total: report.total }
}

export async function getAllStockTransactions(
  filters: Omit<StockTransactionFilters, 'offset' | 'limit'> = {},
  signal?: AbortSignal,
): Promise<StockMovement[]> {
  const records: StockMovement[] = []
  const limit = 200
  let offset = 0

  while (true) {
    const page = await apiRequest<StockMovement[]>({
      method: 'GET',
      url: '/inventory/stock-transactions',
      params: { ...filters, offset, limit },
      signal,
    })
    records.push(...page)
    if (page.length < limit) return records
    offset += page.length
  }
}

export async function getStockBalances(
  itemId: string,
  signal?: AbortSignal,
): Promise<StockBalance[]> {
  const balances: StockBalance[] = []
  const limit = 200
  let offset = 0
  let page: StockBalance[]
  do {
    page = await apiRequest<StockBalance[]>({
      method: 'GET',
      url: '/inventory/stock-balances',
      params: { item_id: itemId, offset, limit },
      signal,
    })
    balances.push(...page)
    offset += page.length
  } while (page.length === limit)
  return balances
}

export function getItemMovements(
  itemId: string,
  offset: number,
  limit: number,
  signal?: AbortSignal,
): Promise<StockMovement[]> {
  return apiRequest<StockMovement[]>({
    method: 'GET',
    url: `/inventory/items/${encodeURIComponent(itemId)}/movements`,
    params: { offset, limit },
    signal,
  })
}
