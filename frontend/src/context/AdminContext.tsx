import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  initialAdminAuditEvents,
  initialAdminCatalogs,
  initialAdminUsers,
  initialBackupHistory,
  initialSystemSettings,
  type AdminAuditEvent,
  type AdminCatalogKind,
  type AdminCatalogRecord,
  type AdminUser,
} from '../data/mockAdministration'
import type { DemoPermission, DemoRole } from '../data/demoPermissions'
import { hasDemoPermission } from '../data/demoPermissions'
import { useDemoRole } from './useDemoRole'
import { AdminContext, type AdminActionResult } from './AdminContextValue'

let nextAdminAuditId = 4
let nextAdminUserId = 6
let nextAdminRecordId = 1

function now(): string {
  return new Date().toISOString()
}

function emailIsValid(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

export function AdminProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState(initialAdminUsers)
  const [catalogs, setCatalogs] = useState(initialAdminCatalogs)
  const [settings, setSettings] = useState(initialSystemSettings)
  const [auditLogs, setAuditLogs] = useState(initialAdminAuditEvents)
  const { role, can, permissionMatrix, updateRolePermission: setDemoPermission } =
    useDemoRole()

  const log = useCallback(
    (
      action: string,
      entity: string,
      reference: string,
      outcome: AdminAuditEvent['outcome'] = 'Success',
    ) => {
      const event: AdminAuditEvent = {
        id: `audit-demo-${String(nextAdminAuditId++).padStart(3, '0')}`,
        date: now(),
        actor: 'Jordan Demo',
        role,
        action,
        entity,
        reference,
        outcome,
      }
      setAuditLogs((current) => [event, ...current])
    },
    [role],
  )

  const saveUser = useCallback(
    (input: Omit<AdminUser, 'id'> & { id?: string }): AdminActionResult => {
      if (!can('admin:users')) {
        return { ok: false, error: 'System Administrator permission is required to manage users.' }
      }
      const name = input.name.trim()
      const email = input.email.trim().toLocaleLowerCase()
      if (!name || !input.department.trim() || !emailIsValid(email)) {
        return { ok: false, error: 'Enter a name, valid email address, and department.' }
      }
      const duplicate = users.some(
        (user) =>
          user.email.toLocaleLowerCase() === email && user.id !== input.id,
      )
      if (duplicate) return { ok: false, error: 'A demo user already uses this email.' }

      const user: AdminUser = {
        ...input,
        id: input.id ?? `user-demo-${String(nextAdminUserId++).padStart(3, '0')}`,
        name,
        email,
        department: input.department.trim(),
      }
      setUsers((current) =>
        input.id
          ? current.map((entry) => (entry.id === input.id ? user : entry))
          : [user, ...current],
      )
      log(input.id ? 'Updated' : 'Created', 'User', `${user.name} · ${user.role}`)
      return { ok: true }
    },
    [can, users, log],
  )

  const toggleUser = useCallback(
    (id: string): AdminActionResult => {
      if (!can('admin:users')) {
        return { ok: false, error: 'System Administrator permission is required to manage users.' }
      }
      const user = users.find((entry) => entry.id === id)
      if (!user) return { ok: false, error: 'Demo user not found.' }
      setUsers((current) =>
        current.map((entry) =>
          entry.id === id ? { ...entry, active: !entry.active } : entry,
        ),
      )
      log(user.active ? 'Deactivated' : 'Activated', 'User', user.email)
      return { ok: true }
    },
    [can, users, log],
  )

  const saveCatalogRecord = useCallback(
    (
      kind: AdminCatalogKind,
      input: Omit<AdminCatalogRecord, 'id'> & { id?: string },
    ): AdminActionResult => {
      const permissionByKind: Record<AdminCatalogKind, DemoPermission> = {
        departments: 'admin:departments',
        stores: 'admin:stores',
        categories: 'admin:categories',
        units: 'admin:units',
        binLocations: 'admin:binLocations',
      }
      if (!can(permissionByKind[kind])) {
        return { ok: false, error: 'System Administrator permission is required to manage this register.' }
      }
      const code = input.code.trim().toLocaleUpperCase()
      const name = input.name.trim()
      if (!code || !name) {
        return { ok: false, error: 'Enter both a code and a name.' }
      }
      const duplicate = catalogs[kind].some(
        (record) =>
          (record.code.toLocaleLowerCase() === code.toLocaleLowerCase() ||
            record.name.toLocaleLowerCase() === name.toLocaleLowerCase()) &&
          record.id !== input.id,
      )
      if (duplicate) {
        return { ok: false, error: 'A record with the same code or name already exists.' }
      }
      const record: AdminCatalogRecord = {
        ...input,
        id: input.id ?? `admin-${kind}-${nextAdminRecordId++}`,
        code,
        name,
        description: input.description.trim(),
      }
      setCatalogs((current) => ({
        ...current,
        [kind]: input.id
          ? current[kind].map((entry) => (entry.id === input.id ? record : entry))
          : [record, ...current[kind]],
      }))
      log(input.id ? 'Updated' : 'Created', kind, `${record.code} · ${record.name}`)
      return { ok: true }
    },
    [can, catalogs, log],
  )

  const saveSystemSetting = useCallback(
    (id: string, value: string): AdminActionResult => {
      if (!can('admin:settings')) {
        return { ok: false, error: 'System Administrator permission is required to change settings.' }
      }
      const setting = settings.find((entry) => entry.id === id)
      if (!setting) return { ok: false, error: 'System setting not found.' }
      if (!value.trim()) return { ok: false, error: 'A setting value is required.' }
      setSettings((current) =>
        current.map((entry) =>
          entry.id === id ? { ...entry, value: value.trim() } : entry,
        ),
      )
      log('Updated', 'System setting', `${setting.label}: ${value.trim()}`)
      return { ok: true }
    },
    [can, settings, log],
  )

  const updateRolePermission = useCallback(
    (
      targetRole: DemoRole,
      permission: DemoPermission,
      enabled: boolean,
    ): AdminActionResult => {
      if (!can('admin:permissions')) {
        return { ok: false, error: 'System Administrator permission is required to manage permissions.' }
      }
      const current = hasDemoPermission(
        targetRole,
        permission,
        permissionMatrix,
      )
      if (current === enabled) return { ok: true }
      const result = setDemoPermission(targetRole, permission, enabled)
      if (!result.ok) return result
      log(enabled ? 'Granted' : 'Revoked', 'Role permission', `${targetRole} · ${permission}`)
      return { ok: true }
    },
    [can, permissionMatrix, setDemoPermission, log],
  )

  const value = useMemo(
    () => ({
      users,
      catalogs,
      settings,
      auditLogs,
      backups: initialBackupHistory,
      saveUser,
      toggleUser,
      saveCatalogRecord,
      saveSystemSetting,
      updateRolePermission,
    }),
    [
      users,
      catalogs,
      settings,
      auditLogs,
      saveUser,
      toggleUser,
      saveCatalogRecord,
      saveSystemSetting,
      updateRolePermission,
    ],
  )

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
}
