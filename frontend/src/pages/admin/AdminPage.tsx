import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Check,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UserRoundX,
} from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useAdmin } from '../../context/useAdmin'
import { useDemoRole } from '../../context/useDemoRole'
import {
  adminPermissionList,
  adminRoleList,
  catalogCode,
  roleDescriptions,
  type AdminCatalogKind,
  type AdminCatalogRecord,
  type AdminUser,
  type SystemSetting,
} from '../../data/mockAdministration'
import {
  hasDemoPermission,
  isDemoRole,
  type DemoPermission,
} from '../../data/demoPermissions'

interface AdminScreen {
  title: string
  description: string
  permission: DemoPermission
}

const screens: Record<string, AdminScreen> = {
  '/users': {
    title: 'User management',
    description: 'Manage illustrative user records and role assignments.',
    permission: 'admin:users',
  },
  '/departments': {
    title: 'Departments',
    description: 'Maintain the department register used in sample workflows.',
    permission: 'admin:departments',
  },
  '/roles': {
    title: 'Roles',
    description: 'Review the agreed CLZ role set and its illustrative permissions.',
    permission: 'admin:roles',
  },
  '/permissions': {
    title: 'Permission management',
    description: 'Preview permissions available to each demo role.',
    permission: 'admin:permissions',
  },
  '/stores': {
    title: 'Stores and locations',
    description: 'Maintain sample store and location records.',
    permission: 'admin:stores',
  },
  '/categories': {
    title: 'Categories',
    description: 'Maintain the categories used by illustrative inventory.',
    permission: 'admin:categories',
  },
  '/units': {
    title: 'Units of measure',
    description: 'Maintain unit labels available to inventory records.',
    permission: 'admin:units',
  },
  '/bin-locations': {
    title: 'Bin locations',
    description: 'Maintain illustrative bin and shelf locations.',
    permission: 'admin:binLocations',
  },
  '/settings': {
    title: 'System settings',
    description: 'Edit presentation settings in the current demo session.',
    permission: 'admin:settings',
  },
  '/audit-logs': {
    title: 'Audit logs',
    description: 'Review sample activity and administrative changes made in this tab.',
    permission: 'admin:auditLogs',
  },
  '/backups': {
    title: 'Backup history',
    description: 'Review illustrative backup entries. Backup operations are not connected.',
    permission: 'admin:backups',
  },
}

const catalogScreens: Record<
  string,
  { kind: AdminCatalogKind; title: string; permission: DemoPermission }
> = {
  '/departments': {
    kind: 'departments',
    title: 'Department',
    permission: 'admin:departments',
  },
  '/stores': { kind: 'stores', title: 'Store', permission: 'admin:stores' },
  '/categories': {
    kind: 'categories',
    title: 'Category',
    permission: 'admin:categories',
  },
  '/units': { kind: 'units', title: 'Unit', permission: 'admin:units' },
  '/bin-locations': {
    kind: 'binLocations',
    title: 'Bin location',
    permission: 'admin:binLocations',
  },
}

type CatalogFormState = {
  code: string
  name: string
  description: string
  active: boolean
}

type UserFormState = {
  name: string
  email: string
  department: string
  role: AdminUser['role']
  active: boolean
}

const emptyCatalogForm: CatalogFormState = {
  code: '',
  name: '',
  description: '',
  active: true,
}

const emptyUserForm: UserFormState = {
  name: '',
  email: '',
  department: '',
  role: 'Department User',
  active: true,
}

function dateLabel(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export function AdminPage() {
  const location = useLocation()
  const screen = screens[location.pathname]
  const { can, permissionMatrix } = useDemoRole()
  const {
    users,
    catalogs,
    settings,
    auditLogs,
    backups,
    saveUser,
    toggleUser,
    saveCatalogRecord,
    saveSystemSetting,
    updateRolePermission,
  } = useAdmin()
  const [userForm, setUserForm] = useState<UserFormState>(emptyUserForm)
  const [userEditId, setUserEditId] = useState<string>()
  const [catalogForm, setCatalogForm] =
    useState<CatalogFormState>(emptyCatalogForm)
  const [catalogEditId, setCatalogEditId] = useState<string>()
  const [settingValues, setSettingValues] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const catalogScreen = catalogScreens[location.pathname]
  const catalogRecords = useMemo(
    () => (catalogScreen ? catalogs[catalogScreen.kind] : []),
    [catalogScreen, catalogs],
  )
  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return users.filter((user) =>
      [user.name, user.email, user.department, user.role]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query),
    )
  }, [users, search])
  const filteredCatalogRecords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return catalogRecords.filter((record) =>
      [record.code, record.name, record.description]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query),
    )
  }, [catalogRecords, search])
  const filteredAuditLogs = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return auditLogs.filter((event) =>
      [
        event.date,
        event.actor,
        event.role,
        event.action,
        event.entity,
        event.reference,
        event.outcome,
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query),
    )
  }, [auditLogs, search])

  if (!screen) {
    return (
      <div className="page workflow-page">
        <PageState
          kind="error"
          title="Administration page not found"
          description="Choose a page from the Administration section."
        />
      </div>
    )
  }

  if (!can(screen.permission)) {
    return (
      <div className="page workflow-page">
        <PageState
          kind="error"
          title="Administration permission required"
          description="The selected demo role cannot access this administration page."
        />
      </div>
    )
  }

  function showResult(result: { ok: true } | { ok: false; error: string }, success: string) {
    if (result.ok) {
      setError('')
      setMessage(success)
      return true
    }
    setMessage('')
    setError(result.error)
    return false
  }

  function submitUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (
      showResult(
        saveUser({ ...userForm, ...(userEditId ? { id: userEditId } : {}) }),
        userEditId ? 'Demo user updated.' : 'Demo user added.',
      )
    ) {
      setUserForm(emptyUserForm)
      setUserEditId(undefined)
    }
  }

  function editUser(user: AdminUser) {
    setUserForm({
      name: user.name,
      email: user.email,
      department: user.department,
      role: user.role,
      active: user.active,
    })
    setUserEditId(user.id)
    setMessage('')
    setError('')
  }

  function submitCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!catalogScreen) return
    const result = saveCatalogRecord(catalogScreen.kind, {
      ...catalogForm,
      ...(catalogEditId ? { id: catalogEditId } : {}),
    })
    if (
      showResult(
        result,
        catalogEditId
          ? `${catalogScreen.title} updated.`
          : `${catalogScreen.title} added.`,
      )
    ) {
      setCatalogForm(emptyCatalogForm)
      setCatalogEditId(undefined)
    }
  }

  function editCatalogRecord(record: AdminCatalogRecord) {
    setCatalogForm({
      code: record.code,
      name: record.name,
      description: record.description,
      active: record.active,
    })
    setCatalogEditId(record.id)
    setMessage('')
    setError('')
  }

  function saveSetting(setting: SystemSetting) {
    const value = settingValues[setting.id] ?? setting.value
    showResult(saveSystemSetting(setting.id, value), `${setting.label} updated.`)
  }

  function permissionChanged(
    role: AdminUser['role'],
    permission: (typeof adminPermissionList)[number]['permission'],
    enabled: boolean,
  ) {
    showResult(
      updateRolePermission(role, permission, enabled),
      `${role} permissions updated.`,
    )
  }

  const catalogWritePermission = catalogScreen?.permission
  const canEditCatalog =
    catalogWritePermission !== undefined &&
    can(catalogWritePermission)
  const canManageUsers = can('admin:users')

  return (
    <div className="page workflow-page admin-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">SYSTEM · ADMINISTRATION</div>
          <h1>{screen.title}</h1>
          <p>{screen.description}</p>
        </div>
      </div>

      <PageState
        kind="success"
        title="Demo administration only"
        description="Changes are held in memory for this browser tab and reset on reload. This UI is not authentication, durable storage, or a production security boundary."
      />

      {message && (
        <div className="admin-feedback admin-feedback--success" role="status">
          <Check size={16} /> {message}
        </div>
      )}
      {error && (
        <div className="admin-feedback admin-feedback--error" role="alert">
          {error}
        </div>
      )}

      {(location.pathname === '/users' ||
        location.pathname === '/audit-logs' ||
        catalogScreen) && (
        <label className="admin-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search {screen.title.toLocaleLowerCase()}</span>
          <input
            type="search"
            value={search}
            placeholder={`Search ${screen.title.toLocaleLowerCase()}`}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      )}

      {location.pathname === '/users' && (
        <>
          {canManageUsers && (
            <form className="transaction-panel admin-form" onSubmit={submitUser}>
              <div className="transaction-panel-heading">
                <div>
                  <span className="transaction-kicker">
                    {userEditId ? 'EDIT USER' : 'NEW USER'}
                  </span>
                  <h2>{userEditId ? 'Update demo user' : 'Add demo user'}</h2>
                </div>
              </div>
              <div className="admin-form-grid">
                <label>
                  <span>Full name</span>
                  <input
                    required
                    value={userForm.name}
                    onChange={(event) =>
                      setUserForm((form) => ({ ...form, name: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>Email address</span>
                  <input
                    required
                    type="email"
                    value={userForm.email}
                    onChange={(event) =>
                      setUserForm((form) => ({ ...form, email: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>Department</span>
                  <input
                    required
                    value={userForm.department}
                    onChange={(event) =>
                      setUserForm((form) => ({
                        ...form,
                        department: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  <span>Role</span>
                  <select
                    value={userForm.role}
                    onChange={(event) => {
                      const nextRole = event.target.value
                      if (isDemoRole(nextRole)) {
                        setUserForm((form) => ({
                          ...form,
                          role: nextRole,
                        }))
                      }
                    }}
                  >
                    {adminRoleList.map((role) => (
                      <option key={role}>{role}</option>
                    ))}
                  </select>
                </label>
                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    checked={userForm.active}
                    onChange={(event) =>
                      setUserForm((form) => ({
                        ...form,
                        active: event.target.checked,
                      }))
                    }
                  />
                  <span>Active</span>
                </label>
              </div>
              <div className="admin-form-actions">
                {userEditId && (
                  <button
                    className="inventory-button inventory-button--secondary"
                    type="button"
                    onClick={() => {
                      setUserEditId(undefined)
                      setUserForm(emptyUserForm)
                    }}
                  >
                    Cancel edit
                  </button>
                )}
                <button className="inventory-button inventory-button--primary" type="submit">
                  <Plus size={15} /> {userEditId ? 'Save user' : 'Add user'}
                </button>
              </div>
            </form>
          )}
          <section className="transaction-panel">
            <div className="transaction-panel-heading">
              <div>
                <span className="transaction-kicker">USER REGISTER</span>
                <h2>{filteredUsers.length} users</h2>
              </div>
            </div>
            {filteredUsers.length ? (
              <div className="transaction-table-scroll">
                <table className="transaction-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Department</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((user) => (
                      <tr key={user.id}>
                        <td><strong>{user.name}</strong></td>
                        <td>{user.email}</td>
                        <td>{user.department}</td>
                        <td>{user.role}</td>
                        <td>{user.active ? 'Active' : 'Inactive'}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              className="workflow-table-action"
                              type="button"
                              disabled={!canManageUsers}
                              onClick={() => editUser(user)}
                            >
                              <Pencil size={14} /> Edit
                            </button>
                            <button
                              className="workflow-table-action"
                              type="button"
                              disabled={!canManageUsers}
                              onClick={() =>
                                showResult(
                                  toggleUser(user.id),
                                  user.active
                                    ? 'Demo user deactivated.'
                                    : 'Demo user activated.',
                                )
                              }
                            >
                              <UserRoundX size={14} />
                              {user.active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <PageState kind="empty" title="No users match this search" />
            )}
          </section>
        </>
      )}

      {catalogScreen && (
        <>
          {canEditCatalog && (
            <form className="transaction-panel admin-form" onSubmit={submitCatalog}>
              <div className="transaction-panel-heading">
                <div>
                  <span className="transaction-kicker">
                    {catalogEditId ? 'EDIT REGISTER ENTRY' : 'NEW REGISTER ENTRY'}
                  </span>
                  <h2>
                    {catalogEditId
                      ? `Update ${catalogScreen.title.toLocaleLowerCase()}`
                      : `Add ${catalogScreen.title.toLocaleLowerCase()}`}
                  </h2>
                </div>
              </div>
              <div className="admin-form-grid">
                <label>
                  <span>Code</span>
                  <input
                    required
                    value={catalogForm.code}
                    onChange={(event) =>
                      setCatalogForm((form) => ({ ...form, code: event.target.value }))
                    }
                    placeholder={catalogForm.name ? catalogCode(catalogScreen.kind, catalogForm.name) : 'Enter a unique code'}
                  />
                </label>
                <label>
                  <span>Name</span>
                  <input
                    required
                    value={catalogForm.name}
                    onChange={(event) =>
                      setCatalogForm((form) => ({ ...form, name: event.target.value }))
                    }
                  />
                </label>
                <label className="admin-form-grid__wide">
                  <span>Description</span>
                  <input
                    value={catalogForm.description}
                    onChange={(event) =>
                      setCatalogForm((form) => ({
                        ...form,
                        description: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    checked={catalogForm.active}
                    onChange={(event) =>
                      setCatalogForm((form) => ({
                        ...form,
                        active: event.target.checked,
                      }))
                    }
                  />
                  <span>Active</span>
                </label>
              </div>
              <div className="admin-form-actions">
                {catalogEditId && (
                  <button
                    className="inventory-button inventory-button--secondary"
                    type="button"
                    onClick={() => {
                      setCatalogEditId(undefined)
                      setCatalogForm(emptyCatalogForm)
                    }}
                  >
                    Cancel edit
                  </button>
                )}
                <button className="inventory-button inventory-button--primary" type="submit">
                  <Plus size={15} /> {catalogEditId ? 'Save entry' : 'Add entry'}
                </button>
              </div>
            </form>
          )}
          <section className="transaction-panel">
            <div className="transaction-panel-heading">
              <div>
                <span className="transaction-kicker">REGISTER</span>
                <h2>{filteredCatalogRecords.length} entries</h2>
              </div>
            </div>
            {filteredCatalogRecords.length ? (
              <div className="transaction-table-scroll">
                <table className="transaction-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Name</th>
                      <th>Description</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCatalogRecords.map((record) => (
                      <tr key={record.id}>
                        <td><strong>{record.code}</strong></td>
                        <td>{record.name}</td>
                        <td>{record.description}</td>
                        <td>{record.active ? 'Active' : 'Inactive'}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              className="workflow-table-action"
                              type="button"
                              disabled={!canEditCatalog}
                              onClick={() => editCatalogRecord(record)}
                            >
                              <Pencil size={14} /> Edit
                            </button>
                            <button
                              className="workflow-table-action"
                              type="button"
                              disabled={!canEditCatalog}
                              onClick={() =>
                                showResult(
                                  saveCatalogRecord(catalogScreen.kind, {
                                    ...record,
                                    active: !record.active,
                                  }),
                                  record.active
                                    ? 'Register entry deactivated.'
                                    : 'Register entry activated.',
                                )
                              }
                            >
                              {record.active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <PageState kind="empty" title="No register entries match this search" />
            )}
          </section>
        </>
      )}

      {location.pathname === '/roles' && (
        <section className="admin-role-grid">
          {adminRoleList.map((role) => (
            <article className="transaction-panel admin-role-card" key={role}>
              <span className="admin-role-card__icon">
                <ShieldCheck size={18} />
              </span>
              <h2>{role}</h2>
              <p>{roleDescriptions[role]}</p>
              <strong>
                {adminPermissionList.filter((entry) =>
                  hasDemoPermission(role, entry.permission, permissionMatrix),
                ).length}{' '}
                permissions enabled
              </strong>
              <Link to="/permissions">Review permission matrix</Link>
            </article>
          ))}
        </section>
      )}

      {location.pathname === '/permissions' && (
        <section className="transaction-panel admin-permission-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">ROLE PERMISSION MATRIX</span>
              <h2>Illustrative role access</h2>
              <p>Changes affect only this tab’s demo preview and navigation.</p>
            </div>
          </div>
          <div className="transaction-table-scroll">
            <table className="transaction-table">
              <thead>
                <tr>
                  <th>Permission</th>
                  <th>Area</th>
                  {adminRoleList.map((role) => <th key={role}>{role}</th>)}
                </tr>
              </thead>
              <tbody>
                {adminPermissionList.map((entry) => (
                  <tr key={entry.permission}>
                    <td>{entry.label}</td>
                    <td>{entry.group}</td>
                    {adminRoleList.map((role) => (
                      <td key={role}>
                        <input
                          aria-label={`${entry.label} for ${role}`}
                          type="checkbox"
                          checked={
                            hasDemoPermission(
                              role,
                              entry.permission,
                              permissionMatrix,
                            )
                          }
                          disabled={
                            !can('admin:permissions') ||
                            role === 'System Administrator'
                          }
                          onChange={(event) =>
                            permissionChanged(
                              role,
                              entry.permission,
                              event.target.checked,
                            )
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {location.pathname === '/settings' && (
        <section className="admin-settings-list">
          {settings.map((setting) => (
            <article className="transaction-panel admin-setting" key={setting.id}>
              <div>
                <span>{setting.label}</span>
                <p>{setting.description}</p>
              </div>
              <input
                aria-label={setting.label}
                value={settingValues[setting.id] ?? setting.value}
                onChange={(event) =>
                  setSettingValues((current) => ({
                    ...current,
                    [setting.id]: event.target.value,
                  }))
                }
              />
              <button
                className="inventory-button inventory-button--secondary"
                type="button"
                disabled={!can('admin:settings')}
                onClick={() => saveSetting(setting)}
              >
                Save
              </button>
            </article>
          ))}
        </section>
      )}

      {location.pathname === '/audit-logs' && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">ACTIVITY REGISTER</span>
              <h2>{filteredAuditLogs.length} entries</h2>
            </div>
          </div>
          {filteredAuditLogs.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead>
                  <tr>
                    <th>Date and time</th>
                    <th>Actor</th>
                    <th>Role</th>
                    <th>Action</th>
                    <th>Area</th>
                    <th>Details</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAuditLogs.map((event) => (
                    <tr key={event.id}>
                      <td>{dateLabel(event.date)}</td>
                      <td>{event.actor}</td>
                      <td>{event.role}</td>
                      <td>{event.action}</td>
                      <td>{event.entity}</td>
                      <td>{event.reference}</td>
                      <td>{event.outcome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState kind="empty" title="No activity matches this search" />
          )}
        </section>
      )}

      {location.pathname === '/backups' && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">BACKUP HISTORY · SAMPLE</span>
              <h2>{backups.length} records</h2>
            </div>
          </div>
          {backups.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead>
                  <tr>
                    <th>Date and time</th>
                    <th>Reference</th>
                    <th>Type</th>
                    <th>Initiated by</th>
                    <th>Status</th>
                    <th>Size</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map((backup) => (
                    <tr key={backup.id}>
                      <td>{dateLabel(backup.date)}</td>
                      <td>{backup.reference}</td>
                      <td>{backup.backupType}</td>
                      <td>{backup.initiatedBy}</td>
                      <td>{backup.status}</td>
                      <td>{backup.size}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState kind="empty" title="No backup history is available" />
          )}
        </section>
      )}
    </div>
  )
}
