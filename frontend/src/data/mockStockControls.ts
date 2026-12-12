export type StocktakeStatus = 'Counting' | 'Verification' | 'Completed'

export interface StocktakeLine {
  id: string
  itemId: string
  physicalCount: number | null
  counterName: string
  countedAt: string
  remarks: string
  systemQuantityAtVerification: number | null
  verificationCount: number | null
  verificationCounterName: string
  verifiedAt: string
  verificationRemarks: string
}

export interface StocktakeSession {
  id: string
  reference: string
  store: string
  categories: string[]
  counters: string[]
  createdBy: string
  createdAt: string
  status: StocktakeStatus
  lines: StocktakeLine[]
  completedAt?: string
}

export type AdjustmentStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'Rejected'
  | 'Posted'

export interface StockAdjustment {
  id: string
  reference: string
  itemId: string
  previousBalance: number
  proposedBalance: number
  reason: string
  supportingRemarks: string
  supportingDocuments: string[]
  preparedBy: string
  authorisedApprover: string
  preparedAt: string
  status: AdjustmentStatus
  approvedBy?: string
  approvedAt?: string
  postedAt?: string
}

export const initialStocktakes: StocktakeSession[] = [
  {
    id: 'stocktake-sample-014',
    reference: 'STK-2026-014',
    store: 'Chiawa Operations Base',
    categories: ['Field equipment'],
    counters: ['A. Mwansa', 'L. Tembo'],
    createdBy: 'J. Phiri',
    createdAt: '2026-12-08T06:00:00.000Z',
    status: 'Counting',
    lines: [
      {
        id: 'stocktake-014-line-1',
        itemId: 'item-4',
        physicalCount: null,
        counterName: 'A. Mwansa',
        countedAt: '2026-12-08',
        remarks: '',
        systemQuantityAtVerification: null,
        verificationCount: null,
        verificationCounterName: 'L. Tembo',
        verifiedAt: '2026-12-08',
        verificationRemarks: '',
      },
      {
        id: 'stocktake-014-line-2',
        itemId: 'item-8',
        physicalCount: null,
        counterName: 'L. Tembo',
        countedAt: '2026-12-08',
        remarks: '',
        systemQuantityAtVerification: null,
        verificationCount: null,
        verificationCounterName: 'A. Mwansa',
        verifiedAt: '2026-12-08',
        verificationRemarks: '',
      },
    ],
  },
  {
    id: 'stocktake-sample-013',
    reference: 'STK-2026-013',
    store: 'Chiawa Operations Base',
    categories: ['Fleet and workshop'],
    counters: ['P. Chola'],
    createdBy: 'J. Phiri',
    createdAt: '2026-12-06T06:00:00.000Z',
    status: 'Verification',
    lines: [
      {
        id: 'stocktake-013-line-1',
        itemId: 'item-6',
        physicalCount: 7,
        counterName: 'P. Chola',
        countedAt: '2026-12-06',
        remarks: 'Count recorded; awaiting independent verification.',
        systemQuantityAtVerification: null,
        verificationCount: null,
        verificationCounterName: 'P. Chola',
        verifiedAt: '2026-12-06',
        verificationRemarks: '',
      },
    ],
  },
  {
    id: 'stocktake-sample-012',
    reference: 'STK-2026-012',
    store: 'Chiawa Operations Base',
    categories: ['Medical and safety'],
    counters: ['M. Phiri'],
    createdBy: 'J. Phiri',
    createdAt: '2026-12-04T06:00:00.000Z',
    status: 'Completed',
    completedAt: '2026-12-04T14:00:00.000Z',
    lines: [
      {
        id: 'stocktake-012-line-1',
        itemId: 'item-10',
        physicalCount: 6,
        counterName: 'M. Phiri',
        countedAt: '2026-12-04',
        remarks: 'Sample completed count; stock was not adjusted.',
        systemQuantityAtVerification: 7,
        verificationCount: 6,
        verificationCounterName: 'M. Phiri',
        verifiedAt: '2026-12-04',
        verificationRemarks: 'Sample second count; no balance adjustment was made.',
      },
    ],
  },
]

export const initialStockAdjustments: StockAdjustment[] = [
  {
    id: 'adjustment-sample-026',
    reference: 'ADJ-2026-026',
    itemId: 'item-4',
    previousBalance: 6,
    proposedBalance: 5,
    reason: 'Record a verified field equipment write-off.',
    supportingRemarks: 'Supporting review is pending.',
    supportingDocuments: [],
    preparedBy: 'A. Mwansa',
    authorisedApprover: 'J. Phiri',
    preparedAt: '2026-12-08T10:15',
    status: 'Pending Approval',
  },
  {
    id: 'adjustment-sample-025',
    reference: 'ADJ-2026-025',
    itemId: 'item-10',
    previousBalance: 7,
    proposedBalance: 6,
    reason: 'Sample historical balance correction.',
    supportingRemarks: 'Illustrative posted sample; not applied to demo balances.',
    supportingDocuments: [],
    preparedBy: 'C. Banda',
    authorisedApprover: 'J. Phiri',
    preparedAt: '2026-12-03T08:30',
    status: 'Posted',
    approvedBy: 'J. Phiri',
    approvedAt: '2026-12-03T10:00',
    postedAt: '2026-12-03T10:05',
  },
]
