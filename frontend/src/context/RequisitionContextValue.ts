import { createContext } from 'react'
import type {
  Requisition,
  RequisitionLine,
  RequisitionStatus,
} from '../data/mockRequisitions'

export interface NewRequisitionData {
  department: string
  requestedBy: string
  reason: string
  remarks: string
  lines: RequisitionLine[]
}

export type RequisitionResult =
  | { ok: true; requisition: Requisition }
  | { ok: false; error: string }

export type RequisitionActionResult =
  | { ok: true }
  | { ok: false; error: string }

export interface RequisitionContextValue {
  requisitions: Requisition[]
  saveDraft: (data: NewRequisitionData) => RequisitionResult
  submitRequisition: (data: NewRequisitionData) => RequisitionResult
  approveRequisition: (id: string) => RequisitionActionResult
  rejectRequisition: (id: string, reason: string) => RequisitionActionResult
  confirmIssue: (
    id: string,
    issues: { lineId: string; quantity: number }[],
    remarks: string,
  ) => RequisitionActionResult
  completeRequisition: (id: string) => RequisitionActionResult
}

export const RequisitionContext =
  createContext<RequisitionContextValue | null>(null)

export function isAwaitingApproval(status: RequisitionStatus): boolean {
  return status === 'Submitted' || status === 'Pending Approval'
}
