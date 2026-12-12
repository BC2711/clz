import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  canAccessDemoPath,
  defaultRolePermissions,
  hasDemoPermission,
  type DemoPermission,
  type DemoRole,
} from '../data/demoPermissions'
import { DemoRoleContext } from './DemoRoleContextValue'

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
  const [role, setRole] = useState<DemoRole>('System Administrator')
  const [permissionMatrix, setPermissionMatrix] =
    useState<Record<DemoRole, DemoPermission[]>>(copyDefaultPermissions)
  const updateRolePermission = useCallback(
    (
      targetRole: DemoRole,
      permission: DemoPermission,
      enabled: boolean,
    ) => {
      if (role !== 'System Administrator') {
        return {
          ok: false as const,
          error: 'Switch to the System Administrator demo role to edit permissions.',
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
    [role],
  )
  const canAccessPath = useCallback(
    (pathname: string) => canAccessDemoPath(role, pathname, permissionMatrix),
    [role, permissionMatrix],
  )
  const value = useMemo(
    () => ({
      role,
      setRole,
      can: (permission: DemoPermission) =>
        hasDemoPermission(role, permission, permissionMatrix),
      canAccessPath,
      permissionMatrix,
      updateRolePermission,
    }),
    [role, permissionMatrix, canAccessPath, updateRolePermission],
  )

  return (
    <DemoRoleContext.Provider value={value}>
      {children}
    </DemoRoleContext.Provider>
  )
}
