import { apiRequest } from './client'

export interface NotificationRecord {
  id: string
  title: string
  message: string
  notification_type: string
  created_at: string
  read_at: string | null
  payload: Record<string, unknown> | null
}

export interface NotificationPage {
  items: NotificationRecord[]
  offset: number
  limit: number
  total: number
  unread_count: number
}

export function getNotifications(signal?: AbortSignal): Promise<NotificationPage> {
  return apiRequest({
    method: 'GET',
    url: '/notifications',
    params: { offset: 0, limit: 50 },
    signal,
  })
}

export function markNotificationRead(
  notificationId: string,
): Promise<{ id: string; read_at: string }> {
  return apiRequest({
    method: 'PATCH',
    url: `/notifications/${encodeURIComponent(notificationId)}/read`,
  })
}
