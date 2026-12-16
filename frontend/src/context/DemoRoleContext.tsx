import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from './useAuth'
import {
  defaultRolePermissions,
  type DemoPermission,
  type DemoRole,
} from '../data/demoPermissions'
import { DemoRoleContext } from './DemoRoleContextValue'
import { usePermissions } from './usePermissions'

function copyDefaultPermissions(): Record<DemoRole, DemoPermission[]> {
  return {
    Stores: [...defaultRolePermissions.Stores],
    Procurement: [...defaultRolePermissions.Procurement],
    Finance: [...defaultRolePermissions.Finance],
    'Department User': [...defaultRolePermissions['Department User']],
    'System Administrator': [
      ...defaultRolePermissions['System Administrator'],
    ],
  }
}

export function DemoRoleProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { can, canAccessPath } = usePermissions()
  const role = useMemo(() => {
    const roleByCode: Record<string, DemoRole> = {
      stores: 'Stores',
      procurement: 'Procurement',
      finance: 'Finance',
      department_user: 'Department User',
      system_administrator: 'System Administrator',
    }
    const assignedRoles = new Set(
      user?.role_codes.map((roleCode) => roleByCode[roleCode]).filter(Boolean),
    )
    return (
      ([
        'System Administrator',
        'Stores',
        'Procurement',
        'Finance',
        'Department User',
      ] as const).find((assignedRole) => assignedRoles.has(assignedRole)) ??
      'Department User'
    )
  }, [user])
  const [permissionMatrix, setPermissionMatrix] =
    useState<Record<DemoRole, DemoPermission[]>>(copyDefaultPermissions)
  const updateRolePermission = useCallback(
    (
      targetRole: DemoRole,
      permission: DemoPermission,
      enabled: boolean,
    ) => {
      if (!user?.permissions.includes('permissions:manage')) {
        return {
          ok: false as const,
          error: 'Your account does not have permission to edit role permissions.',
        }
      }
      setPermissionMatrix((current) => {
        const existing = current[targetRole]
        const hasPermission = existing.includes(permission)
        if (hasPermission === enabled) return current
        return {
          ...current,
          [targetRole]: enabled
            ? [...existing, permission]
            : existing.filter((value) => value !== permission),
        }
      })
      return { ok: true as const }
    },
    [user],
  )
  const value = useMemo(
    () => ({
      role,
      can,
      canAccessPath,
      permissionMatrix,
      updateRolePermission,
    }),
    [role, can, canAccessPath, permissionMatrix, updateRolePermission],
  )

  return (
    <DemoRoleContext.Provider value={value}>
      {children}
    </DemoRoleContext.Provider>
  )
}
