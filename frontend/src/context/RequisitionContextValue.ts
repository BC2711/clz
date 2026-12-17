import { createContext } from 'react'
import type {
  Requisition,
  RequisitionLine,
  RequisitionStatus,
} from '../data/mockRequisitions'
import type { StockIssueRecord } from '../services/api/requisitions'

export interface NewRequisitionData {
  departmentId: string
  requestedBy: string
  reason: string
  remarks: string
  lines: RequisitionLine[]
}

export type RequisitionResult =
  | { ok: true; requisition: Requisition }
  | { ok: false; error: string }

export type RequisitionActionResult =
  | { ok: true; issue?: StockIssueRecord }
  | { ok: false; error: string; pendingIssueId?: string }

export interface IssueLineInput {
  lineId: string
  quantity: number
  storeId: string
  binLocationId: string | null
}

export interface RequisitionContextValue {
  requisitions: Requisition[]
  pendingApprovalRequisitions: Requisition[]
  isLoading: boolean
  error: Error | null
  saveDraft: (data: NewRequisitionData) => Promise<RequisitionResult>
  submitRequisition: (data: NewRequisitionData) => Promise<RequisitionResult>
  addDraftItems: (id: string, lines: RequisitionLine[]) => Promise<RequisitionActionResult>
  submitDraft: (id: string) => Promise<RequisitionActionResult>
  approveRequisition: (id: string, comments?: string) => Promise<RequisitionActionResult>
  rejectRequisition: (id: string, reason: string) => Promise<RequisitionActionResult>
  confirmIssue: (
    id: string,
    issues: IssueLineInput[],
    remarks: string,
    pendingIssueId?: string,
  ) => Promise<RequisitionActionResult>
}

export const RequisitionContext =
  createContext<RequisitionContextValue | null>(null)

export function isAwaitingApproval(status: RequisitionStatus): boolean {
  return status === 'Submitted' || status === 'Pending Approval'
}
