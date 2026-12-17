import { apiRequest } from './client'

export interface ApiHealth {
  status: string
  service: string
  database: 'available'
}

export function getApiHealth(signal?: AbortSignal): Promise<ApiHealth> {
  return apiRequest<ApiHealth>({
    method: 'GET',
    url: '/health/ready',
    signal,
  })
}
