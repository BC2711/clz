import { useState } from 'react'
import { ChevronDown, ChevronLeft, Leaf, LayoutDashboard } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import {
  dashboardNavigation,
  moduleGroups,
  modules,
  type ModuleGroup,
} from '../../data/navigation'
import { usePermissions } from '../../context/usePermissions'

type SidebarProps = {
  collapsed: boolean
  onCollapse: () => void
  onNavigate?: () => void
}

export function Sidebar({ collapsed, onCollapse, onNavigate }: SidebarProps) {
  const { canAccessPath } = usePermissions()
  const [expandedGroups, setExpandedGroups] = useState<ModuleGroup[]>(moduleGroups)

  const toggleGroup = (group: ModuleGroup) => {
    setExpandedGroups((current) =>
      current.includes(group)
        ? current.filter((item) => item !== group)
        : [...current, group],
    )
  }

  return (
    <aside className={`sidebar${collapsed ? ' sidebar--collapsed' : ''}`}>
      <div className="sidebar__brand">
        <div className="brand-mark" aria-hidden="true">
          <Leaf size={19} strokeWidth={2.2} />
        </div>
        {!collapsed && (
          <div className="brand-copy">
            <span className="brand-copy__name">CLZ</span>
            <span className="brand-copy__caption">Stores management</span>
          </div>
        )}
        <button
          className="sidebar__collapse"
          type="button"
          onClick={onCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <ChevronLeft size={17} />
        </button>
      </div>

      <nav className="sidebar__nav" aria-label="Main navigation">
        <span className="sidebar__section-label">
          {!collapsed && 'WORKSPACE'}
        </span>
        <NavLink
          to={dashboardNavigation.path}
          end
          onClick={onNavigate}
          className={({ isActive }) =>
            `nav-item${isActive ? ' nav-item--active' : ''}`
          }
          aria-label={dashboardNavigation.title}
          title={dashboardNavigation.title}
        >
          <LayoutDashboard size={18} />
          {!collapsed && <span>{dashboardNavigation.title}</span>}
        </NavLink>

        {moduleGroups.map((group) => {
          const groupModules = modules.filter(
            (item) =>
              item.group === group && canAccessPath(item.path),
          )
          if (groupModules.length === 0) return null
          const isExpanded = expandedGroups.includes(group)

          return (
            <section className="nav-group" key={group}>
              {!collapsed ? (
                <button
                  type="button"
                  className="nav-group__toggle"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={isExpanded}
                >
                  <span>{group}</span>
                  <ChevronDown
                    size={15}
                    className={isExpanded ? '' : 'nav-group__chevron--closed'}
                  />
                </button>
              ) : (
                <span className="nav-group__divider" aria-hidden="true" />
              )}
              {(isExpanded || collapsed) && (
                <div className="nav-group__items">
                  {groupModules.map((module) => {
                    const Icon = module.icon
                    return (
                      <NavLink
                        key={module.path}
                        to={module.path}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          `nav-item${isActive ? ' nav-item--active' : ''}`
                        }
                        aria-label={module.title}
                        title={module.title}
                      >
                        <Icon size={18} />
                        {!collapsed && <span>{module.title}</span>}
                      </NavLink>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}
      </nav>

      <div className="sidebar__footer">
        <span className="sidebar__environment-dot" />
        {!collapsed && (
          <div>
            <span className="sidebar__environment-title">Preview environment</span>
            <span className="sidebar__environment-caption">Demo data only</span>
          </div>
        )}
      </div>
    </aside>
  )
}
