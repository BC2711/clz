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
  is_builtin: boolean
}

export interface CreateAdminRolePayload {
  code: string
  name: string
  description: string | null
}

export interface UpdateAdminRolePayload {
  name?: string
  description?: string | null
  is_active?: boolean
}

export interface CreateAdminPermissionPayload {
  code: string
  description: string | null
}

export function getAdminRoles(signal?: AbortSignal): Promise<AdminRoleRecord[]> {
  return apiRequest<AdminRoleRecord[]>({
    method: 'GET',
    url: '/admin/roles',
    signal,
  })
}

export function createAdminRole(
  payload: CreateAdminRolePayload,
): Promise<AdminRoleRecord> {
  return apiRequest<AdminRoleRecord>({
    method: 'POST',
    url: '/admin/roles',
    data: payload,
  })
}

export function updateAdminRole(
  id: string,
  payload: UpdateAdminRolePayload,
): Promise<{ status: string }> {
  return apiRequest<{ status: string }>({
    method: 'PATCH',
    url: `/admin/roles/${id}`,
    data: payload,
  })
}

export function replaceAdminRolePermissions(
  id: string,
  permissionCodes: string[],
): Promise<{ status: string }> {
  return apiRequest<{ status: string }>({
    method: 'PUT',
    url: `/admin/roles/${id}/permissions`,
    data: { permission_codes: permissionCodes },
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

export function createAdminPermission(
  payload: CreateAdminPermissionPayload,
): Promise<AdminPermissionRecord> {
  return apiRequest<AdminPermissionRecord>({
    method: 'POST',
    url: '/admin/permissions',
    data: payload,
  })
}

export function updateAdminPermission(
  code: string,
  description: string | null,
): Promise<{ status: string }> {
  return apiRequest<{ status: string }>({
    method: 'PATCH',
    url: `/admin/permissions/${encodeURIComponent(code)}`,
    data: { description },
  })
}

export function deleteAdminPermission(code: string): Promise<{ status: string }> {
  return apiRequest<{ status: string }>({
    method: 'DELETE',
    url: `/admin/permissions/${encodeURIComponent(code)}`,
  })
}
