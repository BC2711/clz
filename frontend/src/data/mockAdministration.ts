import {
  defaultRolePermissions,
  demoRoles,
  permissionCatalog,
  type DemoRole,
} from './demoPermissions'
import {
  initialInventoryItems,
  inventoryCategories,
  inventoryStores,
} from './mockInventory'
import { requisitionDepartments } from './mockRequisitions'

export type AdminCatalogKind =
  | 'departments'
  | 'stores'
  | 'categories'
  | 'units'
  | 'binLocations'

export interface AdminCatalogRecord {
  id: string
  code: string
  name: string
  description: string
  active: boolean
}

export interface AdminUser {
  id: string
  name: string
  email: string
  department: string
  role: DemoRole
  active: boolean
}

export interface AdminAuditEvent {
  id: string
  date: string
  actor: string
  role: DemoRole
  action: string
  entity: string
  reference: string
  outcome: 'Success' | 'Denied'
}

export interface SystemSetting {
  id: string
  label: string
  value: string
  description: string
}

export interface BackupRecord {
  id: string
  date: string
  backupType: string
  initiatedBy: string
  status: 'Completed' | 'Failed'
  size: string
  reference: string
}

const slug = (value: string) =>
  value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const initialAdminCatalogs: Record<
  AdminCatalogKind,
  AdminCatalogRecord[]
> = {
  departments: requisitionDepartments.map((name, index) => ({
    id: `department-${index + 1}`,
    code: `DEP-${String(index + 1).padStart(3, '0')}`,
    name,
    description: 'Illustrative CLZ department record.',
    active: true,
  })),
  stores: inventoryStores.map((name, index) => ({
    id: `store-${index + 1}`,
    code: `STR-${String(index + 1).padStart(3, '0')}`,
    name,
    description: 'Illustrative CLZ store location.',
    active: true,
  })),
  categories: inventoryCategories.map((name, index) => ({
    id: `category-${index + 1}`,
    code: `CAT-${String(index + 1).padStart(3, '0')}`,
    name,
    description: 'Illustrative inventory category.',
    active: true,
  })),
  units: Array.from(new Set(initialInventoryItems.map((item) => item.unit))).map(
    (name, index) => ({
      id: `unit-${index + 1}`,
      code: `UOM-${String(index + 1).padStart(3, '0')}`,
      name,
      description: 'Unit of measure used by illustrative inventory records.',
      active: true,
    }),
  ),
  binLocations: Array.from(
    new Set(initialInventoryItems.map((item) => item.binLocation)),
  ).map((name, index) => ({
    id: `bin-${index + 1}`,
    code: `BIN-${String(index + 1).padStart(3, '0')}`,
    name,
    description: 'Illustrative bin or shelf location.',
    active: true,
  })),
}

export const initialAdminUsers: AdminUser[] = [
  {
    id: 'user-demo-001',
    name: 'Jordan Demo',
    email: 'demo.user@clz.local',
    department: 'Finance and Administration',
    role: 'System Administrator',
    active: true,
  },
  {
    id: 'user-demo-002',
    name: 'M. Phiri',
    email: 'm.phiri@example.clz',
    department: 'Stores',
    role: 'Stores',
    active: true,
  },
  {
    id: 'user-demo-003',
    name: 'P. Chola',
    email: 'p.chola@example.clz',
    department: 'Fleet and Workshop',
    role: 'Procurement',
    active: true,
  },
  {
    id: 'user-demo-004',
    name: 'N. Zulu',
    email: 'n.zulu@example.clz',
    department: 'Finance and Administration',
    role: 'Finance',
    active: true,
  },
  {
    id: 'user-demo-005',
    name: 'A. Mwansa',
    email: 'a.mwansa@example.clz',
    department: 'Research and Monitoring',
    role: 'Department User',
    active: true,
  },
]

export const initialAdminAuditEvents: AdminAuditEvent[] = [
  {
    id: 'audit-demo-001',
    date: '2026-12-08T10:20:00.000Z',
    actor: 'J. Phiri',
    role: 'System Administrator',
    action: 'Updated',
    entity: 'User role',
    reference: 'user-demo-003 · Procurement',
    outcome: 'Success',
  },
  {
    id: 'audit-demo-002',
    date: '2026-12-07T08:45:00.000Z',
    actor: 'M. Phiri',
    role: 'Stores',
    action: 'Viewed',
    entity: 'Stock report',
    reference: 'Low-stock report',
    outcome: 'Success',
  },
  {
    id: 'audit-demo-003',
    date: '2026-12-05T14:10:00.000Z',
    actor: 'J. Phiri',
    role: 'System Administrator',
    action: 'Updated',
    entity: 'System setting',
    reference: 'Stock valuation display',
    outcome: 'Success',
  },
]

export const initialSystemSettings: SystemSetting[] = [
  {
    id: 'currency',
    label: 'Display currency',
    value: 'ZMW',
    description: 'Currency shown in illustrative inventory and report values.',
  },
  {
    id: 'timezone',
    label: 'Display time zone',
    value: 'Africa/Lusaka',
    description: 'Time zone label for the interface preview.',
  },
  {
    id: 'report-page-size',
    label: 'Default report page size',
    value: '25',
    description: 'Default rows shown per report page in the demo.',
  },
  {
    id: 'valuation-display',
    label: 'Stock valuation display',
    value: 'Enabled (illustrative data)',
    description: 'Display valuation using the illustrative inventory dataset.',
  },
]

export const initialBackupHistory: BackupRecord[] = [
  {
    id: 'backup-demo-001',
    date: '2026-12-08T22:00:00.000Z',
    backupType: 'Scheduled database snapshot',
    initiatedBy: 'System',
    status: 'Completed',
    size: '—',
    reference: 'BKP-2026-1208-01',
  },
  {
    id: 'backup-demo-002',
    date: '2026-12-07T22:00:00.000Z',
    backupType: 'Scheduled database snapshot',
    initiatedBy: 'System',
    status: 'Completed',
    size: '—',
    reference: 'BKP-2026-1207-01',
  },
  {
    id: 'backup-demo-003',
    date: '2026-12-06T15:40:00.000Z',
    backupType: 'Manual database snapshot',
    initiatedBy: 'J. Phiri',
    status: 'Failed',
    size: '—',
    reference: 'BKP-2026-1206-02',
  },
]

export const roleDescriptions: Record<DemoRole, string> = {
  Stores: 'Stores handling and inventory control preview.',
  Procurement: 'Procurement request and supplier order preview.',
  Finance: 'Finance review and reporting preview.',
  'Department User': 'Department requisition and departmental reporting preview.',
  'System Administrator': 'Administration and permission management preview.',
}

export const adminRoleList = demoRoles
export const adminPermissionList = permissionCatalog
export const adminDefaultPermissionCount = (role: DemoRole) =>
  defaultRolePermissions[role].length
export const catalogCode = (kind: AdminCatalogKind, name: string) =>
  `${kind.slice(0, 3).toLocaleUpperCase()}-${slug(name).slice(0, 8).toLocaleUpperCase()}`
