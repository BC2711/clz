import { Suspense, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { modules, dashboardNavigation } from '../../data/navigation'
import { PageState } from '../ui/PageState'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { usePermissions } from '../../context/usePermissions'

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const location = useLocation()
  const { canAccessPath } = usePermissions()
  const canAccessPage = canAccessPath(location.pathname)
  const currentPage = useMemo(
    () => {
      if (location.pathname === '/') return dashboardNavigation

      return (
        modules.find(
          (module) =>
            module.path === location.pathname ||
            location.pathname.startsWith(`${module.path}/`),
        ) ?? dashboardNavigation
      )
    },
    [location.pathname],
  )
  const inventorySubPage =
    location.pathname === '/inventory/new'
      ? 'Add item'
      : location.pathname.endsWith('/edit')
        ? 'Edit item'
        : location.pathname.startsWith('/inventory/')
          ? 'Item details'
          : null

  return (
    <div className="app-shell">
      <div className={`sidebar-frame${mobileNavOpen ? ' sidebar-frame--open' : ''}`}>
        <Sidebar
          collapsed={collapsed}
          onCollapse={() => setCollapsed((value) => !value)}
          onNavigate={() => setMobileNavOpen(false)}
        />
      </div>
      {mobileNavOpen && (
        <button
          type="button"
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <div className={`app-main${collapsed ? ' app-main--expanded' : ''}`}>
        <Topbar onMenuClick={() => setMobileNavOpen(true)} />
        <main className="main-content">
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <Link to="/">Workspace</Link>
            <ChevronRight size={14} aria-hidden="true" />
            {inventorySubPage ? (
              <>
                <Link to="/inventory">Inventory</Link>
                <ChevronRight size={14} aria-hidden="true" />
                <span aria-current="page">{inventorySubPage}</span>
              </>
            ) : (
              <span aria-current="page">{currentPage.title}</span>
            )}
          </nav>
          {canAccessPage ? (
            <Suspense fallback={<PageState kind="loading" />}>
              <Outlet />
            </Suspense>
          ) : (
            <PageState
              kind="error"
              title="Permission required"
              description="Your account does not have permission to access this page. Contact an administrator if you need access."
            />
          )}
          <footer className="app-footer">
            <span>Conservation Lower Zambezi</span>
            <span className="app-footer__separator">·</span>
            <span>Integrated Stores Management System</span>
            <span className="app-footer__version">UI preview</span>
          </footer>
        </main>
      </div>
    </div>
  )
}
