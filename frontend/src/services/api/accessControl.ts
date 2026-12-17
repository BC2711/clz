import { apiRequest } from './client'

export interface AdminRoleRecord {
  id: string
  code: string
  name: string
  description: string | null
  is_active: boolean
  permission_codes: string[]
}

export interface AdminPermissionRecord {
  code: string
  description: string | null
  role_codes: string[]
}

export function getAdminRoles(signal?: AbortSignal): Promise<AdminRoleRecord[]> {
  return apiRequest<AdminRoleRecord[]>({
    method: 'GET',
    url: '/admin/roles',
    signal,
  })
}

export function getAdminPermissions(
  signal?: AbortSignal,
): Promise<AdminPermissionRecord[]> {
  return apiRequest<AdminPermissionRecord[]>({
    method: 'GET',
    url: '/admin/permissions',
    signal,
  })
}
