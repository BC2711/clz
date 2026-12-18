import { useCallback, useMemo } from 'react'
import type { DemoPermission, ReportId } from '../data/demoPermissions'
import { reportIds } from '../data/demoPermissions'
import { useAuth } from './useAuth'

const demoPermissionMap: Readonly<Record<string, readonly string[]>> = {
  'inventory:view': ['inventory:read', 'inventory:search'],
  'inventory:manage': ['inventory:manage'],
  'requisitions:view': [
    'requisitions:read',
    'requisitions:read_approved',
    'requisitions:read_own',
  ],
  'requisitions:manage': ['requisitions:create'],
  'requisitions:approve': ['requisitions:review'],
  'stock:receive': ['goods_receiving:manage'],
  'stock:issue': ['stock_issues:post'],
  'stock:return': ['stock_returns:manage'],
  'stock:transfer': ['stock_transfers:manage'],
  'stocktake:manage': ['stocktakes:manage'],
  'stockAdjustment:manage': ['stock_adjustments:manage'],
  'lowStock:view': ['inventory:read', 'low_stock:read'],
  'lowStock:export': ['low_stock:read', 'stock_reports:read'],
  'quarantine:view': ['quarantine:manage', 'disposals:manage', 'disposals:approve'],
  'quarantine:identify': ['quarantine:manage'],
  'quarantine:transfer': ['quarantine:manage'],
  'quarantine:inspect': ['quarantine:manage'],
  'disposal:approve': ['disposals:approve'],
  'disposal:finalize': ['disposals:manage'],
  'purchaseRequests:view': [
    'purchase_requests:manage',
    'expenditure_requests:read',
    'expenditure_requests:review',
  ],
  'purchaseRequests:manage': ['purchase_requests:manage'],
  'purchaseRequests:financeReview': ['expenditure_requests:review'],
  'purchaseOrders:manage': ['purchase_orders:manage'],
  'suppliers:view': ['suppliers:read', 'suppliers:manage'],
  'reports:view': [
    'stock_reports:read',
    'audit_logs:read',
    'requisitions:read',
    'low_stock:read',
  ],
  'admin:users': ['users:manage'],
  'admin:departments': ['departments:manage'],
  'admin:roles': ['roles:manage'],
  'admin:permissions': ['permissions:manage'],
  'admin:stores': ['inventory:manage'],
  'admin:categories': ['inventory:manage'],
  'admin:units': ['inventory:manage'],
  'admin:binLocations': ['inventory:manage'],
  'admin:settings': ['settings:manage'],
  'admin:auditLogs': ['audit_logs:read'],
  'admin:backups': ['backups:manage'],
}

const reportPermissions: Record<ReportId, readonly string[]> = {
  'current-stock': ['stock_reports:read'],
  'departmental-stock': ['stock_reports:read'],
  'stock-movements': ['stock_reports:read'],
  'goods-received': ['stock_reports:read'],
  'stock-issuing': ['stock_reports:read'],
  'outstanding-requisitions': ['requisitions:read'],
  'requisition-decisions': ['requisitions:read'],
  'low-stock': ['stock_reports:read', 'low_stock:read'],
  'stocktake-variances': ['stock_reports:read'],
  'expired-damaged': ['stock_reports:read'],
  'disposal-records': ['stock_reports:read'],
  'user-activity': ['audit_logs:read'],
}

const reportWorkspacePermissions = [
  ...new Set(Object.values(reportPermissions).flat()),
]

const routePermissions: Record<string, readonly string[]> = {
  '/inventory': ['inventory:read', 'inventory:search'],
  '/categories': ['inventory:read', 'inventory:search', 'inventory:manage'],
  '/stores': ['inventory:read', 'inventory:search', 'inventory:manage'],
  '/bin-locations': ['inventory:read', 'inventory:search', 'inventory:manage'],
  '/units': ['inventory:read', 'inventory:search', 'inventory:manage'],
  '/goods-receiving': ['goods_receiving:manage'],
  '/requisitions': [
    'requisitions:read',
    'requisitions:read_approved',
    'requisitions:read_own',
    'requisitions:create',
  ],
  '/purchase-requests': [
    'purchase_requests:manage',
    'expenditure_requests:read',
    'expenditure_requests:review',
  ],
  '/procurement-approvals': ['requisitions:review'],
  '/stock-issuing': ['stock_issues:post'],
  '/stock-returns': ['stock_returns:manage'],
  '/stock-transfers': ['stock_transfers:manage'],
  '/low-stock': ['inventory:read', 'low_stock:read'],
  '/suppliers': ['suppliers:read', 'suppliers:manage'],
  '/purchase-orders': [
    'purchase_orders:read',
    'purchase_orders:manage',
    'purchase_orders:read_outstanding',
  ],
  '/quarantine-disposal': ['quarantine:manage', 'disposals:manage', 'disposals:approve'],
  '/users': ['users:manage'],
  '/departments': ['departments:manage'],
  '/roles': ['roles:manage'],
  '/permissions': ['permissions:manage'],
  '/audit-logs': ['audit_logs:read'],
  '/settings': ['settings:manage'],
  '/backups': ['backups:manage'],
}

function getDemoPermissionRequirements(permission: string): readonly string[] {
  if (permission === 'reports:view') {
    return reportWorkspacePermissions
  }
  if (permission.startsWith('reports:')) {
    const reportId = reportIds.find(
      (id) => id === permission.slice('reports:'.length),
    )
    return reportId ? reportPermissions[reportId] : []
  }
  return demoPermissionMap[permission] ?? []
}

export function getRoutePermissionRequirements(
  pathname: string,
): readonly string[] | null {
  const rawPath = pathname.split(/[?#]/, 1)[0]
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath
  if (path === '/') {
    return []
  }

  if (path === '/fuel' || path === '/fuel/') {
    return ['fuel:read', 'fuel:manage', 'fuel:request', 'fuel:review_requests', 'fuel:approve_corrections', 'fuel:stock_read', 'fuel:usage_reports_read']
  }
  if (path === '/fuel/requests') {
    return ['fuel:request', 'fuel:review_requests', 'fuel:manage']
  }
  if (path === '/fuel/approvals') return ['fuel:review_requests']
  if (path === '/fuel/reports') return ['fuel:read', 'fuel:manage', 'fuel:stock_read', 'fuel:usage_reports_read']
  if (path === '/fuel/adjustments' || path === '/fuel/reconciliations') {
    return ['fuel:read', 'fuel:manage', 'fuel:approve_corrections']
  }
  if (path === '/fuel/types' || path === '/fuel/vehicles' || path === '/fuel/boats') {
    return ['fuel:read', 'fuel:manage', 'fuel:request', 'fuel:review_requests']
  }
  if (path.startsWith('/fuel/')) return ['fuel:read', 'fuel:manage']

  if (path === '/reports') {
    return reportWorkspacePermissions
  }
  if (path.startsWith('/reports/')) {
    const reportId = path.split('/')[2]
    const knownReportId = reportIds.find((id) => id === reportId)
    return knownReportId ? reportPermissions[knownReportId] : []
  }
  if (path === '/purchase-requests/new') {
    return ['purchase_requests:manage']
  }
  if (path === '/purchase-orders/new') {
    return ['purchase_orders:manage']
  }
  if (path.startsWith('/purchase-requests/') && path.endsWith('/finance-review')) {
    return ['expenditure_requests:review']
  }
  if (path.startsWith('/purchase-requests/')) {
    return ['purchase_requests:manage', 'expenditure_requests:read', 'expenditure_requests:review']
  }
  if (path === '/stocktakes/new' || path.endsWith('/blind-count')) {
    return ['stocktakes:manage']
  }
  if (path.endsWith('/verify')) {
    return ['stocktakes:verify']
  }
  if (path.startsWith('/stocktakes/')) {
    return ['stocktakes:manage', 'stocktakes:verify']
  }
  if (path === '/stocktakes') {
    return ['stocktakes:manage', 'stocktakes:verify']
  }
  if (path === '/stock-adjustments/approvals') {
    return ['stock_adjustments:approve']
  }
  if (
    path === '/stock-adjustments/new' ||
    path === '/stock-adjustments/review'
  ) {
    return ['stock_adjustments:manage']
  }
  if (path.startsWith('/stock-adjustments')) {
    return ['stock_adjustments:manage', 'stock_adjustments:approve']
  }
  if (path === '/quarantine-disposal/new') {
    return ['quarantine:manage']
  }
  if (path === '/inventory/new' || (path.startsWith('/inventory/') && path.endsWith('/edit'))) {
    return ['inventory:manage']
  }

  const modulePath = Object.keys(routePermissions).find(
    (route) => path === route || path.startsWith(`${route}/`),
  )
  return modulePath ? routePermissions[modulePath] : null
}

export function hasPermission(
  userPermissions: ReadonlySet<string>,
  permission: string,
): boolean {
  return userPermissions.has(permission)
}

export function hasAnyPermission(
  userPermissions: ReadonlySet<string>,
  requiredPermissions: readonly string[],
): boolean {
  return requiredPermissions.some((permission) => userPermissions.has(permission))
}

export function usePermissions() {
  const { user } = useAuth()
  const permissionSet = useMemo(
    () => new Set(user?.permissions ?? []),
    [user?.permissions],
  )
  const checkPermission = useCallback(
    (permission: string) => hasPermission(permissionSet, permission),
    [permissionSet],
  )
  const checkAnyPermission = useCallback(
    (requiredPermissions: readonly string[]) =>
      hasAnyPermission(permissionSet, requiredPermissions),
    [permissionSet],
  )
  const can = useCallback(
    (permission: DemoPermission | string) => {
      if (checkPermission(permission)) {
        return true
      }
      const requirements = getDemoPermissionRequirements(permission)
      return checkAnyPermission(requirements)
    },
    [checkPermission, checkAnyPermission],
  )
  const canAccessPath = useCallback(
    (pathname: string) => {
      const requirements = getRoutePermissionRequirements(pathname)
      return (
        requirements !== null &&
        (requirements.length === 0 || checkAnyPermission(requirements))
      )
    },
    [checkAnyPermission],
  )

  return {
    permissions: user?.permissions ?? [],
    hasPermission: checkPermission,
    hasAnyPermission: checkAnyPermission,
    can,
    canAccessPath,
  }
}
