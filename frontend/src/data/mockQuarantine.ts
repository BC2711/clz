export type QuarantineCondition = 'Expired' | 'Damaged' | 'Obsolete' | 'Unwanted'

export type QuarantineStatus =
  | 'Identified'
  | 'Quarantined'
  | 'Pending Disposal Approval'
  | 'Approved for Disposal'
  | 'Disposed'

export interface QuarantineEvent {
  id: string
  date: string
  status: QuarantineStatus
  note: string
  actor: string
}

export interface QuarantineRecord {
  id: string
  reference: string
  itemId: string
  quantity: number
  condition: QuarantineCondition
  reason: string
  identifiedBy: string
  identifiedAt: string
  sourceStore: string
  sourceBin: string
  quarantineLocation: string
  status: QuarantineStatus
  transferAt?: string
  inspectionOfficer?: string
  inspectionFindings: string
  recommendation: string
  submittedAt?: string
  authorizedApprover?: string
  approvedAt?: string
  disposalDate?: string
  responsibleOfficer?: string
  finalStockRecordUpdatedAt?: string
  timeline: QuarantineEvent[]
}

export const quarantineLocations = [
  'Quarantine / Disposal Holding',
]

export const initialQuarantineRecords: QuarantineRecord[] = [
  {
    id: 'quarantine-sample-002',
    reference: 'QTN-2026-002',
    itemId: 'item-5',
    quantity: 1,
    condition: 'Expired',
    reason: 'Historical illustrative record; no starting balance was changed.',
    identifiedBy: 'M. Phiri',
    identifiedAt: '2026-12-01T08:00:00.000Z',
    sourceStore: 'Lusaka Office',
    sourceBin: 'MS-A-04',
    quarantineLocation: quarantineLocations[0],
    status: 'Disposed',
    transferAt: '2026-12-01T09:00:00.000Z',
    inspectionOfficer: 'C. Banda',
    inspectionFindings: 'Expiry date passed; contents inspected.',
    recommendation: 'Dispose using approved handling procedure.',
    submittedAt: '2026-12-02T09:00:00.000Z',
    authorizedApprover: 'J. Phiri',
    approvedAt: '2026-12-03T10:00:00.000Z',
    disposalDate: '2026-12-04',
    responsibleOfficer: 'M. Phiri',
    finalStockRecordUpdatedAt: '2026-12-04T11:00:00.000Z',
    timeline: [
      {
        id: 'quarantine-sample-002-event-5',
        date: '2026-12-04T11:00:00.000Z',
        status: 'Disposed',
        note: 'Historical sample disposal recorded; no opening balance adjustment was applied.',
        actor: 'M. Phiri',
      },
      {
        id: 'quarantine-sample-002-event-4',
        date: '2026-12-03T10:00:00.000Z',
        status: 'Approved for Disposal',
        note: 'Historical sample disposal authorization recorded.',
        actor: 'J. Phiri',
      },
      {
        id: 'quarantine-sample-002-event-3',
        date: '2026-12-02T09:00:00.000Z',
        status: 'Pending Disposal Approval',
        note: 'Historical sample submitted for authorization.',
        actor: 'M. Phiri',
      },
      {
        id: 'quarantine-sample-002-event-2',
        date: '2026-12-01T09:00:00.000Z',
        status: 'Quarantined',
        note: 'Historical sample moved to quarantine; not applied to opening balances.',
        actor: 'M. Phiri',
      },
      {
        id: 'quarantine-sample-002-event-1',
        date: '2026-12-01T08:00:00.000Z',
        status: 'Identified',
        note: 'Historical sample item identified as expired.',
        actor: 'M. Phiri',
      },
    ],
  },
  {
    id: 'quarantine-sample-001',
    reference: 'QTN-2026-001',
    itemId: 'item-10',
    quantity: 2,
    condition: 'Damaged',
    reason: 'Illustrative sample: outer packaging was reported damaged.',
    identifiedBy: 'M. Phiri',
    identifiedAt: '2026-12-08T09:00:00.000Z',
    sourceStore: 'Chiawa Operations Base',
    sourceBin: 'MS-B-01',
    quarantineLocation: quarantineLocations[0],
    status: 'Identified',
    inspectionFindings: '',
    recommendation: '',
    timeline: [
      {
        id: 'quarantine-sample-001-event-1',
        date: '2026-12-08T09:00:00.000Z',
        status: 'Identified',
        note: 'Sample issue identified; no transfer has been recorded.',
        actor: 'M. Phiri',
      },
    ],
  },
]
