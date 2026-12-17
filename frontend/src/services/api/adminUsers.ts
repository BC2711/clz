import { apiRequest } from './client'

export interface AdminUserRecord {
  id: string
  username: string
  email: string | null
  display_name: string
  is_active: boolean
  role_codes: string[]
}

interface ActionResponse {
  status: string
}

export interface CreateAdminUserPayload {
  username: string
  email: string | null
  display_name: string
  password: string
  role_codes: string[]
  department_ids: string[]
}

async function getAllPages(signal?: AbortSignal): Promise<AdminUserRecord[]> {
  const users: AdminUserRecord[] = []
  const limit = 100
  let offset = 0

  while (true) {
    const page = await apiRequest<AdminUserRecord[]>({
      method: 'GET',
      url: '/admin/users',
      params: { offset, limit },
      signal,
    })
    users.push(...page)
    if (page.length < limit) return users
    offset += page.length
  }
}

export function getAllAdminUsers(signal?: AbortSignal): Promise<AdminUserRecord[]> {
  return getAllPages(signal)
}

export function createAdminUser(
  payload: CreateAdminUserPayload,
): Promise<AdminUserRecord> {
  return apiRequest({
    method: 'POST',
    url: '/admin/users',
    data: payload,
  })
}

export function replaceAdminUserRoles(
  userId: string,
  roleCodes: string[],
): Promise<ActionResponse> {
  return apiRequest({
    method: 'PUT',
    url: `/admin/users/${encodeURIComponent(userId)}/roles`,
    data: { role_codes: roleCodes },
  })
}

export function replaceAdminUserDepartments(
  userId: string,
  departmentIds: string[],
): Promise<ActionResponse> {
  return apiRequest({
    method: 'PUT',
    url: `/admin/users/${encodeURIComponent(userId)}/departments`,
    data: { department_ids: departmentIds },
  })
}

export function resetAdminUserPassword(
  userId: string,
  newPassword: string,
): Promise<ActionResponse> {
  return apiRequest({
    method: 'POST',
    url: `/admin/users/${encodeURIComponent(userId)}/password-reset`,
    data: { new_password: newPassword },
  })
}

export function setAdminUserActivation(
  userId: string,
  isActive: boolean,
): Promise<ActionResponse> {
  return apiRequest({
    method: 'PATCH',
    url: `/admin/users/${encodeURIComponent(userId)}/activation`,
    data: { is_active: isActive },
  })
}
