export type PurchaseRequestStatus =
  | 'Draft'
  | 'Pending Finance Review'
  | 'Pending Procurement Approval'
  | 'Approved'
  | 'Rejected'

export interface PurchaseRequestLine {
  id: string
  itemId: string
  quantity: number
  estimatedUnitCostZmw: number
}

export interface PurchaseRequestEvent {
  id: string
  date: string
  status: PurchaseRequestStatus | 'Finance Reviewed'
  description: string
  actor: string
}

export interface PurchaseRequest {
  id: string
  reference: string
  department: string
  requestedBy: string
  businessNeed: string
  createdAt: string
  status: PurchaseRequestStatus
  lines: PurchaseRequestLine[]
  timeline: PurchaseRequestEvent[]
  financeReviewer?: string
  financeReviewedAt?: string
  financeReviewNotes?: string
  procurementDecisionBy?: string
  procurementDecisionAt?: string
  decisionReason?: string
}

export type PurchaseOrderStatus =
  | 'Issued'
  | 'Acknowledged'
  | 'In Transit'
  | 'Delayed'
  | 'Partially Received'
  | 'Received'

export interface SupplierQuotation {
  id: string
  supplier: string
  reference: string
  quotedAt: string
  totalZmw: number
  validityDays: number
  leadTimeDays: number
  selected: boolean
}

export interface PurchaseOrderTrackingEvent {
  id: string
  date: string
  status: PurchaseOrderStatus
  note: string
  actor: string
}

export interface PurchaseOrderLine {
  itemId: string
  quantity: number
  unitPriceZmw: number
}

export interface PurchaseOrder {
  id: string
  reference: string
  purchaseRequestReference: string
  supplier: string
  supplierReference: string
  store: string
  issuedAt: string
  expectedDeliveryDate: string
  status: PurchaseOrderStatus
  lines: PurchaseOrderLine[]
  quotations: SupplierQuotation[]
  tracking: PurchaseOrderTrackingEvent[]
}

export const initialPurchaseRequests: PurchaseRequest[] = [
  {
    id: 'purchase-request-041',
    reference: 'PR-2026-041',
    department: 'Fleet and Workshop',
    requestedBy: 'P. Chola',
    businessNeed: 'Routine vehicle maintenance items required for the next field rotation.',
    createdAt: '2026-12-08T08:30:00.000Z',
    status: 'Pending Finance Review',
    lines: [
      { id: 'pr-041-line-1', itemId: 'item-6', quantity: 2, estimatedUnitCostZmw: 3250 },
      { id: 'pr-041-line-2', itemId: 'item-12', quantity: 4, estimatedUnitCostZmw: 280 },
    ],
    timeline: [
      {
        id: 'pr-041-event-1',
        date: '2026-12-08T08:30:00.000Z',
        status: 'Pending Finance Review',
        description: 'Submitted to Finance for review.',
        actor: 'P. Chola',
      },
    ],
  },
  {
    id: 'purchase-request-040',
    reference: 'PR-2026-040',
    department: 'Field Conservation',
    requestedBy: 'A. Mwansa',
    businessNeed: 'Replace field communications batteries for the upcoming patrol schedule.',
    createdAt: '2026-12-06T09:10:00.000Z',
    status: 'Pending Procurement Approval',
    financeReviewer: 'M. Phiri',
    financeReviewedAt: '2026-12-07T10:20:00.000Z',
    financeReviewNotes: 'Cost centre checked against the submitted estimate.',
    lines: [
      { id: 'pr-040-line-1', itemId: 'item-8', quantity: 8, estimatedUnitCostZmw: 410 },
    ],
    timeline: [
      {
        id: 'pr-040-event-1',
        date: '2026-12-06T09:10:00.000Z',
        status: 'Pending Finance Review',
        description: 'Submitted to Finance for review.',
        actor: 'A. Mwansa',
      },
      {
        id: 'pr-040-event-2',
        date: '2026-12-07T10:20:00.000Z',
        status: 'Finance Reviewed',
        description: 'Finance review recorded; returned to Procurement for decision.',
        actor: 'M. Phiri',
      },
    ],
  },
  {
    id: 'purchase-request-039',
    reference: 'PR-2026-039',
    department: 'Camp Operations',
    requestedBy: 'L. Tembo',
    businessNeed: 'Maintain the planned water treatment supply for field teams.',
    createdAt: '2026-12-02T07:45:00.000Z',
    status: 'Approved',
    financeReviewer: 'M. Phiri',
    financeReviewedAt: '2026-12-03T08:00:00.000Z',
    financeReviewNotes: 'Sample finance review recorded.',
    procurementDecisionBy: 'J. Phiri',
    procurementDecisionAt: '2026-12-03T10:15:00.000Z',
    decisionReason: 'Sample approved request.',
    lines: [
      { id: 'pr-039-line-1', itemId: 'item-7', quantity: 20, estimatedUnitCostZmw: 175 },
    ],
    timeline: [
      {
        id: 'pr-039-event-1',
        date: '2026-12-02T07:45:00.000Z',
        status: 'Pending Finance Review',
        description: 'Submitted to Finance for review.',
        actor: 'L. Tembo',
      },
      {
        id: 'pr-039-event-2',
        date: '2026-12-03T08:00:00.000Z',
        status: 'Finance Reviewed',
        description: 'Finance review recorded.',
        actor: 'M. Phiri',
      },
      {
        id: 'pr-039-event-3',
        date: '2026-12-03T10:15:00.000Z',
        status: 'Approved',
        description: 'Approved by Procurement.',
        actor: 'J. Phiri',
      },
    ],
  },
]

export const initialPurchaseOrders: PurchaseOrder[] = [
  {
    id: 'purchase-order-019',
    reference: 'PO-2026-019',
    purchaseRequestReference: 'PR-2026-039',
    supplier: 'Zambezi Outdoor Supplies',
    supplierReference: 'ZOS-8841',
    store: 'Chiawa Operations Base',
    issuedAt: '2026-12-04T09:00:00.000Z',
    expectedDeliveryDate: '2026-12-14',
    status: 'In Transit',
    lines: [
      { itemId: 'item-7', quantity: 20, unitPriceZmw: 168 },
      { itemId: 'item-4', quantity: 2, unitPriceZmw: 6750 },
    ],
    quotations: [
      {
        id: 'po-019-quote-1',
        supplier: 'Zambezi Outdoor Supplies',
        reference: 'ZOS-Q-2411',
        quotedAt: '2026-12-02',
        totalZmw: 16860,
        validityDays: 30,
        leadTimeDays: 8,
        selected: true,
      },
      {
        id: 'po-019-quote-2',
        supplier: 'Kafue Field Logistics',
        reference: 'KFL-Q-0882',
        quotedAt: '2026-12-02',
        totalZmw: 17500,
        validityDays: 21,
        leadTimeDays: 11,
        selected: false,
      },
    ],
    tracking: [
      {
        id: 'po-019-track-1',
        date: '2026-12-04T09:00:00.000Z',
        status: 'Issued',
        note: 'Purchase order issued to supplier.',
        actor: 'J. Phiri',
      },
      {
        id: 'po-019-track-2',
        date: '2026-12-06T13:15:00.000Z',
        status: 'In Transit',
        note: 'Supplier dispatch reference recorded.',
        actor: 'A. Mwansa',
      },
    ],
  },
  {
    id: 'purchase-order-018',
    reference: 'PO-2026-018',
    purchaseRequestReference: 'PR-2026-037',
    supplier: 'Lusaka Motor Spares',
    supplierReference: 'LMS-5510',
    store: 'Chongwe Field Station',
    issuedAt: '2026-12-01T10:30:00.000Z',
    expectedDeliveryDate: '2026-12-12',
    status: 'Acknowledged',
    lines: [
      { itemId: 'item-2', quantity: 6, unitPriceZmw: 305 },
      { itemId: 'item-6', quantity: 2, unitPriceZmw: 3180 },
    ],
    quotations: [
      {
        id: 'po-018-quote-1',
        supplier: 'Lusaka Motor Spares',
        reference: 'LMS-Q-1049',
        quotedAt: '2026-11-29',
        totalZmw: 8190,
        validityDays: 14,
        leadTimeDays: 6,
        selected: true,
      },
      {
        id: 'po-018-quote-2',
        supplier: 'Central Auto Parts',
        reference: 'CAP-Q-6201',
        quotedAt: '2026-11-29',
        totalZmw: 8660,
        validityDays: 14,
        leadTimeDays: 9,
        selected: false,
      },
    ],
    tracking: [
      {
        id: 'po-018-track-1',
        date: '2026-12-01T10:30:00.000Z',
        status: 'Issued',
        note: 'Purchase order issued to supplier.',
        actor: 'J. Phiri',
      },
      {
        id: 'po-018-track-2',
        date: '2026-12-02T14:00:00.000Z',
        status: 'Acknowledged',
        note: 'Supplier confirmed order receipt.',
        actor: 'J. Phiri',
      },
    ],
  },
  {
    id: 'purchase-order-017',
    reference: 'PO-2026-017',
    purchaseRequestReference: 'PR-2026-035',
    supplier: 'MedServe Zambia',
    supplierReference: 'MSZ-3104',
    store: 'Lusaka Office',
    issuedAt: '2026-11-18T08:15:00.000Z',
    expectedDeliveryDate: '2026-11-28',
    status: 'Partially Received',
    lines: [
      { itemId: 'item-1', quantity: 18, unitPriceZmw: 470 },
      { itemId: 'item-10', quantity: 12, unitPriceZmw: 46 },
    ],
    quotations: [
      {
        id: 'po-017-quote-1',
        supplier: 'MedServe Zambia',
        reference: 'MSZ-Q-3128',
        quotedAt: '2026-11-15',
        totalZmw: 9012,
        validityDays: 30,
        leadTimeDays: 5,
        selected: true,
      },
    ],
    tracking: [
      {
        id: 'po-017-track-1',
        date: '2026-11-18T08:15:00.000Z',
        status: 'Issued',
        note: 'Purchase order issued to supplier.',
        actor: 'J. Phiri',
      },
      {
        id: 'po-017-track-2',
        date: '2026-11-26T12:15:00.000Z',
        status: 'Partially Received',
        note: 'Partial receipt recorded; follow up on remaining quantities.',
        actor: 'M. Phiri',
      },
    ],
  },
  {
    id: 'purchase-order-016',
    reference: 'PO-2026-016',
    purchaseRequestReference: 'PR-2026-032',
    supplier: 'Capital Office Products',
    supplierReference: 'COP-1720',
    store: 'Lusaka Office',
    issuedAt: '2026-11-10T09:00:00.000Z',
    expectedDeliveryDate: '2026-11-19',
    status: 'Received',
    lines: [
      { itemId: 'item-3', quantity: 24, unitPriceZmw: 92 },
    ],
    quotations: [
      {
        id: 'po-016-quote-1',
        supplier: 'Capital Office Products',
        reference: 'COP-Q-9012',
        quotedAt: '2026-11-08',
        totalZmw: 2208,
        validityDays: 30,
        leadTimeDays: 4,
        selected: true,
      },
      {
        id: 'po-016-quote-2',
        supplier: 'Office World Lusaka',
        reference: 'OWL-Q-4208',
        quotedAt: '2026-11-08',
        totalZmw: 2352,
        validityDays: 21,
        leadTimeDays: 7,
        selected: false,
      },
    ],
    tracking: [
      {
        id: 'po-016-track-1',
        date: '2026-11-10T09:00:00.000Z',
        status: 'Issued',
        note: 'Purchase order issued to supplier.',
        actor: 'J. Phiri',
      },
      {
        id: 'po-016-track-2',
        date: '2026-11-18T14:10:00.000Z',
        status: 'Received',
        note: 'Sample goods receipt completed against the order.',
        actor: 'M. Phiri',
      },
    ],
  },
]
