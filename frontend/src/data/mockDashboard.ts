export type DashboardDateRange = '30' | '90' | '180'

export interface DashboardItem {
  id: string
  sku: string
  name: string
  category: string
  store: string
  onHand: number
  minimum: number
  unit: string
  unitValueZmw: number
  expiryDate?: string
}

export interface DashboardTransaction {
  id: string
  date: string
  reference: string
  type: 'Goods received' | 'Stock issued' | 'Transfer'
  item: string
  category: string
  store: string
  quantity: number
  user: string
}

export interface DashboardRequest {
  id: string
  date: string
  reference: string
  department: string
  category: string
  store: string
  requestedBy: string
  items: number
  status: 'Pending' | 'Awaiting review'
}

export interface DashboardReceipt {
  id: string
  date: string
  reference: string
  supplier: string
  category: string
  store: string
  status: string
}

export interface DashboardActivity {
  id: string
  date: string
  activity: string
  actor: string
  module: string
  category: string
  store: string
}

export const dashboardDataSource = 'mock' as const
export const stockValuationEnabled = true
export const dateRanges: { value: DashboardDateRange; label: string }[] = [
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '180', label: 'Last 180 days' },
]

export const stores = [
  'Chiawa Operations Base',
  'Chongwe Field Station',
  'Lusaka Office',
]

export const categories = [
  'Field equipment',
  'Fleet and workshop',
  'Medical and safety',
  'Office and stationery',
  'Camp and field supplies',
  'Building materials',
]

function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return date.toISOString()
}

function daysAhead(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString()
}

export const inventoryItems: DashboardItem[] = [
  {
    id: 'item-1',
    sku: 'SAF-0042',
    name: 'First aid refill kit',
    category: 'Medical and safety',
    store: stores[0],
    onHand: 2,
    minimum: 10,
    unit: 'kits',
    unitValueZmw: 485,
    expiryDate: daysAhead(24),
  },
  {
    id: 'item-2',
    sku: 'VHC-0118',
    name: 'Vehicle air filter',
    category: 'Fleet and workshop',
    store: stores[1],
    onHand: 3,
    minimum: 5,
    unit: 'units',
    unitValueZmw: 320,
  },
  {
    id: 'item-3',
    sku: 'OFF-0008',
    name: 'A4 paper ream',
    category: 'Office and stationery',
    store: stores[2],
    onHand: 4,
    minimum: 8,
    unit: 'reams',
    unitValueZmw: 95,
  },
  {
    id: 'item-4',
    sku: 'CLZ-FD-001',
    name: 'Handheld GPS unit',
    category: 'Field equipment',
    store: stores[0],
    onHand: 6,
    minimum: 4,
    unit: 'units',
    unitValueZmw: 6_800,
  },
  {
    id: 'item-5',
    sku: 'MED-0016',
    name: 'Antiseptic solution 500ml',
    category: 'Medical and safety',
    store: stores[1],
    onHand: 18,
    minimum: 8,
    unit: 'bottles',
    unitValueZmw: 68,
    expiryDate: daysAhead(52),
  },
  {
    id: 'item-6',
    sku: 'CLZ-SP-001',
    name: 'Heavy-duty tyre 4x4',
    category: 'Fleet and workshop',
    store: stores[0],
    onHand: 8,
    minimum: 4,
    unit: 'units',
    unitValueZmw: 3_250,
  },
  {
    id: 'item-7',
    sku: 'CFS-0012',
    name: 'Water purification tablets',
    category: 'Camp and field supplies',
    store: stores[1],
    onHand: 5,
    minimum: 12,
    unit: 'packs',
    unitValueZmw: 175,
    expiryDate: daysAhead(18),
  },
  {
    id: 'item-8',
    sku: 'FIE-0144',
    name: 'Two-way radio battery',
    category: 'Field equipment',
    store: stores[0],
    onHand: 14,
    minimum: 6,
    unit: 'units',
    unitValueZmw: 890,
  },
  {
    id: 'item-9',
    sku: 'OFF-0024',
    name: 'Thermal receipt roll',
    category: 'Office and stationery',
    store: stores[2],
    onHand: 24,
    minimum: 10,
    unit: 'rolls',
    unitValueZmw: 22,
  },
  {
    id: 'item-10',
    sku: 'CLZ-PPE-001',
    name: 'Nitrile gloves, box of 100',
    category: 'Medical and safety',
    store: stores[0],
    onHand: 7,
    minimum: 8,
    unit: 'boxes',
    unitValueZmw: 145,
    expiryDate: daysAhead(76),
  },
  {
    id: 'item-11',
    sku: 'CFS-0035',
    name: 'Long-life UHT milk 1L',
    category: 'Camp and field supplies',
    store: stores[1],
    onHand: 20,
    minimum: 12,
    unit: 'cartons',
    unitValueZmw: 32,
    expiryDate: daysAhead(35),
  },
  {
    id: 'item-12',
    sku: 'CLZ-FU-001',
    name: 'Engine oil 5L',
    category: 'Fleet and workshop',
    store: stores[2],
    onHand: 11,
    minimum: 6,
    unit: 'containers',
    unitValueZmw: 540,
  },
  {
    id: 'item-13',
    sku: 'CLZ-BM-001',
    name: 'Cement, 50kg bag',
    category: 'Building materials',
    store: stores[1],
    onHand: 6,
    minimum: 4,
    unit: 'bags',
    unitValueZmw: 230,
  },
]

export const stockMovements: DashboardTransaction[] = [
  {
    id: 'movement-1',
    date: daysAgo(0),
    reference: 'GRN-0248',
    type: 'Goods received',
    item: 'Handheld GPS unit',
    category: 'Field equipment',
    store: stores[0],
    quantity: 4,
    user: 'M. Phiri',
  },
  {
    id: 'movement-2',
    date: daysAgo(1),
    reference: 'ISS-0121',
    type: 'Stock issued',
    item: 'Nitrile gloves, box of 100',
    category: 'Medical and safety',
    store: stores[0],
    quantity: 2,
    user: 'L. Tembo',
  },
  {
    id: 'movement-3',
    date: daysAgo(2),
    reference: 'TRF-0042',
    type: 'Transfer',
    item: 'A4 paper ream',
    category: 'Office and stationery',
    store: stores[2],
    quantity: 6,
    user: 'J. Zulu',
  },
  {
    id: 'movement-4',
    date: daysAgo(4),
    reference: 'GRN-0245',
    type: 'Goods received',
    item: 'Vehicle air filter',
    category: 'Fleet and workshop',
    store: stores[1],
    quantity: 8,
    user: 'C. Banda',
  },
  {
    id: 'movement-5',
    date: daysAgo(6),
    reference: 'ISS-0118',
    type: 'Stock issued',
    item: 'Water purification tablets',
    category: 'Camp and field supplies',
    store: stores[1],
    quantity: 3,
    user: 'P. Chola',
  },
  {
    id: 'movement-6',
    date: daysAgo(9),
    reference: 'GRN-0240',
    type: 'Goods received',
    item: 'Engine oil 5L',
    category: 'Fleet and workshop',
    store: stores[2],
    quantity: 10,
    user: 'M. Phiri',
  },
  {
    id: 'movement-7',
    date: daysAgo(13),
    reference: 'ISS-0111',
    type: 'Stock issued',
    item: 'First aid refill kit',
    category: 'Medical and safety',
    store: stores[0],
    quantity: 2,
    user: 'L. Tembo',
  },
  {
    id: 'movement-8',
    date: daysAgo(18),
    reference: 'TRF-0038',
    type: 'Transfer',
    item: 'Two-way radio battery',
    category: 'Field equipment',
    store: stores[0],
    quantity: 3,
    user: 'J. Zulu',
  },
  {
    id: 'movement-9',
    date: daysAgo(26),
    reference: 'GRN-0231',
    type: 'Goods received',
    item: 'Long-life UHT milk 1L',
    category: 'Camp and field supplies',
    store: stores[1],
    quantity: 24,
    user: 'C. Banda',
  },
  {
    id: 'movement-10',
    date: daysAgo(38),
    reference: 'ISS-0102',
    type: 'Stock issued',
    item: 'Thermal receipt roll',
    category: 'Office and stationery',
    store: stores[2],
    quantity: 8,
    user: 'P. Chola',
  },
  {
    id: 'movement-11',
    date: daysAgo(49),
    reference: 'GRN-0216',
    type: 'Goods received',
    item: 'Heavy-duty tyre 4x4',
    category: 'Fleet and workshop',
    store: stores[0],
    quantity: 4,
    user: 'M. Phiri',
  },
  {
    id: 'movement-12',
    date: daysAgo(66),
    reference: 'ISS-0094',
    type: 'Stock issued',
    item: 'Antiseptic solution 500ml',
    category: 'Medical and safety',
    store: stores[1],
    quantity: 5,
    user: 'L. Tembo',
  },
  {
    id: 'movement-13',
    date: daysAgo(91),
    reference: 'GRN-0192',
    type: 'Goods received',
    item: 'A4 paper ream',
    category: 'Office and stationery',
    store: stores[2],
    quantity: 20,
    user: 'C. Banda',
  },
  {
    id: 'movement-14',
    date: daysAgo(112),
    reference: 'ISS-0081',
    type: 'Stock issued',
    item: 'Two-way radio battery',
    category: 'Field equipment',
    store: stores[0],
    quantity: 2,
    user: 'J. Zulu',
  },
  {
    id: 'movement-15',
    date: daysAgo(137),
    reference: 'GRN-0178',
    type: 'Goods received',
    item: 'First aid refill kit',
    category: 'Medical and safety',
    store: stores[0],
    quantity: 12,
    user: 'M. Phiri',
  },
  {
    id: 'movement-16',
    date: daysAgo(151),
    reference: 'ISS-0074',
    type: 'Stock issued',
    item: 'Heavy-duty tyre 4x4',
    category: 'Fleet and workshop',
    store: stores[1],
    quantity: 2,
    user: 'L. Tembo',
  },
  {
    id: 'movement-17',
    date: daysAgo(164),
    reference: 'GRN-0162',
    type: 'Goods received',
    item: 'A4 paper ream',
    category: 'Office and stationery',
    store: stores[2],
    quantity: 16,
    user: 'C. Banda',
  },
  {
    id: 'movement-18',
    date: daysAgo(177),
    reference: 'ISS-0068',
    type: 'Stock issued',
    item: 'Water purification tablets',
    category: 'Camp and field supplies',
    store: stores[1],
    quantity: 4,
    user: 'P. Chola',
  },
]

export const pendingRequisitions: DashboardRequest[] = [
  {
    id: 'req-186',
    date: daysAgo(0),
    reference: 'REQ-0186',
    department: 'Operations',
    category: 'Fleet and workshop',
    store: stores[1],
    requestedBy: 'C. Banda',
    items: 3,
    status: 'Pending',
  },
  {
    id: 'req-184',
    date: daysAgo(2),
    reference: 'REQ-0184',
    department: 'Field Conservation',
    category: 'Field equipment',
    store: stores[0],
    requestedBy: 'P. Chola',
    items: 2,
    status: 'Awaiting review',
  },
  {
    id: 'req-181',
    date: daysAgo(5),
    reference: 'REQ-0181',
    department: 'Community Outreach',
    category: 'Office and stationery',
    store: stores[2],
    requestedBy: 'J. Zulu',
    items: 4,
    status: 'Pending',
  },
  {
    id: 'req-177',
    date: daysAgo(17),
    reference: 'REQ-0177',
    department: 'Field Conservation',
    category: 'Medical and safety',
    store: stores[0],
    requestedBy: 'L. Tembo',
    items: 2,
    status: 'Awaiting review',
  },
  {
    id: 'req-172',
    date: daysAgo(42),
    reference: 'REQ-0172',
    department: 'Operations',
    category: 'Camp and field supplies',
    store: stores[1],
    requestedBy: 'M. Phiri',
    items: 5,
    status: 'Pending',
  },
]

export const pendingApprovals: DashboardRequest[] = [
  {
    id: 'approval-42',
    date: daysAgo(1),
    reference: 'PRA-0042',
    department: 'Operations',
    category: 'Fleet and workshop',
    store: stores[1],
    requestedBy: 'C. Banda',
    items: 3,
    status: 'Pending',
  },
  {
    id: 'approval-39',
    date: daysAgo(8),
    reference: 'PRA-0039',
    department: 'Field Conservation',
    category: 'Field equipment',
    store: stores[0],
    requestedBy: 'P. Chola',
    items: 2,
    status: 'Awaiting review',
  },
  {
    id: 'approval-35',
    date: daysAgo(31),
    reference: 'PRA-0035',
    department: 'Community Outreach',
    category: 'Office and stationery',
    store: stores[2],
    requestedBy: 'J. Zulu',
    items: 4,
    status: 'Pending',
  },
]

export const pendingGoodsReceipts = [
  {
    id: 'receipt-52',
    date: daysAgo(0),
    reference: 'PO-0052',
    supplier: 'Zambezi Outdoor Supplies',
    category: 'Field equipment',
    store: stores[0],
    status: 'Expected today',
  },
  {
    id: 'receipt-49',
    date: daysAgo(3),
    reference: 'PO-0049',
    supplier: 'Lusaka Motor Spares',
    category: 'Fleet and workshop',
    store: stores[1],
    status: 'Awaiting receipt',
  },
  {
    id: 'receipt-47',
    date: daysAgo(12),
    reference: 'PO-0047',
    supplier: 'MedServe Zambia',
    category: 'Medical and safety',
    store: stores[0],
    status: 'Partially received',
  },
  {
    id: 'receipt-45',
    date: daysAgo(36),
    reference: 'PO-0045',
    supplier: 'Capital Office Products',
    category: 'Office and stationery',
    store: stores[2],
    status: 'Awaiting receipt',
  },
]

export const recentSystemActivities: DashboardActivity[] = [
  {
    id: 'activity-1',
    date: daysAgo(0),
    activity: 'Goods receipt recorded',
    actor: 'M. Phiri',
    module: 'Goods Receiving',
    category: 'Field equipment',
    store: stores[0],
  },
  {
    id: 'activity-2',
    date: daysAgo(1),
    activity: 'Requisition submitted',
    actor: 'C. Banda',
    module: 'Requisitions',
    category: 'Fleet and workshop',
    store: stores[1],
  },
  {
    id: 'activity-3',
    date: daysAgo(2),
    activity: 'Stock transfer initiated',
    actor: 'J. Zulu',
    module: 'Stock Transfers',
    category: 'Office and stationery',
    store: stores[2],
  },
  {
    id: 'activity-4',
    date: daysAgo(4),
    activity: 'Stocktake completed',
    actor: 'L. Tembo',
    module: 'Stocktakes',
    category: 'Medical and safety',
    store: stores[0],
  },
  {
    id: 'activity-5',
    date: daysAgo(11),
    activity: 'Purchase approval requested',
    actor: 'P. Chola',
    module: 'Procurement Approvals',
    category: 'Field equipment',
    store: stores[0],
  },
  {
    id: 'activity-6',
    date: daysAgo(28),
    activity: 'Stock adjustment recorded',
    actor: 'M. Phiri',
    module: 'Stock Adjustments',
    category: 'Camp and field supplies',
    store: stores[1],
  },
]

export function formatDashboardDate(date: string): string {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
  }).format(new Date(date))
}

export function daysUntil(date: string): number {
  const target = new Date(date)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  target.setHours(0, 0, 0, 0)
  return Math.ceil((target.getTime() - today.getTime()) / 86_400_000)
}
