import type { DemoPermission, ReportId } from './demoPermissions'

export interface ReportColumn {
  key: string
  label: string
}

export interface ReportDefinition {
  id: ReportId
  title: string
  description: string
  permission: DemoPermission
  filters: {
    category?: boolean
    department?: boolean
    store?: boolean
  }
  columns: ReportColumn[]
}

const itemColumns: ReportColumn[] = [
  { key: 'partNumber', label: 'Part number' },
  { key: 'description', label: 'Description' },
  { key: 'category', label: 'Category' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'unit', label: 'Unit' },
  { key: 'store', label: 'Store' },
  { key: 'status', label: 'Status' },
]

export const reportDefinitions: Record<ReportId, ReportDefinition> = {
  'current-stock': {
    id: 'current-stock',
    title: 'Current stock',
    description: 'Current recorded balances by item and store.',
    permission: 'reports:current-stock',
    filters: { category: true, store: true },
    columns: [
      ...itemColumns,
      { key: 'binLocation', label: 'Bin location' },
      { key: 'minimumLevel', label: 'Minimum level' },
      { key: 'maximumLevel', label: 'Maximum level' },
    ],
  },
  'departmental-stock': {
    id: 'departmental-stock',
    title: 'Departmental stock',
    description: 'Illustrative issue quantities recorded against departments; departmental held balances are not connected.',
    permission: 'reports:departmental-stock',
    filters: { category: true, department: true },
    columns: [
      { key: 'date', label: 'Issue date' },
      { key: 'reference', label: 'Requisition' },
      { key: 'department', label: 'Department' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'quantity', label: 'Issued quantity' },
      { key: 'status', label: 'Requisition status' },
    ],
  },
  'stock-movements': {
    id: 'stock-movements',
    title: 'Stock movements',
    description: 'Illustrative goods-received, issue, return, and transfer history; demo confirmations do not update balances.',
    permission: 'reports:stock-movements',
    filters: { category: true, store: true },
    columns: [
      { key: 'date', label: 'Date' },
      { key: 'reference', label: 'Reference' },
      { key: 'movementType', label: 'Movement' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'details', label: 'Details' },
      { key: 'quantity', label: 'Quantity' },
      { key: 'store', label: 'Store' },
      { key: 'status', label: 'Status' },
    ],
  },
  'goods-received': {
    id: 'goods-received',
    title: 'Goods received',
    description: 'GRN lines with confirmation status; pending receipts are not completed stock movements.',
    permission: 'reports:goods-received',
    filters: { category: true },
    columns: [
      { key: 'date', label: 'Received date' },
      { key: 'reference', label: 'GRN' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'quantity', label: 'Received quantity' },
      { key: 'actor', label: 'Receiving officer' },
      { key: 'counterparty', label: 'Supplier' },
      { key: 'status', label: 'Status' },
    ],
  },
  'stock-issuing': {
    id: 'stock-issuing',
    title: 'Stock issuing',
    description: 'Actual quantities issued against department requisitions.',
    permission: 'reports:stock-issuing',
    filters: { category: true, department: true },
    columns: [
      { key: 'date', label: 'Issue date' },
      { key: 'reference', label: 'Requisition' },
      { key: 'department', label: 'Department' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'quantity', label: 'Issued quantity' },
      { key: 'actor', label: 'Requestor' },
    ],
  },
  'outstanding-requisitions': {
    id: 'outstanding-requisitions',
    title: 'Outstanding requisitions',
    description: 'Submitted, pending, approved, and partially issued requests not yet closed.',
    permission: 'reports:outstanding-requisitions',
    filters: { category: true, department: true },
    columns: [
      { key: 'date', label: 'Created' },
      { key: 'reference', label: 'Requisition' },
      { key: 'department', label: 'Department' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'quantity', label: 'Requested quantity' },
      { key: 'status', label: 'Status' },
    ],
  },
  'requisition-decisions': {
    id: 'requisition-decisions',
    title: 'Approved and rejected requisitions',
    description: 'Requisition decisions and rejection reasons.',
    permission: 'reports:requisition-decisions',
    filters: { category: true, department: true },
    columns: [
      { key: 'date', label: 'Decision date' },
      { key: 'reference', label: 'Requisition' },
      { key: 'department', label: 'Department' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'quantity', label: 'Requested quantity' },
      { key: 'actor', label: 'Decision by' },
      { key: 'status', label: 'Decision' },
      { key: 'reason', label: 'Decision note' },
    ],
  },
  'low-stock': {
    id: 'low-stock',
    title: 'Low-stock items',
    description: 'Items at or below minimum; reorder suggestions are intentionally not calculated.',
    permission: 'reports:low-stock',
    filters: { category: true, store: true },
    columns: [
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'category', label: 'Category' },
      { key: 'quantity', label: 'Current quantity' },
      { key: 'minimumLevel', label: 'Minimum level' },
      { key: 'supplier', label: 'Supplier' },
      { key: 'store', label: 'Store' },
    ],
  },
  'stocktake-variances': {
    id: 'stocktake-variances',
    title: 'Stocktake variances',
    description: 'Completed second counts; variance is physical quantity less system quantity.',
    permission: 'reports:stocktake-variances',
    filters: { category: true, store: true },
    columns: [
      { key: 'date', label: 'Verified date' },
      { key: 'reference', label: 'Stocktake' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'systemQuantity', label: 'System quantity' },
      { key: 'physicalQuantity', label: 'Physical quantity' },
      { key: 'variance', label: 'Variance' },
      { key: 'actor', label: 'Counter' },
      { key: 'store', label: 'Store' },
    ],
  },
  'expired-damaged': {
    id: 'expired-damaged',
    title: 'Expired and damaged stock',
    description: 'Expiry alerts and identified damaged or expired stock; transfer status remains explicit.',
    permission: 'reports:expired-damaged',
    filters: { category: true, store: true },
    columns: [
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'category', label: 'Category' },
      { key: 'condition', label: 'Condition' },
      { key: 'quantity', label: 'Quantity' },
      { key: 'date', label: 'Expiry / identified date' },
      { key: 'store', label: 'Store' },
      { key: 'status', label: 'Quarantine status' },
      { key: 'reason', label: 'Reason' },
    ],
  },
  'disposal-records': {
    id: 'disposal-records',
    title: 'Disposal records',
    description: 'Authorized and completed disposal records; sample records do not change opening balances.',
    permission: 'reports:disposal-records',
    filters: { category: true, store: true },
    columns: [
      { key: 'reference', label: 'Reference' },
      { key: 'partNumber', label: 'Part number' },
      { key: 'description', label: 'Description' },
      { key: 'category', label: 'Category' },
      { key: 'quantity', label: 'Disposed quantity' },
      { key: 'condition', label: 'Condition' },
      { key: 'authorizedApprover', label: 'Authorized by' },
      { key: 'disposalDate', label: 'Disposal date' },
      { key: 'actor', label: 'Responsible officer' },
      { key: 'store', label: 'Source store' },
    ],
  },
  'user-activity': {
    id: 'user-activity',
    title: 'User activity',
    description: 'Administrative and system activity examples; live authentication and audit APIs are not connected.',
    permission: 'reports:user-activity',
    filters: {},
    columns: [
      { key: 'date', label: 'Date and time' },
      { key: 'actor', label: 'User' },
      { key: 'role', label: 'Role' },
      { key: 'action', label: 'Action' },
      { key: 'entity', label: 'Area' },
      { key: 'reference', label: 'Details' },
      { key: 'status', label: 'Outcome' },
    ],
  },
}
