import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  ChevronDown,
  CircleUserRound,
  Menu,
  PackageOpen,
} from 'lucide-react'
import { useDemoRole } from '../../context/useDemoRole'
import { demoRoles, isDemoRole } from '../../data/demoPermissions'

type TopbarProps = {
  onMenuClick: () => void
}

export function Topbar({ onMenuClick }: TopbarProps) {
  const { role, setRole } = useDemoRole()
  const [openPanel, setOpenPanel] = useState<'notifications' | 'profile' | null>(
    null,
  )
  const panelRef = useRef<HTMLDivElement>(null)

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
        <div className="topbar__popover-wrap">
          <button
            className={`icon-button topbar__notification${openPanel === 'notifications' ? ' icon-button--selected' : ''}`}
            type="button"
            onClick={() => togglePanel('notifications')}
            aria-label="Show notifications"
            aria-expanded={openPanel === 'notifications'}
          >
            <Bell size={19} />
            <span className="notification-dot" />
          </button>
          {openPanel === 'notifications' && (
            <div className="topbar-popover notifications-popover">
              <div className="popover-heading">
                <div>
                  <h2>Notifications</h2>
                  <p>Preview items for this demo workspace</p>
                </div>
                <span className="demo-tag">DEMO</span>
              </div>
              <div className="notification-row">
                <span className="notification-row__icon notification-row__icon--amber">
                  <PackageOpen size={17} />
                </span>
                <div>
                  <strong>Stock attention</strong>
                  <p>Sample low-stock notice for a demo item.</p>
                  <span>Example notification</span>
                </div>
              </div>
              <div className="notification-row">
                <span className="notification-row__icon">
                  <CircleUserRound size={17} />
                </span>
                <div>
                  <strong>Welcome to CLZ Stores</strong>
                  <p>System notifications will appear here when connected.</p>
                  <span>Preview workspace</span>
                </div>
              </div>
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
            <span className="avatar">JD</span>
            <span className="profile-button__details">
              <strong>Jordan Demo</strong>
              <small>{role} · demo role</small>
            </span>
            <ChevronDown size={16} className="profile-button__chevron" />
          </button>
          {openPanel === 'profile' && (
            <div className="topbar-popover profile-popover">
              <div className="profile-popover__identity">
                <span className="avatar avatar--large">JD</span>
                <div>
                  <strong>Jordan Demo</strong>
                  <span>demo.user@clz.local</span>
                </div>
              </div>
              <label className="demo-role-picker">
                <span>Preview role</span>
                <select
                  value={role}
                  onChange={(event) => {
                    if (isDemoRole(event.target.value)) {
                      setRole(event.target.value)
                    }
                  }}
                >
                  {demoRoles.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </label>
              <div className="profile-popover__note">
                Demo-only access preview. Role selection is not authentication;
                backend permissions are not connected.
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
