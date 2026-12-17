import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Download, Plus, Search, UserRoundX } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import {
  getAdminPermissions,
  getAdminRoles,
} from '../../services/api/accessControl'
import type {
  AdminPermissionRecord,
  AdminRoleRecord,
} from '../../services/api/accessControl'
import {
  createAdminUser,
  getAllAdminUsers,
  replaceAdminUserDepartments,
  replaceAdminUserRoles,
  resetAdminUserPassword,
  setAdminUserActivation,
  type AdminUserRecord,
  type CreateAdminUserPayload,
} from '../../services/api/adminUsers'
import {
  exportAuditLogs,
  getAllAuditLogs,
} from '../../services/api/auditLogs'
import { getDepartment } from '../../services/api/departments'
import type { DepartmentRecord } from '../../services/api/departments'
import {
  createInventoryBinLocation,
  createInventoryCategory,
  createInventoryStore,
  createInventoryUnit,
  getInventoryBinLocations,
  getInventoryCategories,
  getInventoryConventions,
  getInventoryReorderFormula,
  getInventoryStores,
  getInventoryUnits,
  updateInventoryConventions,
  updateInventoryReorderFormula,
  updateInventoryBinLocation,
  updateInventoryCategory,
  updateInventoryStore,
  updateInventoryUnit,
  type InventoryBinLocation,
  type InventoryCategory,
  type InventoryStore,
  type InventoryUnit,
} from '../../services/api/inventory'

interface AdminScreen {
  title: string
  description: string
  permission?: string
  supported: boolean
}

const screens: Record<string, AdminScreen> = {
  '/users': {
    title: 'User management',
    description: 'Manage backend user accounts, roles, departments, activation, and password resets.',
    permission: 'users:manage',
    supported: true,
  },
  '/departments': {
    title: 'Departments',
    description: 'View active departments assigned to your account.',
    permission: 'departments:manage',
    supported: true,
  },
  '/roles': {
    title: 'Roles',
    description: 'Review active roles and their current permission grants.',
    permission: 'roles:manage',
    supported: true,
  },
  '/permissions': {
    title: 'Permission management',
    description: 'Review permissions and the roles currently granted each permission.',
    permission: 'permissions:manage',
    supported: true,
  },
  '/stores': {
    title: 'Stores and locations',
    description: 'Manage live inventory stores.',
    permission: 'inventory:manage',
    supported: true,
  },
  '/categories': {
    title: 'Categories',
    description: 'Manage live inventory categories.',
    permission: 'inventory:manage',
    supported: true,
  },
  '/units': {
    title: 'Units of measure',
    description: 'Manage live inventory units.',
    permission: 'inventory:manage',
    supported: true,
  },
  '/bin-locations': {
    title: 'Bin locations',
    description: 'Manage live bin and quarantine locations.',
    permission: 'inventory:manage',
    supported: true,
  },
  '/settings': {
    title: 'Inventory settings',
    description: 'Configure the backend reorder formula and inventory identifier conventions.',
    permission: 'inventory:manage',
    supported: true,
  },
  '/audit-logs': {
    title: 'Audit logs',
    description: 'Search and export persisted backend audit events.',
    permission: 'audit_logs:read',
    supported: true,
  },
  '/backups': {
    title: 'Backup history',
    description: 'No backup history API is available.',
    supported: false,
  },
}

type CatalogKind = 'stores' | 'categories' | 'units' | 'bin-locations'

interface CatalogRecord {
  id: string
  code: string
  name: string
  description: string
  is_active: boolean
  store_id?: string
  is_quarantine?: boolean
  symbol?: string | null
}

interface CatalogForm {
  code: string
  name: string
  description: string
  symbol: string
  storeId: string
  isQuarantine: boolean
}

interface UserForm {
  username: string
  displayName: string
  email: string
  password: string
  roleCodes: string
  departmentIds: string
}

const emptyCatalogForm: CatalogForm = {
  code: '',
  name: '',
  description: '',
  symbol: '',
  storeId: '',
  isQuarantine: false,
}

const emptyUserForm: UserForm = {
  username: '',
  displayName: '',
  email: '',
  password: '',
  roleCodes: '',
  departmentIds: '',
}

const catalogPaths: Record<string, CatalogKind> = {
  '/stores': 'stores',
  '/categories': 'categories',
  '/units': 'units',
  '/bin-locations': 'bin-locations',
}

function splitValues(value: string): string[] {
  return [...new Set(value.split(',').map((entry) => entry.trim()).filter(Boolean))]
}

function dateLabel(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function catalogRecord(
  kind: CatalogKind,
  value: InventoryStore | InventoryCategory | InventoryUnit | InventoryBinLocation,
  storeName = '',
): CatalogRecord {
  if (kind === 'stores') {
    const store = value as InventoryStore
    return {
      id: store.id,
      code: store.code,
      name: store.name,
      description: store.description ?? '',
      is_active: store.is_active,
    }
  }
  if (kind === 'categories') {
    const category = value as InventoryCategory
    return {
      id: category.id,
      code: category.code,
      name: category.name,
      description: category.description ?? '',
      is_active: category.is_active,
    }
  }
  if (kind === 'units') {
    const unit = value as InventoryUnit
    return {
      id: unit.id,
      code: unit.code,
      name: unit.name,
      description: unit.symbol ?? '',
      symbol: unit.symbol,
      is_active: unit.is_active,
    }
  }
  const bin = value as InventoryBinLocation
  return {
    id: bin.id,
    code: bin.code,
    name: bin.name ?? '',
    description: storeName,
    is_active: bin.is_active,
    store_id: bin.store_id,
    is_quarantine: bin.is_quarantine,
  }
}

export function AdminPage() {
  const location = useLocation()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const screen = screens[location.pathname]
  const catalogKind = catalogPaths[location.pathname]
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [userForm, setUserForm] = useState<UserForm>(emptyUserForm)
  const [catalogForm, setCatalogForm] = useState<CatalogForm>(emptyCatalogForm)
  const [editingCatalog, setEditingCatalog] = useState<CatalogRecord | null>(null)
  const [assignmentUser, setAssignmentUser] = useState<AdminUserRecord | null>(null)
  const [roleCodes, setRoleCodes] = useState('')
  const [departmentIds, setDepartmentIds] = useState('')
  const [resetUser, setResetUser] = useState<AdminUserRecord | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [reorderExpression, setReorderExpression] = useState<string>()
  const [partNumberPattern, setPartNumberPattern] = useState<string>()
  const [binLocationPattern, setBinLocationPattern] = useState<string>()

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: ({ signal }) => getAllAdminUsers(signal),
    enabled: location.pathname === '/users' && Boolean(user?.permissions.includes('users:manage')),
  })
  const rolesQuery = useQuery({
    queryKey: ['admin', 'roles'],
    queryFn: ({ signal }) => getAdminRoles(signal),
    enabled: location.pathname === '/roles' && Boolean(user?.permissions.includes('roles:manage')),
  })
  const permissionsQuery = useQuery({
    queryKey: ['admin', 'permissions'],
    queryFn: ({ signal }) => getAdminPermissions(signal),
    enabled:
      location.pathname === '/permissions' &&
      Boolean(user?.permissions.includes('permissions:manage')),
  })
  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: ({ signal }) => getAllAuditLogs({}, signal),
    enabled: location.pathname === '/audit-logs' && Boolean(user?.permissions.includes('audit_logs:read')),
  })
  const assignedDepartmentIds = user?.department_ids ?? []
  const departmentsQuery = useQuery({
    queryKey: ['departments', assignedDepartmentIds],
    queryFn: async ({ signal }) =>
      Promise.all(assignedDepartmentIds.map((id) => getDepartment(id, signal))),
    enabled:
      location.pathname === '/departments' &&
      Boolean(user?.permissions.includes('departments:manage')) &&
      assignedDepartmentIds.length > 0,
  })
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores', 'admin'],
    queryFn: ({ signal }) => getInventoryStores(true, signal),
    enabled: Boolean(catalogKind),
  })
  const categoriesQuery = useQuery({
    queryKey: ['inventory', 'categories', 'admin'],
    queryFn: ({ signal }) => getInventoryCategories(true, signal),
    enabled: catalogKind === 'categories',
  })
  const unitsQuery = useQuery({
    queryKey: ['inventory', 'units', 'admin'],
    queryFn: ({ signal }) => getInventoryUnits(true, signal),
    enabled: catalogKind === 'units',
  })
  const binsQuery = useQuery({
    queryKey: ['inventory', 'bin-locations', 'admin', storesQuery.data?.map((store) => store.id)],
    queryFn: async ({ signal }) => {
      const entries = await Promise.all(
        (storesQuery.data ?? []).map(async (store) => ({
          store,
          bins: await getInventoryBinLocations(store.id, true, signal),
        })),
      )
      return entries.flatMap(({ store, bins }) =>
        bins.map((bin) => catalogRecord('bin-locations', bin, store.name)),
      )
    },
    enabled: catalogKind === 'bin-locations' && Boolean(storesQuery.data?.length),
  })
  const reorderFormulaQuery = useQuery({
    queryKey: ['inventory', 'reorder-formula'],
    queryFn: ({ signal }) => getInventoryReorderFormula(signal),
    enabled: location.pathname === '/settings',
  })
  const conventionsQuery = useQuery({
    queryKey: ['inventory', 'conventions'],
    queryFn: ({ signal }) => getInventoryConventions(signal),
    enabled: location.pathname === '/settings',
  })

  const users = usersQuery.data ?? []
  const roles = rolesQuery.data ?? []
  const permissions = permissionsQuery.data ?? []
  const auditLogs = auditQuery.data ?? []
  const catalogRecords = useMemo(() => {
    if (catalogKind === 'stores') return (storesQuery.data ?? []).map((entry) => catalogRecord('stores', entry))
    if (catalogKind === 'categories') return (categoriesQuery.data ?? []).map((entry) => catalogRecord('categories', entry))
    if (catalogKind === 'units') return (unitsQuery.data ?? []).map((entry) => catalogRecord('units', entry))
    if (catalogKind === 'bin-locations') return binsQuery.data ?? []
    return []
  }, [catalogKind, storesQuery.data, categoriesQuery.data, unitsQuery.data, binsQuery.data])

  const createUserMutation = useMutation({
    mutationFn: createAdminUser,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      setUserForm(emptyUserForm)
      setMessage(`User ${created.username} created.`)
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const activationMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => setAdminUserActivation(id, active),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      setMessage('User activation updated.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const rolesMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: string[] }) => replaceAdminUserRoles(id, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      setMessage('Role assignments replaced.')
      setAssignmentUser(null)
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const departmentsMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: string[] }) => replaceAdminUserDepartments(id, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      setMessage('Department assignments replaced.')
      setAssignmentUser(null)
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const passwordMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) => resetAdminUserPassword(id, password),
    onSuccess: () => {
      setResetUser(null)
      setNewPassword('')
      setMessage('User password reset.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const catalogMutation = useMutation({
    mutationFn: async (input: { kind: CatalogKind; form: CatalogForm; record: CatalogRecord | null }) => {
      const { kind, form, record } = input
      if (kind === 'stores') {
        return record
          ? updateInventoryStore(record.id, { code: form.code, name: form.name, description: form.description || null })
          : createInventoryStore({ code: form.code, name: form.name, description: form.description || null })
      }
      if (kind === 'categories') {
        return record
          ? updateInventoryCategory(record.id, { code: form.code, name: form.name, description: form.description || null })
          : createInventoryCategory({ code: form.code, name: form.name, description: form.description || null, parent_id: null })
      }
      if (kind === 'units') {
        return record
          ? updateInventoryUnit(record.id, { code: form.code, name: form.name, symbol: form.symbol || null })
          : createInventoryUnit({ code: form.code, name: form.name, symbol: form.symbol || null })
      }
      if (!form.storeId && !record) throw new Error('Select a store for the new bin location.')
      return record
        ? updateInventoryBinLocation(record.id, { code: form.code, name: form.name || null, is_quarantine: form.isQuarantine })
        : createInventoryBinLocation(form.storeId, { code: form.code, name: form.name || null, is_quarantine: form.isQuarantine })
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['inventory', 'stores'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', 'stores', 'admin'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', 'categories', 'admin'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', 'units', 'admin'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory', 'bin-locations', 'admin'] }),
      ])
      setCatalogForm(emptyCatalogForm)
      setEditingCatalog(null)
      setMessage('Inventory catalog saved.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const toggleCatalogMutation = useMutation({
    mutationFn: async ({ record, active }: { record: CatalogRecord; active: boolean }) => {
      const payload = { is_active: active }
      if (catalogKind === 'stores') return updateInventoryStore(record.id, payload)
      if (catalogKind === 'categories') return updateInventoryCategory(record.id, payload)
      if (catalogKind === 'units') return updateInventoryUnit(record.id, payload)
      return updateInventoryBinLocation(record.id, payload)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['inventory'] })
      setMessage('Catalog activation updated.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const exportMutation = useMutation({
    mutationFn: () => exportAuditLogs(),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'audit-logs.csv'
      anchor.click()
      URL.revokeObjectURL(url)
      setMessage('Audit log export downloaded.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const reorderFormulaMutation = useMutation({
    mutationFn: updateInventoryReorderFormula,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['inventory', 'reorder-formula'] })
      setReorderExpression(result.expression ?? '')
      setMessage('Reorder formula saved.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const conventionsMutation = useMutation({
    mutationFn: updateInventoryConventions,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['inventory', 'conventions'] })
      setPartNumberPattern(result.part_number_pattern ?? '')
      setBinLocationPattern(result.bin_location_pattern ?? '')
      setMessage('Inventory conventions saved.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })

  const filteredUsers = users.filter((entry) =>
    [entry.username, entry.display_name, entry.email ?? ''].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  const filteredRoles = roles.filter((entry) =>
    [entry.code, entry.name, entry.description ?? '', ...entry.permission_codes]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  const filteredPermissions = permissions.filter((entry) =>
    [entry.code, entry.description ?? '', ...entry.role_codes]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  const filteredAuditLogs = auditLogs.filter((entry) =>
    [entry.actor_username ?? '', entry.action, entry.module, entry.entity_type, entry.entity_id, entry.created_at]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  const filteredCatalogs = catalogRecords.filter((entry) =>
    [entry.code, entry.name, entry.description].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )

  if (!screen) {
    return <div className="page workflow-page"><PageState kind="error" title="Administration page not found" description="Choose a page from the Administration section." /></div>
  }
  if (screen.permission && !user?.permissions.includes(screen.permission)) {
    return <div className="page workflow-page"><PageState kind="error" title="Administration permission required" description={`Your account needs ${screen.permission} to access this page.`} /></div>
  }
  if (!screen.supported) {
    return (
      <div className="page workflow-page admin-page">
        <div className="page-heading workflow-page-heading"><div><div className="eyebrow">SYSTEM · ADMINISTRATION</div><h1>{screen.title}</h1><p>{screen.description}</p></div></div>
        <PageState kind="error" title="Not connected" description="No matching backend endpoint is currently available. This screen is intentionally not backed by demo data." />
      </div>
    )
  }

  const queryError = location.pathname === '/users'
    ? usersQuery.error
    : location.pathname === '/roles'
      ? rolesQuery.error
      : location.pathname === '/permissions'
        ? permissionsQuery.error
    : location.pathname === '/audit-logs'
      ? auditQuery.error
      : location.pathname === '/departments'
        ? departmentsQuery.error
      : location.pathname === '/settings'
        ? reorderFormulaQuery.error ?? conventionsQuery.error
        : storesQuery.error ?? categoriesQuery.error ?? unitsQuery.error ?? binsQuery.error
  const queryLoading = location.pathname === '/users'
    ? usersQuery.isLoading
    : location.pathname === '/roles'
      ? rolesQuery.isLoading
      : location.pathname === '/permissions'
        ? permissionsQuery.isLoading
    : location.pathname === '/audit-logs'
      ? auditQuery.isLoading
      : location.pathname === '/departments'
        ? departmentsQuery.isLoading
      : location.pathname === '/settings'
        ? reorderFormulaQuery.isLoading || conventionsQuery.isLoading
        : storesQuery.isLoading || categoriesQuery.isLoading || unitsQuery.isLoading || binsQuery.isLoading

  function submitUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payload: CreateAdminUserPayload = {
      username: userForm.username.trim(),
      display_name: userForm.displayName.trim(),
      email: userForm.email.trim() || null,
      password: userForm.password,
      role_codes: splitValues(userForm.roleCodes),
      department_ids: splitValues(userForm.departmentIds),
    }
    createUserMutation.mutate(payload)
  }

  function submitCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!catalogKind) return
    catalogMutation.mutate({ kind: catalogKind, form: catalogForm, record: editingCatalog })
  }

  function editCatalog(record: CatalogRecord) {
    setEditingCatalog(record)
    setCatalogForm({
      code: record.code,
      name: record.name,
      description: record.description,
      symbol: record.symbol ?? '',
      storeId: record.store_id ?? '',
      isQuarantine: record.is_quarantine ?? false,
    })
  }

  return (
    <div className="page workflow-page admin-page">
      <div className="page-heading workflow-page-heading">
        <div><div className="eyebrow">SYSTEM · ADMINISTRATION</div><h1>{screen.title}</h1><p>{screen.description}</p></div>
      </div>
      {message && <div className="admin-feedback admin-feedback--success" role="status"><Check size={16} /> {message}</div>}
      {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}
      {(location.pathname === '/users' ||
        location.pathname === '/roles' ||
        location.pathname === '/permissions' ||
        location.pathname === '/audit-logs' ||
        catalogKind) && (
        <label className="admin-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search {screen.title.toLowerCase()}</span>
          <input type="search" value={search} placeholder={`Search ${screen.title.toLowerCase()}`} onChange={(event) => setSearch(event.target.value)} />
        </label>
      )}
      {queryLoading ? <PageState kind="loading" /> : queryError ? <PageState kind="error" title={`Could not load ${screen.title.toLowerCase()}`} description={queryError.message} /> : null}

      {location.pathname === '/users' && !queryLoading && !queryError && (
        <>
          <form className="transaction-panel admin-form" onSubmit={submitUser}>
            <div className="transaction-panel-heading"><div><span className="transaction-kicker">CREATE ACCOUNT</span><h2>New backend user</h2></div></div>
            <div className="admin-form-grid">
              <label><span>Username</span><input required value={userForm.username} onChange={(event) => setUserForm((form) => ({ ...form, username: event.target.value }))} /></label>
              <label><span>Display name</span><input required value={userForm.displayName} onChange={(event) => setUserForm((form) => ({ ...form, displayName: event.target.value }))} /></label>
              <label><span>Email address</span><input type="email" value={userForm.email} onChange={(event) => setUserForm((form) => ({ ...form, email: event.target.value }))} /></label>
              <label><span>Temporary password (12+ characters)</span><input required minLength={12} type="password" autoComplete="new-password" value={userForm.password} onChange={(event) => setUserForm((form) => ({ ...form, password: event.target.value }))} /></label>
              <label><span>Role codes (comma-separated)</span><input value={userForm.roleCodes} onChange={(event) => setUserForm((form) => ({ ...form, roleCodes: event.target.value }))} placeholder="e.g. stores" /></label>
              <label><span>Department UUIDs (comma-separated)</span><input value={userForm.departmentIds} onChange={(event) => setUserForm((form) => ({ ...form, departmentIds: event.target.value }))} /></label>
            </div>
            <div className="admin-form-actions"><button className="inventory-button inventory-button--primary" type="submit" disabled={createUserMutation.isPending}><Plus size={15} /> {createUserMutation.isPending ? 'Creating…' : 'Create user'}</button></div>
          </form>
          {assignmentUser && (
            <section className="transaction-panel admin-form">
              <div className="transaction-panel-heading"><div><span className="transaction-kicker">REPLACE ASSIGNMENTS</span><h2>{assignmentUser.username}</h2><p>Enter the complete new lists; these actions replace all current assignments.</p></div></div>
              <label><span>Role codes</span><input value={roleCodes} onChange={(event) => setRoleCodes(event.target.value)} /></label>
              <button className="inventory-button inventory-button--secondary" type="button" onClick={() => rolesMutation.mutate({ id: assignmentUser.id, values: splitValues(roleCodes) })} disabled={rolesMutation.isPending || !user?.permissions.includes('roles:manage')}>Replace roles</button>
              <label><span>Department UUIDs</span><input value={departmentIds} onChange={(event) => setDepartmentIds(event.target.value)} /></label>
              <button className="inventory-button inventory-button--secondary" type="button" onClick={() => departmentsMutation.mutate({ id: assignmentUser.id, values: splitValues(departmentIds) })} disabled={departmentsMutation.isPending}>Replace departments</button>
              <button className="inventory-button inventory-button--secondary" type="button" onClick={() => setAssignmentUser(null)}>Close</button>
            </section>
          )}
          {resetUser && (
            <form className="transaction-panel admin-form" onSubmit={(event) => { event.preventDefault(); passwordMutation.mutate({ id: resetUser.id, password: newPassword }) }}>
              <div className="transaction-panel-heading"><div><span className="transaction-kicker">PASSWORD RESET</span><h2>{resetUser.username}</h2></div></div>
              <label><span>New password (12+ characters)</span><input required minLength={12} type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
              <button className="inventory-button inventory-button--primary" type="submit" disabled={passwordMutation.isPending}>Reset password</button>
              <button className="inventory-button inventory-button--secondary" type="button" onClick={() => setResetUser(null)}>Cancel</button>
            </form>
          )}
          <section className="transaction-panel">
            <div className="transaction-panel-heading"><div><span className="transaction-kicker">USER REGISTER</span><h2>{filteredUsers.length} users</h2></div></div>
            {filteredUsers.length ? (
              <div className="transaction-table-scroll"><table className="transaction-table">
                <thead><tr><th>Username</th><th>Name</th><th>Email</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>{filteredUsers.map((entry) => (
                  <tr key={entry.id}>
                    <td><strong>{entry.username}</strong></td><td>{entry.display_name}</td><td>{entry.email ?? '—'}</td><td>{entry.is_active ? 'Active' : 'Inactive'}</td>
                    <td><div className="admin-row-actions">
                      <button className="workflow-table-action" type="button" onClick={() => { setAssignmentUser(entry); setRoleCodes(''); setDepartmentIds('') }}>Assignments</button>
                      <button className="workflow-table-action" type="button" onClick={() => setResetUser(entry)} disabled={entry.id === user?.id}>Reset password</button>
                      <button className="workflow-table-action" type="button" onClick={() => activationMutation.mutate({ id: entry.id, active: !entry.is_active })} disabled={activationMutation.isPending || entry.id === user?.id}><UserRoundX size={14} />{entry.is_active ? 'Deactivate' : 'Activate'}</button>
                    </div></td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <PageState kind="empty" title="No users match this search" />}
          </section>
        </>
      )}

      {location.pathname === '/roles' && !queryLoading && !queryError && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">LIVE ROLE REGISTER</span>
              <h2>{filteredRoles.length} roles</h2>
            </div>
          </div>
          {filteredRoles.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead>
                  <tr><th>Code</th><th>Role</th><th>Description</th><th>Status</th><th>Permissions</th></tr>
                </thead>
                <tbody>
                  {filteredRoles.map((role: AdminRoleRecord) => (
                    <tr key={role.id}>
                      <td><strong>{role.code}</strong></td>
                      <td>{role.name}</td>
                      <td>{role.description ?? '—'}</td>
                      <td>{role.is_active ? 'Active' : 'Inactive'}</td>
                      <td>{role.permission_codes.length ? role.permission_codes.join(', ') : 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <PageState kind="empty" title="No roles match this search" />}
          <p>Role grants are controlled by the approved backend policy. Assign predefined roles to users in <Link to="/users">User Management</Link>.</p>
        </section>
      )}

      {location.pathname === '/permissions' && !queryLoading && !queryError && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">LIVE PERMISSION MATRIX</span>
              <h2>{filteredPermissions.length} permissions</h2>
            </div>
          </div>
          {filteredPermissions.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead>
                  <tr><th>Code</th><th>Description</th><th>Granted to roles</th></tr>
                </thead>
                <tbody>
                  {filteredPermissions.map((permission: AdminPermissionRecord) => (
                    <tr key={permission.code}>
                      <td><strong>{permission.code}</strong></td>
                      <td>{permission.description ?? '—'}</td>
                      <td>{permission.role_codes.length ? permission.role_codes.join(', ') : 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <PageState kind="empty" title="No permissions match this search" />}
          <p>Permission grants are read-only here and reflect the backend’s current role assignments.</p>
        </section>
      )}

      {location.pathname === '/departments' && !queryLoading && !queryError && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">ASSIGNED DEPARTMENTS</span>
              <h2>{departmentsQuery.data?.length ?? 0} departments</h2>
            </div>
          </div>
          {departmentsQuery.data?.length ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead><tr><th>Code</th><th>Department</th></tr></thead>
                <tbody>
                  {departmentsQuery.data.map((department: DepartmentRecord) => (
                    <tr key={department.id}>
                      <td><strong>{department.code}</strong></td>
                      <td>{department.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState
              kind="empty"
              title="No departments assigned"
              description="Department catalog listing and editing are not available through the backend API."
            />
          )}
        </section>
      )}

      {catalogKind && !queryLoading && !queryError && (
        <>
          <form className="transaction-panel admin-form" onSubmit={submitCatalog}>
            <div className="transaction-panel-heading"><div><span className="transaction-kicker">{editingCatalog ? 'EDIT CATALOG' : 'NEW CATALOG ENTRY'}</span><h2>{editingCatalog ? 'Update entry' : 'Create entry'}</h2></div></div>
            <div className="admin-form-grid">
              <label><span>Code</span><input required value={catalogForm.code} onChange={(event) => setCatalogForm((form) => ({ ...form, code: event.target.value }))} /></label>
              <label><span>Name</span><input required value={catalogForm.name} onChange={(event) => setCatalogForm((form) => ({ ...form, name: event.target.value }))} /></label>
              {(catalogKind === 'stores' || catalogKind === 'categories') && <label className="admin-form-grid__wide"><span>Description</span><input value={catalogForm.description} onChange={(event) => setCatalogForm((form) => ({ ...form, description: event.target.value }))} /></label>}
              {catalogKind === 'units' && <label><span>Symbol</span><input value={catalogForm.symbol} onChange={(event) => setCatalogForm((form) => ({ ...form, symbol: event.target.value }))} /></label>}
              {catalogKind === 'bin-locations' && <>
                {!editingCatalog && <label><span>Store</span><select required value={catalogForm.storeId} onChange={(event) => setCatalogForm((form) => ({ ...form, storeId: event.target.value }))}><option value="">Select a store</option>{(storesQuery.data ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
                <label className="admin-checkbox"><input type="checkbox" checked={catalogForm.isQuarantine} onChange={(event) => setCatalogForm((form) => ({ ...form, isQuarantine: event.target.checked }))} /><span>Quarantine bin</span></label>
              </>}
              {catalogKind === 'bin-locations' && <label><span>Location name</span><input value={catalogForm.name} onChange={(event) => setCatalogForm((form) => ({ ...form, name: event.target.value }))} /></label>}
            </div>
            <div className="admin-form-actions">{editingCatalog && <button className="inventory-button inventory-button--secondary" type="button" onClick={() => { setEditingCatalog(null); setCatalogForm(emptyCatalogForm) }}>Cancel edit</button>}<button className="inventory-button inventory-button--primary" type="submit" disabled={catalogMutation.isPending}><Plus size={15} />{catalogMutation.isPending ? 'Saving…' : editingCatalog ? 'Save entry' : 'Create entry'}</button></div>
          </form>
          <section className="transaction-panel">
            <div className="transaction-panel-heading"><div><span className="transaction-kicker">LIVE REGISTER</span><h2>{filteredCatalogs.length} entries</h2></div></div>
            {filteredCatalogs.length ? (
              <div className="transaction-table-scroll"><table className="transaction-table">
                <thead><tr><th>Code</th><th>Name</th><th>{catalogKind === 'units' ? 'Symbol' : catalogKind === 'bin-locations' ? 'Store' : 'Description'}</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>{filteredCatalogs.map((entry) => (
                  <tr key={entry.id}><td><strong>{entry.code}</strong></td><td>{entry.name}</td><td>{entry.description || entry.symbol || (entry.is_quarantine ? 'Quarantine bin' : '—')}</td><td>{entry.is_active ? 'Active' : 'Inactive'}</td>
                    <td><div className="admin-row-actions"><button className="workflow-table-action" type="button" onClick={() => editCatalog(entry)}>Edit</button><button className="workflow-table-action" type="button" onClick={() => toggleCatalogMutation.mutate({ record: entry, active: !entry.is_active })} disabled={toggleCatalogMutation.isPending}>{entry.is_active ? 'Deactivate' : 'Activate'}</button></div></td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <PageState kind="empty" title="No catalog entries match this search" />}
          </section>
        </>
      )}

      {location.pathname === '/audit-logs' && !queryLoading && !queryError && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading"><div><span className="transaction-kicker">LIVE AUDIT REGISTER</span><h2>{filteredAuditLogs.length} entries</h2></div><button className="inventory-button inventory-button--primary" type="button" onClick={() => exportMutation.mutate()} disabled={exportMutation.isPending || !user?.permissions.includes('audit_logs:export')}><Download size={15} />{exportMutation.isPending ? 'Exporting…' : 'Export CSV'}</button></div>
          {filteredAuditLogs.length ? (
            <div className="transaction-table-scroll"><table className="transaction-table">
              <thead><tr><th>Date and time</th><th>Actor</th><th>Action</th><th>Module</th><th>Entity</th><th>Reference</th></tr></thead>
              <tbody>{filteredAuditLogs.map((entry) => (
                <tr key={entry.id}><td>{dateLabel(entry.created_at)}</td><td>{entry.actor_username ?? entry.actor_id ?? 'System'}</td><td>{entry.action}</td><td>{entry.module}</td><td>{entry.entity_type}</td><td>{entry.entity_id}</td></tr>
              ))}</tbody>
            </table></div>
          ) : <PageState kind="empty" title="No activity matches this search" />}
        </section>
      )}
      {location.pathname === '/settings' && !queryLoading && !queryError && (
        <>
          <form
            className="transaction-panel admin-form"
            onSubmit={(event) => {
              event.preventDefault()
              reorderFormulaMutation.mutate(
                (reorderExpression ?? reorderFormulaQuery.data?.expression ?? '').trim() || null,
              )
            }}
          >
            <div className="transaction-panel-heading"><div><span className="transaction-kicker">REORDER FORMULA</span><h2>Suggested reorder quantity</h2></div></div>
            <label><span>Expression</span><input value={reorderExpression ?? reorderFormulaQuery.data?.expression ?? ''} onChange={(event) => setReorderExpression(event.target.value)} placeholder="Leave blank to use backend default" /></label>
            <div className="admin-form-actions"><button className="inventory-button inventory-button--primary" type="submit" disabled={reorderFormulaMutation.isPending}>{reorderFormulaMutation.isPending ? 'Saving…' : 'Save formula'}</button></div>
          </form>
          <form
            className="transaction-panel admin-form"
            onSubmit={(event) => {
              event.preventDefault()
              conventionsMutation.mutate({
                part_number_pattern: (partNumberPattern ?? conventionsQuery.data?.part_number_pattern ?? '').trim() || null,
                bin_location_pattern: (binLocationPattern ?? conventionsQuery.data?.bin_location_pattern ?? '').trim() || null,
              })
            }}
          >
            <div className="transaction-panel-heading"><div><span className="transaction-kicker">INVENTORY CONVENTIONS</span><h2>Identifier validation</h2></div></div>
            <label><span>Part number pattern</span><input value={partNumberPattern ?? conventionsQuery.data?.part_number_pattern ?? ''} onChange={(event) => setPartNumberPattern(event.target.value)} /></label>
            <label><span>Bin location pattern</span><input value={binLocationPattern ?? conventionsQuery.data?.bin_location_pattern ?? ''} onChange={(event) => setBinLocationPattern(event.target.value)} /></label>
            <div className="admin-form-actions"><button className="inventory-button inventory-button--primary" type="submit" disabled={conventionsMutation.isPending}>{conventionsMutation.isPending ? 'Saving…' : 'Save conventions'}</button></div>
          </form>
        </>
      )}
    </div>
  )
}
