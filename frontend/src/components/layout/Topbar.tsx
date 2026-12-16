import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiConnectionStatus } from './ApiConnectionStatus'
import {
  Bell,
  ChevronDown,
  CircleUserRound,
  KeyRound,
  LogOut,
  Menu,
  PackageOpen,
} from 'lucide-react'
import { useAuth } from '../../context/useAuth'
import { changePassword } from '../../services/api/login'
import { getNotifications, markNotificationRead } from '../../services/api/notifications'

type TopbarProps = {
  onMenuClick: () => void
}

export function Topbar({ onMenuClick }: TopbarProps) {
  const { user, logout } = useAuth()
  const queryClient = useQueryClient()
  const [openPanel, setOpenPanel] = useState<'notifications' | 'profile' | null>(
    null,
  )
  const [passwordFormOpen, setPasswordFormOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordNotice, setPasswordNotice] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const displayName = user?.display_name ?? 'Signed-out user'
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'U'
  const roleNames: Record<string, string> = {
    stores: 'Stores',
    procurement: 'Procurement',
    finance: 'Finance',
    department_user: 'Department User',
    system_administrator: 'System Administrator',
  }
  const roles =
    user?.role_codes.map((roleCode) => roleNames[roleCode] ?? roleCode).join(', ') ||
    'No roles assigned'
  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) => getNotifications(signal),
    enabled: Boolean(user),
    refetchInterval: 60_000,
  })
  const markReadMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: (result) => {
      queryClient.setQueryData(
        ['notifications'],
        (current: Awaited<ReturnType<typeof getNotifications>> | undefined) =>
          current
            ? {
                ...current,
                items: current.items.map((item) =>
                  item.id === result.id ? { ...item, read_at: result.read_at } : item,
                ),
                unread_count: Math.max(
                  0,
                  current.unread_count -
                    (current.items.some((item) => item.id === result.id && item.read_at === null)
                      ? 1
                      : 0),
                ),
            }
            : current,
      )
    },
  })
  const passwordMutation = useMutation({
    mutationFn: () => changePassword(currentPassword, newPassword),
    onSuccess: () => {
      setCurrentPassword('')
      setNewPassword('')
      setPasswordConfirmation('')
      setPasswordError('')
      setPasswordNotice('Password changed successfully.')
      setPasswordFormOpen(false)
    },
    onError: (cause: Error) => {
      setPasswordError(cause.message)
      setPasswordNotice('')
    },
  })
  const notifications = notificationsQuery.data?.items ?? []
  const unreadCount = notificationsQuery.data?.unread_count ?? 0

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) {
        setOpenPanel(null)
      }
    }

    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [])

  const togglePanel = (panel: 'notifications' | 'profile') => {
    setOpenPanel((current) => (current === panel ? null : panel))
  }

  return (
    <header className="topbar">
      <button
        className="icon-button topbar__mobile-menu"
        type="button"
        onClick={onMenuClick}
        aria-label="Open navigation"
      >
        <Menu size={20} />
      </button>

      <div className="topbar__context">
        <span className="topbar__context-title">CLZ Stores</span>
        <span className="topbar__context-divider">/</span>
        <span className="topbar__context-caption">Workspace</span>
      </div>

      <div className="topbar__actions" ref={panelRef}>
        <ApiConnectionStatus />
        <div className="topbar__popover-wrap">
          <button
            className={`icon-button topbar__notification${openPanel === 'notifications' ? ' icon-button--selected' : ''}`}
            type="button"
            onClick={() => togglePanel('notifications')}
            aria-expanded={openPanel === 'notifications'}
            aria-label={`Show notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
          >
            <Bell size={19} />
            {unreadCount > 0 && <span className="notification-dot" />}
          </button>
          {openPanel === 'notifications' && (
            <div className="topbar-popover notifications-popover">
              <div className="popover-heading">
                <div>
                  <h2>Notifications</h2>
                  <p>{unreadCount} unread · saved in CLZ</p>
                </div>
                {unreadCount > 0 && <span className="notification-count">{unreadCount}</span>}
              </div>
              {notificationsQuery.isPending ? (
                <p className="notification-empty">Loading notifications…</p>
              ) : notificationsQuery.error ? (
                <p className="notification-empty" role="alert">
                  {notificationsQuery.error instanceof Error
                    ? notificationsQuery.error.message
                    : 'Notifications could not be loaded.'}
                </p>
              ) : notifications.length ? notifications.map((notification) => (
                <div className="notification-row" key={notification.id}>
                  <span className={`notification-row__icon${notification.notification_type === 'inventory.low_stock' ? ' notification-row__icon--amber' : ''}`}>
                    {notification.notification_type === 'inventory.low_stock' ? <PackageOpen size={17} /> : <CircleUserRound size={17} />}
                  </span>
                  <div>
                    <strong>{notification.title}</strong>
                    <p>{notification.message}</p>
                    <span>{new Date(notification.created_at).toLocaleString()}</span>
                    <span className={`notification-status${notification.read_at === null ? ' notification-status--unread' : ''}`}>
                      {notification.read_at === null ? 'Unread' : 'Read'}
                    </span>
                    {notification.read_at === null && (
                      <button
                        type="button"
                        className="notification-mark-read"
                        disabled={markReadMutation.isPending}
                        onClick={() => markReadMutation.mutate(notification.id)}
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                </div>
              )) : <p className="notification-empty">No notifications to display.</p>}
              {markReadMutation.error && (
                <p className="notification-empty" role="alert">
                  {markReadMutation.error instanceof Error
                    ? markReadMutation.error.message
                    : 'The notification could not be marked read.'}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="topbar__popover-wrap">
          <button
            className="profile-button"
            type="button"
            onClick={() => togglePanel('profile')}
            aria-expanded={openPanel === 'profile'}
            aria-label="Open user profile menu"
          >
            <span className="avatar">{initials}</span>
            <span className="profile-button__details">
              <strong>{displayName}</strong>
              <small>{roles}</small>
            </span>
            <ChevronDown size={16} className="profile-button__chevron" />
          </button>
          {openPanel === 'profile' && (
            <div className="topbar-popover profile-popover">
              <div className="profile-popover__identity">
                <span className="avatar avatar--large">{initials}</span>
                <div>
                  <strong>{displayName}</strong>
                  <span>{user?.email ?? user?.username}</span>
                </div>
              </div>
              <button
                className="profile-popover__logout"
                type="button"
                onClick={() => {
                  setPasswordFormOpen((open) => !open)
                  setPasswordError('')
                  setPasswordNotice('')
                }}
              >
                <KeyRound size={15} aria-hidden="true" />
                Change password
              </button>
              {passwordNotice && <p className="workflow-success" role="status">{passwordNotice}</p>}
              {passwordFormOpen && (
                <form
                  className="profile-password-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    setPasswordError('')
                    setPasswordNotice('')
                    if (newPassword !== passwordConfirmation) {
                      setPasswordError('New password entries do not match.')
                      return
                    }
                    passwordMutation.mutate()
                  }}
                >
                  {passwordError && <p className="workflow-error" role="alert">{passwordError}</p>}
                  <label>
                    <span>Current password</span>
                    <input type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
                  </label>
                  <label>
                    <span>New password (12+ characters)</span>
                    <input type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                  </label>
                  <label>
                    <span>Confirm new password</span>
                    <input type="password" autoComplete="new-password" minLength={12} required value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} />
                  </label>
                  <button className="inventory-button inventory-button--primary" type="submit" disabled={passwordMutation.isPending}>
                    {passwordMutation.isPending ? 'Changing…' : 'Update password'}
                  </button>
                </form>
              )}
              <button
                className="profile-popover__logout"
                type="button"
                onClick={() => {
                  setOpenPanel(null)
                  logout()
                }}
              >
                <LogOut size={15} aria-hidden="true" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
