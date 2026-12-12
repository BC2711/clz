import { createContext } from 'react'
import type {
  AdminAuditEvent,
  AdminCatalogKind,
  AdminCatalogRecord,
  AdminUser,
  BackupRecord,
  SystemSetting,
} from '../data/mockAdministration'
import type { DemoPermission, DemoRole } from '../data/demoPermissions'

export type AdminActionResult =
  | { ok: true }
  | { ok: false; error: string }

export interface AdminContextValue {
  users: AdminUser[]
  catalogs: Record<AdminCatalogKind, AdminCatalogRecord[]>
  settings: SystemSetting[]
  auditLogs: AdminAuditEvent[]
  backups: BackupRecord[]
  saveUser: (input: Omit<AdminUser, 'id'> & { id?: string }) => AdminActionResult
  toggleUser: (id: string) => AdminActionResult
  saveCatalogRecord: (
    kind: AdminCatalogKind,
    input: Omit<AdminCatalogRecord, 'id'> & { id?: string },
  ) => AdminActionResult
  saveSystemSetting: (id: string, value: string) => AdminActionResult
  updateRolePermission: (
    role: DemoRole,
    permission: DemoPermission,
    enabled: boolean,
  ) => AdminActionResult
}

export const AdminContext = createContext<AdminContextValue | null>(null)
