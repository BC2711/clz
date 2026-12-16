import { apiRequest } from './client'

export interface LoginResponse {
  access_token: string
  token_type: 'bearer'
  expires_at: string
}

export function login(username: string, password: string): Promise<LoginResponse> {
  return apiRequest<LoginResponse>({
    method: 'POST',
    url: '/auth/login',
    data: { username, password },
  })
}

export function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ status: string }> {
  return apiRequest({
    method: 'POST',
    url: '/auth/change-password',
    data: {
      current_password: currentPassword,
      new_password: newPassword,
    },
  })
}
