import {
  inventoryHistoryByPartNumber,
  type InventoryItem,
} from './mockInventory'
import type { AdminAuditEvent } from './mockAdministration'
import type { QuarantineRecord } from './mockQuarantine'
import type { Requisition } from './mockRequisitions'
import type {
  GoodsReceipt,
  StockReturn,
  StockTransfer,
} from './mockStockTransactions'
import type { StocktakeSession } from './mockStockControls'
import type { ReportId } from './demoPermissions'

export interface ReportRow {
  id: string
  date: string
  reference: string
  partNumber?: string
  description?: string
  category?: string
  department?: string
  store?: string
  quantity?: string | number
  unit?: string
  status?: string
  actor?: string
  details?: string
  reason?: string
  minimumLevel?: number
  maximumLevel?: number
  binLocation?: string
  movementType?: string
  counterparty?: string
  supplier?: string
  systemQuantity?: number
  physicalQuantity?: number
  variance?: number
  condition?: string
  authorizedApprover?: string
  disposalDate?: string
  role?: string
  action?: string
  entity?: string
}

export interface ReportSources {
  inventory: InventoryItem[]
  requisitions: Requisition[]
  receipts: GoodsReceipt[]
  stockReturns: StockReturn[]
  stockTransfers: StockTransfer[]
  stocktakes: StocktakeSession[]
  quarantineRecords: QuarantineRecord[]
  auditLogs: AdminAuditEvent[]
}

function itemFor(
  inventory: InventoryItem[],
  itemId: string,
): InventoryItem | undefined {
  return inventory.find((item) => item.id === itemId)
}

function dateOnly(value: string): string {
  return value.slice(0, 10)
}

function issueDate(requisition: Requisition): string {
  const issueEvent = requisition.timeline.find(
    (event) => event.status === 'Issued' || event.status === 'Partially Issued',
  )
  return dateOnly(issueEvent?.date ?? requisition.createdAt)
}

function addIssueDetails(row: ReportRow, requisitions: Requisition[]): ReportRow {
  const requisition = requisitions.find(
    (entry) => entry.reference === row.reference,
  )
  return {
    ...row,
    date: requisition ? issueDate(requisition) : row.date,
    actor: requisition?.requestedBy,
  }
}

function requisitionRows(
  requisitions: Requisition[],
  inventory: InventoryItem[],
  include: (requisition: Requisition) => boolean,
  quantity: (line: Requisition['lines'][number]) => number,
): ReportRow[] {
  return requisitions
    .filter(include)
    .flatMap((requisition) =>
      requisition.lines.flatMap((line) => {
        const lineQuantity = quantity(line)
        if (lineQuantity <= 0) return []
        const item = itemFor(inventory, line.itemId)
        return [
          {
            id: `${requisition.id}-${line.id}`,
            date: dateOnly(requisition.createdAt),
            reference: requisition.reference,
            partNumber: line.partNumber,
            description: line.description,
            category: item?.category,
            department: requisition.department,
            store: item?.store,
            quantity: lineQuantity,
            unit: line.unit,
            status: requisition.status,
            actor: requisition.requestedBy,
            reason: requisition.reason,
          },
        ]
      }),
    )
}

export function buildReportRows(
  reportId: ReportId,
  sources: ReportSources,
): ReportRow[] {
  const today = dateOnly(new Date().toISOString())

  switch (reportId) {
    case 'current-stock':
      return sources.inventory.map((item) => ({
        id: item.id,
        date: today,
        reference: item.partNumber,
        partNumber: item.partNumber,
        description: item.description,
        category: item.category,
        quantity: item.currentQuantity,
        unit: item.unit,
        store: item.store,
        status:
          item.currentQuantity <= item.minimumLevel ? 'At or below minimum' : 'In range',
        binLocation: item.binLocation,
        minimumLevel: item.minimumLevel,
        maximumLevel: item.maximumLevel ?? undefined,
      }))
    case 'departmental-stock':
    case 'stock-issuing':
      return requisitionRows(
        sources.requisitions,
        sources.inventory,
        (requisition) =>
          requisition.lines.some((line) => line.issuedQuantity > 0),
        (line) => line.issuedQuantity,
      ).map((row) => addIssueDetails(row, sources.requisitions))
    case 'stock-movements':
      return [
        ...Object.entries(inventoryHistoryByPartNumber).flatMap(
          ([partNumber, history]) => {
            const item = sources.inventory.find(
              (entry) => entry.partNumber === partNumber,
            )
            return history.movements.map((movement) => ({
              id: movement.id,
              date: dateOnly(movement.date),
              reference: movement.reference,
              partNumber,
              description: movement.description,
              category: item?.category,
              quantity: movement.quantity,
              store: movement.store,
              status: movement.status,
              actor: movement.actor,
              movementType: movement.description,
            }))
          },
        ),
        ...sources.stockReturns
          .filter(
            (record) =>
              record.source === 'demo' && record.status === 'Confirmed',
          )
          .map((record) => {
            const item = itemFor(sources.inventory, record.itemId)
            return {
              id: record.id,
              date: record.returnDate,
              reference: record.reference,
              partNumber: record.partNumber,
              description: record.description,
              details: `Department: ${record.department}. Demo confirmation; balance unchanged.`,
              category: item?.category,
              quantity: `+${record.quantity} ${record.unit}`,
              status: 'Confirmed demo · balance unchanged',
              movementType: 'Stock return',
            }
          }),
        ...sources.stockTransfers
          .filter(
            (record) =>
              record.source === 'demo' && record.status === 'Confirmed',
          )
          .map((record) => {
            const item = itemFor(sources.inventory, record.itemId)
            return {
              id: record.id,
              date: record.transferDate,
              reference: record.reference,
              partNumber: record.partNumber,
              description: record.description,
              details: `Destination: ${record.destinationLocation}. Demo confirmation; balance unchanged.`,
              category: item?.category,
              quantity: `${record.quantity} ${record.unit}`,
              store: record.sourceLocation,
              status: 'Confirmed demo · balance unchanged',
              movementType: 'Stock transfer',
            }
          }),
      ]
    case 'goods-received':
      return sources.receipts.flatMap((receipt) =>
        receipt.lines.map((line) => ({
          id: line.id,
          date: receipt.dateReceived,
          reference: receipt.reference,
          partNumber: line.partNumber,
          description: line.description,
          category: itemFor(sources.inventory, line.itemId)?.category,
          quantity: line.quantityReceived,
          unit: line.unit,
          status: receipt.status,
          actor: receipt.receivingOfficer,
          counterparty: receipt.supplier,
          reason: receipt.remarks,
        })),
      )
    case 'outstanding-requisitions':
      return requisitionRows(
        sources.requisitions,
        sources.inventory,
        (requisition) =>
          ['Submitted', 'Pending Approval', 'Approved', 'Partially Issued'].includes(
            requisition.status,
          ),
        (line) => line.requestedQuantity,
      )
    case 'requisition-decisions':
      return requisitionRows(
        sources.requisitions,
        sources.inventory,
        (requisition) =>
          requisition.status === 'Approved' || requisition.status === 'Rejected',
        (line) => line.requestedQuantity,
      ).map((row) => {
        const requisition = sources.requisitions.find(
          (entry) => entry.reference === row.reference,
        )
        const decision = requisition?.status
        const decisionEvent = requisition?.timeline.find(
          (event) =>
            event.status === 'Approved' || event.status === 'Rejected',
        )
        return {
          ...row,
          date: dateOnly(decisionEvent?.date ?? requisition?.createdAt ?? today),
          actor: decisionEvent?.actor ?? requisition?.requestedBy,
          status: decision,
          reason:
            decision === 'Rejected'
              ? requisition?.rejectionReason || decisionEvent?.description
              : decisionEvent?.description,
        }
      })
    case 'low-stock':
      return sources.inventory
        .filter((item) => item.currentQuantity <= item.minimumLevel)
        .map((item) => ({
          id: item.id,
          date: today,
          reference: item.partNumber,
          partNumber: item.partNumber,
          description: item.description,
          category: item.category,
          quantity: item.currentQuantity,
          unit: item.unit,
          minimumLevel: item.minimumLevel,
          supplier: item.supplier ?? 'Not recorded',
          store: item.store,
          status: 'At or below minimum',
        }))
    case 'stocktake-variances':
      return sources.stocktakes.flatMap((session) =>
        session.lines.flatMap((line) => {
          if (
            line.systemQuantityAtVerification === null ||
            line.verificationCount === null
          ) {
            return []
          }
          const item = itemFor(sources.inventory, line.itemId)
          return [
            {
              id: line.id,
              date: dateOnly(line.verifiedAt || session.completedAt || session.createdAt),
              reference: session.reference,
              partNumber: item?.partNumber,
              description: item?.description,
              category: item?.category,
              store: session.store,
              systemQuantity: line.systemQuantityAtVerification,
              physicalQuantity: line.verificationCount,
              variance: line.verificationCount - line.systemQuantityAtVerification,
              quantity: line.verificationCount,
              unit: item?.unit,
              actor: line.verificationCounterName,
              status: session.status,
            },
          ]
        }),
      )
    case 'expired-damaged': {
      const expiryRows = sources.inventory
        .filter((item) => item.expiryDate && item.expiryDate <= today)
        .map((item) => ({
          id: `expiry-${item.id}`,
          date: item.expiryDate ?? today,
          reference: item.partNumber,
          partNumber: item.partNumber,
          description: item.description,
          category: item.category,
          quantity: item.currentQuantity,
          unit: item.unit,
          store: item.store,
          condition: 'Expired',
          status: 'Expiry alert · transfer not recorded',
          reason: 'Item expiry date reached; no quarantine transfer is implied.',
        }))
      const quarantineRows = sources.quarantineRecords
        .filter(
          (record) =>
            record.condition === 'Expired' || record.condition === 'Damaged',
        )
        .map((record) => {
          const item = itemFor(sources.inventory, record.itemId)
          return {
            id: record.id,
            date: dateOnly(record.identifiedAt),
            reference: record.reference,
            partNumber: item?.partNumber,
            description: item?.description,
            category: item?.category,
            quantity: record.quantity,
            unit: item?.unit,
            store: record.sourceStore,
            condition: record.condition,
            status: record.status,
            reason: record.reason,
          }
        })
      return [...expiryRows, ...quarantineRows]
    }
    case 'disposal-records':
      return sources.quarantineRecords
        .filter((record) => record.status === 'Disposed')
        .map((record) => {
          const item = itemFor(sources.inventory, record.itemId)
          return {
            id: record.id,
            date: record.disposalDate ?? dateOnly(record.finalStockRecordUpdatedAt ?? today),
            reference: record.reference,
            partNumber: item?.partNumber,
            description: item?.description,
            category: item?.category,
            quantity: record.quantity,
            unit: item?.unit,
            store: record.sourceStore,
            condition: record.condition,
            authorizedApprover: record.authorizedApprover,
            disposalDate: record.disposalDate,
            actor: record.responsibleOfficer,
            status: record.status,
            reason: record.reason,
          }
        })
    case 'user-activity':
      return sources.auditLogs.map((event) => ({
        id: event.id,
        date: event.date,
        reference: event.reference,
        actor: event.actor,
        role: event.role,
        action: event.action,
        entity: event.entity,
        status: event.outcome,
      }))
  }
}
