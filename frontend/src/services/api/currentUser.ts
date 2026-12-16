import { apiRequest } from './client'

export interface CurrentUser {
  id: string
  username: string
  email: string | null
  display_name: string
  is_active: boolean
  role_codes: string[]
  permissions: string[]
  department_ids: string[]
}

export function getCurrentUser(): Promise<CurrentUser> {
  return apiRequest<CurrentUser>({
    method: 'GET',
    url: '/auth/me',
  })
}
