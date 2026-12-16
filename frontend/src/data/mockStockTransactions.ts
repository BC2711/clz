export type StockTransactionStatus =
  | 'Draft'
  | 'Pending confirmation'
  | 'Confirmed'

export type StockTransactionSource = 'sample' | 'demo' | 'api'

export interface GoodsReceiptLine {
  id: string
  itemId: string
  partNumber: string
  description: string
  unit: string
  quantityOrdered: number
  quantityReceived: number
  damagedQuantity: number
  missingQuantity: number
}

export interface GoodsReceipt {
  id: string
  reference: string
  supplier: string
  purchaseOrderNumber: string
  deliveryReference: string
  dateReceived: string
  receivingOfficer: string
  remarks: string
  status: StockTransactionStatus
  source: StockTransactionSource
  lines: GoodsReceiptLine[]
}

export interface StockReturn {
  id: string
  reference: string
  department: string
  itemId: string
  partNumber: string
  description: string
  unit: string
  quantity: number
  condition: string
  responsiblePerson: string
  returnDate: string
  remarks: string
  status: StockTransactionStatus
  source: StockTransactionSource
}

export interface StockTransfer {
  id: string
  reference: string
  sourceLocation: string
  destinationLocation: string
  itemId: string
  partNumber: string
  description: string
  unit: string
  quantity: number
  responsiblePerson: string
  transferDate: string
  remarks: string
  status: StockTransactionStatus
  source: StockTransactionSource
}

export const initialGoodsReceipts: GoodsReceipt[] = [
  {
    id: 'grn-sample-248',
    reference: 'GRN-0248',
    supplier: 'Zambezi Outdoor Supplies',
    purchaseOrderNumber: 'PO-2026-0147',
    deliveryReference: 'ZOS-DEL-7862',
    dateReceived: '2026-12-06',
    receivingOfficer: 'M. Phiri',
    remarks: 'Sample historical receipt; already reflected in demo balances.',
    status: 'Confirmed',
    source: 'sample',
    lines: [
      {
        id: 'grn-sample-248-line-1',
        itemId: 'item-4',
        partNumber: 'CLZ-FD-001',
        description: 'Handheld GPS unit',
        unit: 'units',
        quantityOrdered: 4,
        quantityReceived: 4,
        damagedQuantity: 0,
        missingQuantity: 0,
      },
    ],
  },
  {
    id: 'grn-sample-249',
    reference: 'GRN-0249',
    supplier: 'MedServe Zambia',
    purchaseOrderNumber: 'PO-2026-0151',
    deliveryReference: 'MSZ-DEL-1084',
    dateReceived: '2026-12-08',
    receivingOfficer: 'C. Banda',
    remarks: 'Illustrative receipt awaiting backend confirmation.',
    status: 'Pending confirmation',
    source: 'sample',
    lines: [
      {
        id: 'grn-sample-249-line-1',
        itemId: 'item-10',
        partNumber: 'CLZ-PPE-001',
        description: 'Nitrile gloves, box of 100',
        unit: 'boxes',
        quantityOrdered: 12,
        quantityReceived: 12,
        damagedQuantity: 1,
        missingQuantity: 0,
      },
    ],
  },
]

export const initialStockReturns: StockReturn[] = [
  {
    id: 'return-sample-018',
    reference: 'RET-0018',
    department: 'Fleet and Workshop',
    itemId: 'item-6',
    partNumber: 'CLZ-SP-001',
    description: 'Heavy-duty tyre 4x4',
    unit: 'units',
    quantity: 1,
    condition: 'Unused, good condition',
    responsiblePerson: 'M. Phiri',
    returnDate: '2026-12-07',
    remarks: 'Sample historical return; not applied to demo balances.',
    status: 'Confirmed',
    source: 'sample',
  },
  {
    id: 'return-sample-019',
    reference: 'RET-0019',
    department: 'Field Conservation',
    itemId: 'item-10',
    partNumber: 'CLZ-PPE-001',
    description: 'Nitrile gloves, box of 100',
    unit: 'boxes',
    quantity: 1,
    condition: 'Requires inspection',
    responsiblePerson: 'L. Tembo',
    returnDate: '2026-12-08',
    remarks: 'Illustrative return awaiting confirmation.',
    status: 'Pending confirmation',
    source: 'sample',
  },
]

export const initialStockTransfers: StockTransfer[] = [
  {
    id: 'transfer-sample-038',
    reference: 'TRF-0038',
    sourceLocation: 'Lusaka Office / FE-A-02',
    destinationLocation: 'Chiawa Operations Base / FE-A-02',
    itemId: 'item-4',
    partNumber: 'CLZ-FD-001',
    description: 'Handheld GPS unit',
    unit: 'units',
    quantity: 2,
    responsiblePerson: 'J. Zulu',
    transferDate: '2026-12-05',
    remarks: 'Sample historical transfer; not applied to demo balances.',
    status: 'Confirmed',
    source: 'sample',
  },
  {
    id: 'transfer-sample-039',
    reference: 'TRF-0039',
    sourceLocation: 'Chiawa Operations Base / FE-A-05',
    destinationLocation: 'Chongwe Field Station / FE-A-05',
    itemId: 'item-8',
    partNumber: 'FIE-0144',
    description: 'Two-way radio battery',
    unit: 'units',
    quantity: 2,
    responsiblePerson: 'P. Chola',
    transferDate: '2026-12-08',
    remarks: 'Illustrative transfer awaiting confirmation.',
    status: 'Pending confirmation',
    source: 'sample',
  },
]
