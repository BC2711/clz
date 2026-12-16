import {
  categories,
  inventoryItems as dashboardItems,
  stores,
} from './mockDashboard'

export interface InventoryItem {
  id: string
  partNumber: string
  description: string
  category: string
  categoryId?: string | null
  currentQuantity: number
  unit: string
  unitId?: string
  store: string
  binLocation: string
  minimumLevel: number
  maximumLevel: number | null
  expiryDate?: string
  supplier?: string
  supplierId?: string | null
  isActive?: boolean
  stockStatus?: 'in_stock' | 'low_stock' | 'out_of_stock'
  locations?: InventoryLocation[]
  unitValueZmw?: number
}

export interface InventoryLocation {
  storeId: string
  storeName: string
  binLocationId: string | null
  binLocationCode: string | null
  quantity: number
}

export interface InventoryHistoryRow {
  id: string
  date: string
  reference: string
  description: string
  quantity: string
  store: string
  actor: string
  status: string
}

export interface InventoryItemHistory {
  movements: InventoryHistoryRow[]
  goodsReceived: InventoryHistoryRow[]
  issuing: InventoryHistoryRow[]
  returnsAndTransfers: InventoryHistoryRow[]
  stocktakes: InventoryHistoryRow[]
}

export const inventoryCategories = categories
export const inventoryStores = stores
export const inventorySuppliers = [
  'Zambezi Outdoor Supplies',
  'Lusaka Motor Spares',
  'MedServe Zambia',
  'Capital Office Products',
  'Kafue Building Supplies',
  'Zambezi Petroleum',
]

const itemMetadata: Record<
  string,
  { binLocation: string; maximumLevel: number; supplier: string }
> = {
  'SAF-0042': { binLocation: 'MS-A-03', maximumLevel: 24, supplier: 'MedServe Zambia' },
  'VHC-0118': { binLocation: 'FW-B-04', maximumLevel: 18, supplier: 'Lusaka Motor Spares' },
  'OFF-0008': { binLocation: 'OS-A-01', maximumLevel: 36, supplier: 'Capital Office Products' },
  'CLZ-FD-001': { binLocation: 'FE-A-02', maximumLevel: 12, supplier: 'Zambezi Outdoor Supplies' },
  'MED-0016': { binLocation: 'MS-A-04', maximumLevel: 32, supplier: 'MedServe Zambia' },
  'CLZ-SP-001': { binLocation: 'FW-B-01', maximumLevel: 16, supplier: 'Lusaka Motor Spares' },
  'CFS-0012': { binLocation: 'CF-C-02', maximumLevel: 36, supplier: 'Zambezi Outdoor Supplies' },
  'FIE-0144': { binLocation: 'FE-A-05', maximumLevel: 24, supplier: 'Zambezi Outdoor Supplies' },
  'OFF-0024': { binLocation: 'OS-A-03', maximumLevel: 60, supplier: 'Capital Office Products' },
  'CLZ-PPE-001': { binLocation: 'MS-B-01', maximumLevel: 30, supplier: 'MedServe Zambia' },
  'CFS-0035': { binLocation: 'CF-C-04', maximumLevel: 48, supplier: 'Zambezi Outdoor Supplies' },
  'CLZ-FU-001': { binLocation: 'FW-C-01', maximumLevel: 30, supplier: 'Zambezi Petroleum' },
  'CLZ-BM-001': { binLocation: 'BM-A-03', maximumLevel: 40, supplier: 'Kafue Building Supplies' },
}

export const initialInventoryItems: InventoryItem[] = dashboardItems.map((item) => {
  const metadata = itemMetadata[item.sku]

  if (!metadata) {
    throw new Error(`Missing inventory demo metadata for ${item.sku}`)
  }

  return {
    id: item.id,
    partNumber: item.sku,
    description: item.name,
    category: item.category,
    currentQuantity: item.onHand,
    unit: item.unit,
    store: item.store,
    binLocation: metadata.binLocation,
    minimumLevel: item.minimum,
    maximumLevel: metadata.maximumLevel,
    expiryDate: item.expiryDate?.slice(0, 10),
    supplier: metadata.supplier,
    unitValueZmw: item.unitValueZmw,
  }
})

function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return date.toISOString()
}

function historyRow(
  id: string,
  days: number,
  reference: string,
  description: string,
  quantity: string,
  store: string,
  actor: string,
  status: string,
): InventoryHistoryRow {
  return {
    id,
    date: daysAgo(days),
    reference,
    description,
    quantity,
    store,
    actor,
    status,
  }
}

export const inventoryHistoryByPartNumber: Record<string, InventoryItemHistory> = {
  'CLZ-FD-001': {
    movements: [
      historyRow('fd-m1', 3, 'GRN-0248', 'Goods received', '+4 units', stores[0], 'M. Phiri', 'Received'),
      historyRow('fd-m2', 17, 'ISS-0108', 'Field team issue', '-2 units', stores[0], 'L. Tembo', 'Issued'),
    ],
    goodsReceived: [
      historyRow('fd-gr1', 3, 'GRN-0248', 'Zambezi Outdoor Supplies', '+4 units', stores[0], 'M. Phiri', 'Received'),
    ],
    issuing: [
      historyRow('fd-is1', 17, 'ISS-0108', 'Field Conservation', '-2 units', stores[0], 'L. Tembo', 'Issued'),
    ],
    returnsAndTransfers: [
      historyRow('fd-rt1', 26, 'TRF-0038', `Transferred from ${stores[1]}`, '2 units', stores[0], 'J. Zulu', 'Completed'),
    ],
    stocktakes: [
      historyRow('fd-st1', 11, 'STK-0064', 'Physical count recorded', '6 units counted', stores[0], 'C. Banda', 'Counted'),
    ],
  },
  'CLZ-SP-001': {
    movements: [
      historyRow('sp-m1', 5, 'GRN-0245', 'Goods received', '+8 units', stores[1], 'C. Banda', 'Received'),
      historyRow('sp-m2', 22, 'ISS-0101', 'Workshop issue', '-3 units', stores[1], 'P. Chola', 'Issued'),
    ],
    goodsReceived: [
      historyRow('sp-gr1', 5, 'GRN-0245', 'Lusaka Motor Spares', '+8 units', stores[1], 'C. Banda', 'Received'),
    ],
    issuing: [
      historyRow('sp-is1', 22, 'ISS-0101', 'Vehicle maintenance', '-3 units', stores[1], 'P. Chola', 'Issued'),
    ],
    returnsAndTransfers: [
      historyRow('sp-rt1', 31, 'RET-0018', 'Unused tyre returned', '1 unit', stores[1], 'M. Phiri', 'Returned'),
    ],
    stocktakes: [
      historyRow('sp-st1', 8, 'STK-0061', 'Physical count recorded', '8 units counted', stores[1], 'L. Tembo', 'Counted'),
    ],
  },
  'CLZ-FU-001': {
    movements: [
      historyRow('fu-m1', 9, 'GRN-0240', 'Goods received', '+10 containers', stores[2], 'M. Phiri', 'Received'),
      historyRow('fu-m2', 20, 'ISS-0103', 'Workshop issue', '-4 containers', stores[2], 'P. Chola', 'Issued'),
    ],
    goodsReceived: [
      historyRow('fu-gr1', 9, 'GRN-0240', 'Zambezi Petroleum', '+10 containers', stores[2], 'M. Phiri', 'Received'),
    ],
    issuing: [
      historyRow('fu-is1', 20, 'ISS-0103', 'Vehicle maintenance', '-4 containers', stores[2], 'P. Chola', 'Issued'),
    ],
    returnsAndTransfers: [
      historyRow('fu-rt1', 29, 'TRF-0034', `Transferred to ${stores[0]}`, '2 containers', stores[2], 'J. Zulu', 'Completed'),
    ],
    stocktakes: [
      historyRow('fu-st1', 14, 'STK-0058', 'Physical count recorded', '11 containers counted', stores[2], 'C. Banda', 'Counted'),
    ],
  },
  'CLZ-BM-001': {
    movements: [
      historyRow('bm-m1', 12, 'GRN-0227', 'Goods received', '+12 bags', stores[1], 'M. Phiri', 'Received'),
      historyRow('bm-m2', 25, 'ISS-0098', 'Facilities issue', '-6 bags', stores[1], 'L. Tembo', 'Issued'),
    ],
    goodsReceived: [
      historyRow('bm-gr1', 12, 'GRN-0227', 'Kafue Building Supplies', '+12 bags', stores[1], 'M. Phiri', 'Received'),
    ],
    issuing: [
      historyRow('bm-is1', 25, 'ISS-0098', 'Facilities maintenance', '-6 bags', stores[1], 'L. Tembo', 'Issued'),
    ],
    returnsAndTransfers: [
      historyRow('bm-rt1', 33, 'TRF-0028', `Transferred from ${stores[2]}`, '4 bags', stores[1], 'J. Zulu', 'Completed'),
    ],
    stocktakes: [
      historyRow('bm-st1', 7, 'STK-0053', 'Physical count recorded', '6 bags counted', stores[1], 'C. Banda', 'Counted'),
    ],
  },
  'CLZ-PPE-001': {
    movements: [
      historyRow('ppe-m1', 1, 'ISS-0121', 'Protective equipment issue', '-2 boxes', stores[0], 'L. Tembo', 'Issued'),
      historyRow('ppe-m2', 15, 'GRN-0221', 'Goods received', '+5 boxes', stores[0], 'M. Phiri', 'Received'),
    ],
    goodsReceived: [
      historyRow('ppe-gr1', 15, 'GRN-0221', 'MedServe Zambia', '+5 boxes', stores[0], 'M. Phiri', 'Received'),
    ],
    issuing: [
      historyRow('ppe-is1', 1, 'ISS-0121', 'Field team issue', '-2 boxes', stores[0], 'L. Tembo', 'Issued'),
    ],
    returnsAndTransfers: [
      historyRow('ppe-rt1', 21, 'RET-0015', 'Unused gloves returned', '1 box', stores[0], 'P. Chola', 'Returned'),
    ],
    stocktakes: [
      historyRow('ppe-st1', 10, 'STK-0060', 'Physical count recorded', '7 boxes counted', stores[0], 'C. Banda', 'Counted'),
    ],
  },
}
