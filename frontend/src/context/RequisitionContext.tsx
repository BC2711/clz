import { useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../services/api/client'
import {
  approveRequisition as approveRequisitionRequest,
  addRequisitionItems as addRequisitionItemsRequest,
  confirmStockIssue,
  createRequisition as createRequisitionRequest,
  createStockIssue,
  getAllRequisitions,
  getPendingRequisitions,
  getStockIssue,
  rejectRequisition as rejectRequisitionRequest,
  submitRequisition as submitRequisitionRequest,
} from '../services/api/requisitions'
import type {
  RequisitionRecord,
  StockIssueRecord,
} from '../services/api/requisitions'
import { useAuth } from './useAuth'
import { usePermissions } from './usePermissions'
import {
  RequisitionContext,
  type IssueLineInput,
  type NewRequisitionData,
  type RequisitionActionResult,
  type RequisitionResult,
} from './RequisitionContextValue'
import type {
  Requisition,
  RequisitionEvent,
  RequisitionLine,
  RequisitionStatus,
} from '../data/mockRequisitions'

const requisitionStatuses: RequisitionStatus[] = [
  'Draft',
  'Submitted',
  'Pending Approval',
  'Approved',
  'Rejected',
  'Partially Issued',
  'Issued',
  'Completed',
  'Cancelled',
]

function isRequisitionStatus(value: string): value is RequisitionStatus {
  return requisitionStatuses.includes(value as RequisitionStatus)
}

function quantityValue(value: number | string): number {
  const quantity = Number(value)
  if (!Number.isFinite(quantity)) {
    throw new Error('The requisition API returned an invalid quantity.')
  }
  return quantity
}

function mapRequisition(record: RequisitionRecord): Requisition {
  if (!isRequisitionStatus(record.status)) {
    throw new Error(`The requisition API returned an unknown status: ${record.status}`)
  }
  const requestedBy = record.requested_by_display_name
  const timeline: RequisitionEvent[] = [
    {
      id: `${record.id}-submitted`,
      date: record.requested_at,
      status: record.status === 'Draft' ? 'Draft' : 'Submitted',
      description:
        record.status === 'Draft'
          ? 'Draft requisition saved.'
          : 'Requisition submitted for review.',
      actor: requestedBy,
    },
  ]
  if (record.latest_approval) {
    const approval = record.latest_approval
    timeline.push({
      id: approval.id,
      date: approval.decided_at,
      status: approval.decision === 'Approved' ? 'Approved' : 'Rejected',
      description:
        approval.comments ||
        (approval.decision === 'Approved'
          ? 'Approved for Stores issuing.'
          : 'Requisition rejected.'),
      actor: approval.approver_display_name,
    })
  }
  const [reason = '', ...remarkLines] = (record.notes ?? '').split(
    '\n\nRemarks: ',
  )

  return {
    id: record.id,
    reference: record.reference,
    department: record.department_name,
    requestedBy,
    requestedById: record.requested_by_id,
    departmentId: record.department_id,
    reason,
    remarks: remarkLines.join('\n\nRemarks: '),
    createdAt: record.requested_at,
    status: record.status,
    rejectionReason: record.rejection_reason ?? undefined,
    lines: record.items.map((line) => ({
      id: line.id,
      itemId: line.item_id,
      partNumber: line.item_part_number,
      description: line.item_name,
      unit: line.unit_name,
      requestedQuantity: quantityValue(line.quantity_requested),
      issuedQuantity: quantityValue(line.quantity_issued),
    })),
    timeline,
  }
}

function formatRequestNotes(data: NewRequisitionData): string {
  const reason = data.reason.trim()
  const remarks = data.remarks.trim()
  return remarks ? `${reason}\n\nRemarks: ${remarks}` : reason
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return 'The requisition request failed.'
}

function isReadAllowed(hasPermission: (permission: string) => boolean): boolean {
  return (
    hasPermission('requisitions:read') ||
    hasPermission('requisitions:read_own') ||
    hasPermission('requisitions:read_approved')
  )
}

export function RequisitionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const { hasPermission } = usePermissions()
  const canReadRequisitions = isReadAllowed(hasPermission)
  const requisitionsQuery = useQuery({
    queryKey: ['requisitions', 'list', user?.id],
    queryFn: ({ signal }) => getAllRequisitions(undefined, signal),
    enabled: canReadRequisitions,
  })
  const pendingApprovalQuery = useQuery({
    queryKey: ['requisitions', 'pending-approval', user?.id],
    queryFn: ({ signal }) => getPendingRequisitions(signal),
    enabled: hasPermission('requisitions:approve'),
  })
  const requisitions = useMemo(
    () => (requisitionsQuery.data ?? []).map(mapRequisition),
    [requisitionsQuery.data],
  )
  const pendingApprovalRequisitions = useMemo(
    () => (pendingApprovalQuery.data ?? []).map(mapRequisition),
    [pendingApprovalQuery.data],
  )

  const refreshRequisitions = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['requisitions'] })
    await queryClient.invalidateQueries({ queryKey: ['inventory'] })
  }, [queryClient])

  const saveDraft = useCallback(
    async (data: NewRequisitionData): Promise<RequisitionResult> => {
      try {
        const record = await createRequisitionRequest({
          department_id: data.departmentId,
          items: data.lines.map((line) => ({
            item_id: line.itemId,
            quantity_requested: line.requestedQuantity,
          })),
          notes: formatRequestNotes(data),
        })
        await refreshRequisitions()
        return { ok: true, requisition: mapRequisition(record) }
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    },
    [refreshRequisitions],
  )

  const submitDraft = useCallback(
    async (id: string): Promise<RequisitionActionResult> => {
      try {
        await submitRequisitionRequest(id)
        await refreshRequisitions()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    },
    [refreshRequisitions],
  )

  const addDraftItems = useCallback(
    async (id: string, lines: RequisitionLine[]): Promise<RequisitionActionResult> => {
      try {
        await addRequisitionItemsRequest(
          id,
          lines.map((line) => ({
            item_id: line.itemId,
            quantity_requested: line.requestedQuantity,
          })),
        )
        await refreshRequisitions()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    },
    [refreshRequisitions],
  )

  const submitRequisition = useCallback(
    async (data: NewRequisitionData): Promise<RequisitionResult> => {
      let created: RequisitionRecord | undefined
      try {
        created = await createRequisitionRequest({
          department_id: data.departmentId,
          items: data.lines.map((line) => ({
            item_id: line.itemId,
            quantity_requested: line.requestedQuantity,
          })),
          notes: formatRequestNotes(data),
        })
        const submitted = await submitRequisitionRequest(created.id)
        await refreshRequisitions()
        return { ok: true, requisition: mapRequisition(submitted) }
      } catch (error) {
        if (created) await refreshRequisitions()
        return { ok: false, error: errorMessage(error) }
      }
    },
    [refreshRequisitions],
  )

  const approve = useCallback(
    async (id: string, comments = ''): Promise<RequisitionActionResult> => {
      try {
        await approveRequisitionRequest(id, comments.trim() || null)
        await refreshRequisitions()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    },
    [refreshRequisitions],
  )

  const reject = useCallback(
    async (id: string, reason: string): Promise<RequisitionActionResult> => {
      try {
        await rejectRequisitionRequest(id, reason.trim())
        await refreshRequisitions()
        return { ok: true }
      } catch (error) {
        return { ok: false, error: errorMessage(error) }
      }
    },
    [refreshRequisitions],
  )

  const confirmIssue = useCallback(
    async (
      id: string,
      issues: IssueLineInput[],
      remarks: string,
      pendingIssueId?: string,
    ): Promise<RequisitionActionResult> => {
      let issueId = pendingIssueId
      try {
        if (!issueId) {
          const draft = await createStockIssue({
            requisition_id: id,
            items: issues
              .filter((line) => line.quantity > 0)
              .map((line) => ({
                requisition_item_id: line.lineId,
                quantity_issued: line.quantity,
                store_id: line.storeId,
                bin_location_id: line.binLocationId,
                remarks: remarks.trim() || null,
              })),
            remarks: remarks.trim() || null,
          })
          issueId = draft.id
        }

        let postedIssue: StockIssueRecord
        try {
          postedIssue = await confirmStockIssue(issueId)
        } catch (confirmationError) {
          try {
            const currentIssue = await getStockIssue(issueId)
            if (currentIssue.posted_at) {
              postedIssue = currentIssue
            } else {
              return {
                ok: false,
                error: errorMessage(confirmationError),
                pendingIssueId: issueId,
              }
            }
          } catch (verificationError) {
            return {
              ok: false,
              error: `${errorMessage(confirmationError)} Confirmation status could not be verified: ${errorMessage(verificationError)}`,
              pendingIssueId: issueId,
            }
          }
        }
        await refreshRequisitions()
        await queryClient.invalidateQueries({ queryKey: ['stock-issues', id] })
        return { ok: true, issue: postedIssue }
      } catch (error) {
        return {
          ok: false,
          error: errorMessage(error),
          pendingIssueId: issueId,
        }
      }
    },
    [queryClient, refreshRequisitions],
  )

  const value = useMemo(
    () => ({
      requisitions,
      pendingApprovalRequisitions,
      isLoading:
        (canReadRequisitions && requisitionsQuery.isPending) ||
        (hasPermission('requisitions:approve') && pendingApprovalQuery.isPending),
      error: requisitionsQuery.error ?? pendingApprovalQuery.error,
      saveDraft,
      submitRequisition,
      addDraftItems,
      submitDraft,
      approveRequisition: approve,
      rejectRequisition: reject,
      confirmIssue,
    }),
    [
      requisitions,
      pendingApprovalRequisitions,
      canReadRequisitions,
      hasPermission,
      requisitionsQuery.isPending,
      requisitionsQuery.error,
      pendingApprovalQuery.isPending,
      pendingApprovalQuery.error,
      saveDraft,
      submitRequisition,
      addDraftItems,
      submitDraft,
      approve,
      reject,
      confirmIssue,
    ],
  )

  return (
    <RequisitionContext.Provider value={value}>
      {children}
    </RequisitionContext.Provider>
  )
}
