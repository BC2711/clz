export const demoRoles = [
  'Stores',
  'Procurement',
  'Finance',
  'Department User',
  'System Administrator',
] as const

export type DemoRole = (typeof demoRoles)[number]

export function isDemoRole(value: string): value is DemoRole {
  return demoRoles.some((role) => role === value)
}

export const reportIds = [
  'current-stock',
  'departmental-stock',
  'stock-movements',
  'goods-received',
  'stock-issuing',
  'outstanding-requisitions',
  'requisition-decisions',
  'low-stock',
  'stocktake-variances',
  'expired-damaged',
  'disposal-records',
  'user-activity',
] as const

export type ReportId = (typeof reportIds)[number]

export const permissionCatalog = [
  { permission: 'inventory:view', label: 'View inventory', group: 'Inventory' },
  { permission: 'inventory:manage', label: 'Manage inventory items', group: 'Inventory' },
  { permission: 'requisitions:view', label: 'View requisitions', group: 'Inventory' },
  { permission: 'requisitions:manage', label: 'Create requisitions', group: 'Inventory' },
  { permission: 'requisitions:approve', label: 'Approve requisitions', group: 'Inventory' },
  { permission: 'stock:receive', label: 'Manage goods receiving', group: 'Inventory' },
  { permission: 'stock:issue', label: 'Issue stock', group: 'Inventory' },
  { permission: 'stock:return', label: 'Manage stock returns', group: 'Inventory' },
  { permission: 'stock:transfer', label: 'Manage stock transfers', group: 'Inventory' },
  { permission: 'stocktake:manage', label: 'Manage stocktakes', group: 'Inventory' },
  { permission: 'stockAdjustment:manage', label: 'Manage stock adjustments', group: 'Inventory' },
  { permission: 'lowStock:view', label: 'View low-stock report', group: 'Inventory' },
  { permission: 'lowStock:export', label: 'Export low-stock report', group: 'Inventory' },
  { permission: 'quarantine:view', label: 'View quarantine records', group: 'Inventory' },
  { permission: 'quarantine:identify', label: 'Identify stock for quarantine', group: 'Inventory' },
  { permission: 'quarantine:transfer', label: 'Transfer stock to quarantine', group: 'Inventory' },
  { permission: 'quarantine:inspect', label: 'Inspect quarantined stock', group: 'Inventory' },
  { permission: 'disposal:approve', label: 'Authorize disposal', group: 'Inventory' },
  { permission: 'disposal:finalize', label: 'Record final disposal update', group: 'Inventory' },
  { permission: 'purchaseRequests:view', label: 'View purchase requests', group: 'Procurement' },
  { permission: 'purchaseRequests:manage', label: 'Manage purchase requests', group: 'Procurement' },
  { permission: 'purchaseRequests:financeReview', label: 'Review purchase requests (Finance)', group: 'Procurement' },
  { permission: 'purchaseOrders:manage', label: 'Manage purchase orders', group: 'Procurement' },
  { permission: 'suppliers:view', label: 'View suppliers', group: 'Procurement' },
  ...reportIds.map((id) => ({
    permission: `reports:${id}` as const,
    label: `View ${id.replaceAll('-', ' ')} report`,
    group: 'Reports',
  })),
  { permission: 'reports:view', label: 'Open reports workspace', group: 'Reports' },
  { permission: 'admin:users', label: 'Manage users', group: 'Administration' },
  { permission: 'admin:departments', label: 'Manage departments', group: 'Administration' },
  { permission: 'admin:roles', label: 'Manage roles', group: 'Administration' },
  { permission: 'admin:permissions', label: 'Manage permissions', group: 'Administration' },
  { permission: 'admin:stores', label: 'Manage stores', group: 'Administration' },
  { permission: 'admin:categories', label: 'Manage categories', group: 'Administration' },
  { permission: 'admin:units', label: 'Manage units', group: 'Administration' },
  { permission: 'admin:binLocations', label: 'Manage bin locations', group: 'Administration' },
  { permission: 'admin:settings', label: 'Manage system settings', group: 'Administration' },
  { permission: 'admin:auditLogs', label: 'View audit logs', group: 'Administration' },
  { permission: 'admin:backups', label: 'View backup history', group: 'Administration' },
] as const

export type DemoPermission =
  | (typeof permissionCatalog)[number]['permission']
  | 'reports:view'
  | 'disposal:approve'
  | 'disposal:finalize'

const allPermissions: DemoPermission[] = [
  ...permissionCatalog.map((entry) => entry.permission),
  'reports:view',
  'disposal:approve',
  'disposal:finalize',
]

const reportPermission = (id: ReportId): DemoPermission => `reports:${id}`

export const defaultRolePermissions: Record<DemoRole, DemoPermission[]> = {
  Stores: [
    'inventory:view',
    'stock:receive',
    'stock:issue',
    'stock:return',
    'stock:transfer',
    'stocktake:manage',
    'stockAdjustment:manage',
    'lowStock:view',
    'lowStock:export',
    'quarantine:view',
    'quarantine:identify',
    'quarantine:transfer',
    'quarantine:inspect',
    'reports:view',
    reportPermission('current-stock'),
    reportPermission('departmental-stock'),
    reportPermission('stock-movements'),
    reportPermission('goods-received'),
    reportPermission('stock-issuing'),
    reportPermission('low-stock'),
    reportPermission('stocktake-variances'),
    reportPermission('expired-damaged'),
    reportPermission('disposal-records'),
  ],
  Procurement: [
    'inventory:view',
    'requisitions:view',
    'requisitions:approve',
    'purchaseRequests:view',
    'purchaseRequests:manage',
    'purchaseOrders:manage',
    'suppliers:view',
    'reports:view',
    reportPermission('current-stock'),
    reportPermission('outstanding-requisitions'),
    reportPermission('requisition-decisions'),
  ],
  Finance: [
    'purchaseRequests:view',
    'purchaseRequests:financeReview',
    'reports:view',
    reportPermission('departmental-stock'),
    reportPermission('requisition-decisions'),
    reportPermission('user-activity'),
  ],
  'Department User': [
    'requisitions:view',
    'requisitions:manage',
    'reports:view',
    reportPermission('departmental-stock'),
    reportPermission('outstanding-requisitions'),
    reportPermission('requisition-decisions'),
  ],
  'System Administrator': allPermissions,
}

export function hasDemoPermission(
  role: DemoRole,
  permission: DemoPermission,
  matrix: Record<DemoRole, readonly DemoPermission[]> = defaultRolePermissions,
): boolean {
  return matrix[role].includes(permission)
}

const adminPathPermissions: Record<string, DemoPermission> = {
  '/users': 'admin:users',
  '/departments': 'admin:departments',
  '/roles': 'admin:roles',
  '/permissions': 'admin:permissions',
  '/stores': 'admin:stores',
  '/categories': 'admin:categories',
  '/units': 'admin:units',
  '/bin-locations': 'admin:binLocations',
  '/settings': 'admin:settings',
  '/audit-logs': 'admin:auditLogs',
  '/backups': 'admin:backups',
}

const pathPermissions: Record<string, DemoPermission> = {
  '/inventory': 'inventory:view',
  '/requisitions': 'requisitions:view',
  '/procurement-approvals': 'requisitions:approve',
  '/goods-receiving': 'stock:receive',
  '/stock-issuing': 'stock:issue',
  '/stock-returns': 'stock:return',
  '/stock-transfers': 'stock:transfer',
  '/stocktakes': 'stocktake:manage',
  '/stock-adjustments': 'stockAdjustment:manage',
  '/low-stock': 'lowStock:view',
  '/purchase-requests': 'purchaseRequests:view',
  '/purchase-orders': 'purchaseOrders:manage',
  '/suppliers': 'suppliers:view',
  '/quarantine-disposal': 'quarantine:view',
}

function requiredPermission(pathname: string): DemoPermission | undefined {
  if (pathname === '/') return undefined

  if (pathname === '/reports') return 'reports:view'
  if (pathname.startsWith('/reports/')) {
    const reportId = pathname.slice('/reports/'.length).split('/')[0]
    if (reportIds.some((id) => id === reportId)) {
      return `reports:${reportId}` as DemoPermission
    }
    return 'reports:view'
  }

  if (
    pathname.startsWith('/purchase-requests/') &&
    pathname.endsWith('/finance-review')
  ) {
    return 'purchaseRequests:financeReview'
  }
  if (pathname === '/purchase-requests/new') {
    return 'purchaseRequests:manage'
  }
  if (pathname.startsWith('/purchase-requests/')) {
    return 'purchaseRequests:view'
  }

  if (pathname === '/quarantine-disposal/new') {
    return 'quarantine:identify'
  }
  if (pathname.startsWith('/quarantine-disposal/')) {
    return 'quarantine:view'
  }

  if (
    pathname === '/inventory/new' ||
    (pathname.startsWith('/inventory/') && pathname.endsWith('/edit'))
  ) {
    return 'inventory:manage'
  }

  const adminPath = Object.keys(adminPathPermissions).find(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  )
  if (adminPath) return adminPathPermissions[adminPath]

  const modulePath = Object.keys(pathPermissions).find(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  )
  return modulePath ? pathPermissions[modulePath] : undefined
}

export function canAccessDemoPath(
  role: DemoRole,
  pathname: string,
  matrix: Record<DemoRole, readonly DemoPermission[]> = defaultRolePermissions,
): boolean {
  const permission = requiredPermission(pathname)
  return permission ? hasDemoPermission(role, permission, matrix) : true
}
