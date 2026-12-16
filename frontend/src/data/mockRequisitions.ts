export type RequisitionStatus =
  | 'Draft'
  | 'Submitted'
  | 'Pending Approval'
  | 'Approved'
  | 'Rejected'
  | 'Partially Issued'
  | 'Issued'
  | 'Completed'
  | 'Cancelled'

export interface RequisitionLine {
  id: string
  itemId: string
  partNumber: string
  description: string
  unit: string
  requestedQuantity: number
  issuedQuantity: number
}

export interface RequisitionEvent {
  id: string
  date: string
  status: RequisitionStatus
  description: string
  actor: string
}

export interface Requisition {
  id: string
  reference: string
  department: string
  departmentId?: string
  requestedBy: string
  requestedById?: string
  reason: string
  remarks: string
  createdAt: string
  status: RequisitionStatus
  rejectionReason?: string
  lines: RequisitionLine[]
  timeline: RequisitionEvent[]
}

function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return date.toISOString()
}

function event(
  id: string,
  days: number,
  status: RequisitionStatus,
  description: string,
  actor: string,
): RequisitionEvent {
  return { id, date: daysAgo(days), status, description, actor }
}

function line(
  id: string,
  itemId: string,
  partNumber: string,
  description: string,
  unit: string,
  requestedQuantity: number,
  issuedQuantity = 0,
): RequisitionLine {
  return {
    id,
    itemId,
    partNumber,
    description,
    unit,
    requestedQuantity,
    issuedQuantity,
  }
}

export const requisitionDepartments = [
  'Field Conservation',
  'Fleet and Workshop',
  'Research and Monitoring',
  'Camp Operations',
  'Finance and Administration',
  'Community Engagement',
]

export const initialRequisitions: Requisition[] = [
  {
    id: 'req-026',
    reference: 'REQ-2026-026',
    department: 'Research and Monitoring',
    requestedBy: 'A. Mwansa',
    reason: 'Prepare equipment for the next field survey.',
    remarks: 'Sample pending request for procurement review.',
    createdAt: daysAgo(1),
    status: 'Pending Approval',
    lines: [
      line('req-026-l1', 'item-4', 'CLZ-FD-001', 'Handheld GPS unit', 'units', 2),
      line('req-026-l2', 'item-8', 'FIE-0144', 'Two-way radio battery', 'units', 3),
    ],
    timeline: [
      event('req-026-e1', 1, 'Submitted', 'Requisition submitted for review.', 'A. Mwansa'),
      event('req-026-e2', 1, 'Pending Approval', 'Moved to the procurement approval queue.', 'System'),
    ],
  },
  {
    id: 'req-025',
    reference: 'REQ-2026-025',
    department: 'Fleet and Workshop',
    requestedBy: 'P. Chola',
    reason: 'Routine vehicle maintenance.',
    remarks: '',
    createdAt: daysAgo(2),
    status: 'Submitted',
    lines: [
      line('req-025-l1', 'item-6', 'CLZ-SP-001', 'Heavy-duty tyre 4x4', 'units', 2),
      line('req-025-l2', 'item-12', 'CLZ-FU-001', 'Engine oil 5L', 'containers', 3),
    ],
    timeline: [
      event('req-025-e1', 2, 'Submitted', 'Requisition submitted for review.', 'P. Chola'),
    ],
  },
  {
    id: 'req-024',
    reference: 'REQ-2026-024',
    department: 'Field Conservation',
    requestedBy: 'L. Tembo',
    reason: 'Field team safety supplies.',
    remarks: 'Approved quantities are available at Chiawa Operations Base.',
    createdAt: daysAgo(3),
    status: 'Approved',
    lines: [
      line('req-024-l1', 'item-10', 'CLZ-PPE-001', 'Nitrile gloves, box of 100', 'boxes', 3),
      line('req-024-l2', 'item-4', 'CLZ-FD-001', 'Handheld GPS unit', 'units', 1),
    ],
    timeline: [
      event('req-024-e1', 3, 'Submitted', 'Requisition submitted for review.', 'L. Tembo'),
      event('req-024-e2', 3, 'Pending Approval', 'Moved to the procurement approval queue.', 'System'),
      event('req-024-e3', 2, 'Approved', 'Approved for stores issuing.', 'J. Phiri'),
    ],
  },
  {
    id: 'req-023',
    reference: 'REQ-2026-023',
    department: 'Camp Operations',
    requestedBy: 'C. Banda',
    reason: 'Restock essential camp supplies.',
    remarks: '',
    createdAt: daysAgo(4),
    status: 'Rejected',
    rejectionReason: 'Please revise the requested quantity and resubmit.',
    lines: [
      line('req-023-l1', 'item-7', 'CFS-0012', 'Water purification tablets', 'packs', 8),
    ],
    timeline: [
      event('req-023-e1', 4, 'Submitted', 'Requisition submitted for review.', 'C. Banda'),
      event('req-023-e2', 4, 'Pending Approval', 'Moved to the procurement approval queue.', 'System'),
      event('req-023-e3', 3, 'Rejected', 'Please revise the requested quantity and resubmit.', 'J. Phiri'),
    ],
  },
  {
    id: 'req-022',
    reference: 'REQ-2026-022',
    department: 'Field Conservation',
    requestedBy: 'M. Phiri',
    reason: 'Replace batteries issued to the survey team.',
    remarks: '',
    createdAt: daysAgo(6),
    status: 'Partially Issued',
    lines: [
      line('req-022-l1', 'item-8', 'FIE-0144', 'Two-way radio battery', 'units', 4, 2),
    ],
    timeline: [
      event('req-022-e1', 6, 'Submitted', 'Requisition submitted for review.', 'M. Phiri'),
      event('req-022-e2', 5, 'Pending Approval', 'Moved to the procurement approval queue.', 'System'),
      event('req-022-e3', 5, 'Approved', 'Approved for stores issuing.', 'J. Phiri'),
      event('req-022-e4', 4, 'Partially Issued', 'Stores confirmed issue of 2 units; 2 remain.', 'M. Phiri'),
    ],
  },
  {
    id: 'req-021',
    reference: 'REQ-2026-021',
    department: 'Finance and Administration',
    requestedBy: 'N. Zulu',
    reason: 'Office printing supplies.',
    remarks: '',
    createdAt: daysAgo(8),
    status: 'Issued',
    lines: [
      line('req-021-l1', 'item-3', 'OFF-0008', 'A4 paper ream', 'reams', 2, 2),
    ],
    timeline: [
      event('req-021-e1', 8, 'Submitted', 'Requisition submitted for review.', 'N. Zulu'),
      event('req-021-e2', 8, 'Pending Approval', 'Moved to the procurement approval queue.', 'System'),
      event('req-021-e3', 7, 'Approved', 'Approved for stores issuing.', 'J. Phiri'),
      event('req-021-e4', 6, 'Issued', 'Stores confirmed the full physical issue.', 'M. Phiri'),
    ],
  },
  {
    id: 'req-020',
    reference: 'REQ-2026-020',
    department: 'Research and Monitoring',
    requestedBy: 'A. Mwansa',
    reason: 'Field survey consumables.',
    remarks: '',
    createdAt: daysAgo(12),
    status: 'Completed',
    lines: [
      line('req-020-l1', 'item-5', 'MED-0016', 'Antiseptic solution 500ml', 'bottles', 2, 2),
    ],
    timeline: [
      event('req-020-e1', 12, 'Submitted', 'Requisition submitted for review.', 'A. Mwansa'),
      event('req-020-e2', 12, 'Pending Approval', 'Moved to the procurement approval queue.', 'System'),
      event('req-020-e3', 11, 'Approved', 'Approved for stores issuing.', 'J. Phiri'),
      event('req-020-e4', 10, 'Issued', 'Stores confirmed the full physical issue.', 'M. Phiri'),
      event('req-020-e5', 9, 'Completed', 'Requisition marked complete.', 'A. Mwansa'),
    ],
  },
  {
    id: 'req-019',
    reference: 'REQ-2026-019',
    department: 'Camp Operations',
    requestedBy: 'C. Banda',
    reason: 'Camp stock planning.',
    remarks: '',
    createdAt: daysAgo(14),
    status: 'Draft',
    lines: [
      line('req-019-l1', 'item-11', 'CFS-0035', 'Long-life UHT milk 1L', 'cartons', 6),
    ],
    timeline: [
      event('req-019-e1', 14, 'Draft', 'Draft requisition saved.', 'C. Banda'),
    ],
  },
]
