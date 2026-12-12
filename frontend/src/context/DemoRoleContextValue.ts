import { createContext } from 'react'
import type {
  DemoPermission,
  DemoRole,
} from '../data/demoPermissions'

export type PermissionUpdateResult =
  | { ok: true }
  | { ok: false; error: string }

export interface DemoRoleContextValue {
  role: DemoRole
  setRole: (role: DemoRole) => void
  can: (permission: DemoPermission) => boolean
  canAccessPath: (pathname: string) => boolean
  permissionMatrix: Record<DemoRole, DemoPermission[]>
  updateRolePermission: (
    role: DemoRole,
    permission: DemoPermission,
    enabled: boolean,
  ) => PermissionUpdateResult
}

export const DemoRoleContext = createContext<DemoRoleContextValue | null>(null)
