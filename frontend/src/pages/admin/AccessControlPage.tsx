import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pencil, Plus, Save, Shield, Trash2, X } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import {
  createAdminPermission,
  createAdminRole,
  deleteAdminPermission,
  getAdminPermissions,
  getAdminRoles,
  replaceAdminRolePermissions,
  updateAdminPermission,
  updateAdminRole,
} from '../../services/api/accessControl'
import type {
  AdminPermissionRecord,
  AdminRoleRecord,
} from '../../services/api/accessControl'

interface RoleForm {
  code: string
  name: string
  description: string
}

const emptyRoleForm: RoleForm = { code: '', name: '', description: '' }

export function AccessControlPage() {
  const { pathname } = useLocation()
  const { user, refreshUser } = useAuth()
  const queryClient = useQueryClient()
  const isRolePage = pathname === '/roles'
  const canManageRoles = Boolean(user?.permissions.includes('roles:manage'))
  const canManagePermissions = Boolean(
    user?.permissions.includes('permissions:manage'),
  )
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [roleForm, setRoleForm] = useState<RoleForm>(emptyRoleForm)
  const [editingRole, setEditingRole] = useState<AdminRoleRecord | null>(null)
  const [grantRole, setGrantRole] = useState<AdminRoleRecord | null>(null)
  const [grantCodes, setGrantCodes] = useState<string[]>([])
  const [permissionCode, setPermissionCode] = useState('')
  const [permissionDescription, setPermissionDescription] = useState('')
  const [editingPermission, setEditingPermission] = useState<string | null>(null)

  const rolesQuery = useQuery({
    queryKey: ['admin', 'roles'],
    queryFn: ({ signal }) => getAdminRoles(signal),
    enabled: isRolePage && canManageRoles,
  })
  const permissionsQuery = useQuery({
    queryKey: ['admin', 'permissions'],
    queryFn: ({ signal }) => getAdminPermissions(signal),
    enabled: canManagePermissions && (isRolePage || pathname === '/permissions'),
  })

  const refreshRoles = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'roles'] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'permissions'] })
  }
  const refreshPermissions = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'permissions'] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'roles'] })
  }
  const roleMutation = useMutation({
    mutationFn: async (input: { id?: string; values: RoleForm }) => {
      if (input.id) {
        await updateAdminRole(input.id, {
            name: input.values.name,
            description: input.values.description || null,
          })
      } else {
        await createAdminRole({
          code: input.values.code,
          name: input.values.name,
          description: input.values.description || null,
        })
      }
    },
    onSuccess: async (_result, input) => {
      await refreshRoles()
      setRoleForm(emptyRoleForm)
      setEditingRole(null)
      setMessage(input.id ? 'Role updated.' : 'Role created.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const activationMutation = useMutation({
    mutationFn: ({ role, isActive }: { role: AdminRoleRecord; isActive: boolean }) =>
      updateAdminRole(role.id, { is_active: isActive }),
    onSuccess: async () => {
      await refreshRoles()
      await refreshUser()
      setMessage('Role status updated.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const grantsMutation = useMutation({
    mutationFn: ({ roleId, codes }: { roleId: string; codes: string[] }) =>
      replaceAdminRolePermissions(roleId, codes),
    onSuccess: async () => {
      await refreshRoles()
      await refreshUser()
      setGrantRole(null)
      setMessage('Role permissions updated.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const permissionMutation = useMutation({
    mutationFn: async (input: { code: string; description: string; editing: boolean }) => {
      if (input.editing) {
        await updateAdminPermission(input.code, input.description || null)
      } else {
        await createAdminPermission({
            code: input.code,
            description: input.description || null,
        })
      }
    },
    onSuccess: async (_result, input) => {
      await refreshPermissions()
      setPermissionCode('')
      setPermissionDescription('')
      setEditingPermission(null)
      setMessage(input.editing ? 'Permission description updated.' : 'Permission created.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const deletePermissionMutation = useMutation({
    mutationFn: deleteAdminPermission,
    onSuccess: async () => {
      await refreshPermissions()
      setMessage('Permission deleted.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })

  const roles = rolesQuery.data ?? []
  const permissions = permissionsQuery.data ?? []
  const normalizedSearch = search.trim().toLowerCase()
  const filteredRoles = roles.filter((role) =>
    [role.code, role.name, role.description ?? '', ...role.permission_codes]
      .join(' ')
      .toLowerCase()
      .includes(normalizedSearch),
  )
  const filteredPermissions = permissions.filter((permission) =>
    [
      permission.code,
      permission.description ?? '',
      ...permission.role_codes,
    ]
      .join(' ')
      .toLowerCase()
      .includes(normalizedSearch),
  )

  const submitRole = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setMessage('')
    roleMutation.mutate({ id: editingRole?.id, values: roleForm })
  }
  const submitPermission = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setMessage('')
    permissionMutation.mutate({
      code: editingPermission ?? permissionCode.trim(),
      description: permissionDescription.trim(),
      editing: editingPermission !== null,
    })
  }
  const editRole = (role: AdminRoleRecord) => {
    setEditingRole(role)
    setRoleForm({
      code: role.code,
      name: role.name,
      description: role.description ?? '',
    })
    setGrantRole(null)
    setError('')
  }
  const editGrants = (role: AdminRoleRecord) => {
    setGrantRole(role)
    setGrantCodes(role.permission_codes)
    setError('')
  }
  const editPermission = (permission: AdminPermissionRecord) => {
    setEditingPermission(permission.code)
    setPermissionCode(permission.code)
    setPermissionDescription(permission.description ?? '')
    setError('')
  }
  const cancelRoleEdit = () => {
    setEditingRole(null)
    setRoleForm(emptyRoleForm)
  }
  const cancelPermissionEdit = () => {
    setEditingPermission(null)
    setPermissionCode('')
    setPermissionDescription('')
  }

  const queryError = isRolePage
    ? rolesQuery.error ?? (canManagePermissions ? permissionsQuery.error : null)
    : permissionsQuery.error
  const queryLoading = isRolePage
    ? rolesQuery.isLoading || (canManagePermissions && permissionsQuery.isLoading)
    : permissionsQuery.isLoading

  return (
    <div className="page workflow-page admin-page">
      <header className="admin-page-header">
        <div>
          <div className="eyebrow">SYSTEM · ADMINISTRATION</div>
          <h1>{isRolePage ? 'Roles' : 'Permissions'}</h1>
          <p>
            {isRolePage
              ? 'Create roles, manage their status, and assign live permission grants.'
              : 'Create custom permission codes and manage their role assignments.'}
          </p>
        </div>
        <nav className="admin-page-tabs" aria-label="Access control">
          <Link to="/roles" aria-current={isRolePage ? 'page' : undefined}>Roles</Link>
          <Link
            to="/permissions"
            aria-current={!isRolePage ? 'page' : undefined}
          >
            Permissions
          </Link>
        </nav>
      </header>

      {message && (
        <div className="admin-feedback admin-feedback--success" role="status">
          <Check size={16} /> {message}
        </div>
      )}
      {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}

      {isRolePage && canManageRoles && (
        <>
          <section className="transaction-panel admin-form">
            <div className="transaction-panel-heading">
              <div>
                <span className="transaction-kicker">
                  {editingRole ? 'UPDATE ROLE' : 'NEW ROLE'}
                </span>
                <h2>{editingRole ? `Edit ${editingRole.name}` : 'Create a role'}</h2>
              </div>
            </div>
            <form onSubmit={submitRole}>
              <div className="admin-form-grid">
                <label>
                  <span>Role code</span>
                  <input
                    required
                    maxLength={100}
                    pattern="[a-z][a-z0-9_]*"
                    placeholder="e.g. warehouse_lead"
                    value={roleForm.code}
                    disabled={editingRole !== null}
                    onChange={(event) =>
                      setRoleForm((form) => ({ ...form, code: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>Name</span>
                  <input
                    required
                    maxLength={200}
                    value={roleForm.name}
                    onChange={(event) =>
                      setRoleForm((form) => ({ ...form, name: event.target.value }))
                    }
                  />
                </label>
                <label className="admin-form-grid__wide">
                  <span>Description</span>
                  <textarea
                    maxLength={2000}
                    value={roleForm.description}
                    onChange={(event) =>
                      setRoleForm((form) => ({
                        ...form,
                        description: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>
              <div className="admin-form-actions">
                <button
                  className="inventory-button inventory-button--primary"
                  type="submit"
                  disabled={roleMutation.isPending}
                >
                  {editingRole ? <Save size={15} /> : <Plus size={15} />}
                  {roleMutation.isPending
                    ? 'Saving…'
                    : editingRole
                      ? 'Save role'
                      : 'Create role'}
                </button>
                {editingRole && (
                  <button
                    className="inventory-button inventory-button--secondary"
                    type="button"
                    onClick={cancelRoleEdit}
                  >
                    <X size={15} /> Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          {grantRole && canManagePermissions && (
            <section className="transaction-panel admin-form">
              <div className="transaction-panel-heading">
                <div>
                  <span className="transaction-kicker">REPLACE ROLE GRANTS</span>
                  <h2>{grantRole.name}</h2>
                  <p>Select the complete set of permissions this role should have.</p>
                </div>
              </div>
              {permissions.length ? (
                <div className="admin-permission-options">
                  {permissions.map((permission) => (
                    <label key={permission.code}>
                      <input
                        type="checkbox"
                        checked={grantCodes.includes(permission.code)}
                        onChange={(event) =>
                          setGrantCodes((current) =>
                            event.target.checked
                              ? [...current, permission.code]
                              : current.filter((code) => code !== permission.code),
                          )
                        }
                      />
                      <span>
                        <strong>{permission.code}</strong>
                        <small>{permission.description ?? 'No description'}</small>
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <PageState
                  kind="empty"
                  title="No permission codes are available"
                  description="Create permissions before assigning role grants."
                />
              )}
              <div className="admin-form-actions">
                <button
                  className="inventory-button inventory-button--primary"
                  type="button"
                  disabled={grantsMutation.isPending}
                  onClick={() =>
                    grantsMutation.mutate({ roleId: grantRole.id, codes: grantCodes })
                  }
                >
                  <Save size={15} />
                  {grantsMutation.isPending ? 'Saving…' : 'Save grants'}
                </button>
                <button
                  className="inventory-button inventory-button--secondary"
                  type="button"
                  onClick={() => setGrantRole(null)}
                >
                  <X size={15} /> Cancel
                </button>
              </div>
            </section>
          )}

          {!canManagePermissions && (
            <p className="admin-inline-note">
              You can manage role definitions, but need <code>permissions:manage</code> to edit grants.
            </p>
          )}
        </>
      )}

      {!isRolePage && canManagePermissions && (
        <section className="transaction-panel admin-form">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">
                {editingPermission ? 'UPDATE PERMISSION' : 'NEW CUSTOM PERMISSION'}
              </span>
              <h2>{editingPermission ?? 'Create a permission code'}</h2>
            </div>
          </div>
          <form onSubmit={submitPermission}>
            <div className="admin-form-grid">
              <label>
                <span>Permission code</span>
                <input
                  required
                  maxLength={150}
                  pattern="[a-z][a-z0-9_]*(?::[a-z][a-z0-9_]*)?"
                  placeholder="e.g. reports:export"
                  value={permissionCode}
                  disabled={editingPermission !== null}
                  onChange={(event) => setPermissionCode(event.target.value)}
                />
              </label>
              <label className="admin-form-grid__wide">
                <span>Description</span>
                <textarea
                  maxLength={2000}
                  value={permissionDescription}
                  onChange={(event) => setPermissionDescription(event.target.value)}
                />
              </label>
            </div>
            <div className="admin-form-actions">
              <button
                className="inventory-button inventory-button--primary"
                type="submit"
                disabled={permissionMutation.isPending}
              >
                {editingPermission ? <Save size={15} /> : <Plus size={15} />}
                {permissionMutation.isPending
                  ? 'Saving…'
                  : editingPermission
                    ? 'Save description'
                    : 'Create permission'}
              </button>
              {editingPermission && (
                <button
                  className="inventory-button inventory-button--secondary"
                  type="button"
                  onClick={cancelPermissionEdit}
                >
                  <X size={15} /> Cancel
                </button>
              )}
            </div>
          </form>
          <p className="admin-inline-note">
            Custom codes can be granted to roles. They authorize API features only when the corresponding backend endpoint checks that code.
          </p>
        </section>
      )}

      {(isRolePage ? canManageRoles : canManagePermissions) && (
        <>
          <label className="admin-search">
            <span className="sr-only">Search {isRolePage ? 'roles' : 'permissions'}</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Search ${isRolePage ? 'roles' : 'permissions'}…`}
            />
          </label>
          {queryLoading ? (
            <PageState kind="loading" />
          ) : queryError ? (
            <PageState kind="error" description={queryError.message} />
          ) : isRolePage ? (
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
                      <tr>
                        <th>Code</th><th>Role</th><th>Description</th><th>Status</th>
                        <th>Permissions</th><th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRoles.map((role) => (
                        <tr key={role.id}>
                          <td><strong>{role.code}</strong></td>
                          <td>{role.name}</td>
                          <td>{role.description ?? '—'}</td>
                          <td>{role.is_active ? 'Active' : 'Inactive'}</td>
                          <td>{role.permission_codes.length}</td>
                          <td>
                            <div className="admin-table-actions">
                              <button
                                className="inventory-button inventory-button--secondary"
                                type="button"
                                onClick={() => editRole(role)}
                              >
                                <Pencil size={14} /> Edit
                              </button>
                              {canManagePermissions && (
                                <button
                                  className="inventory-button inventory-button--secondary"
                                  type="button"
                                  onClick={() => editGrants(role)}
                                >
                                  <Shield size={14} /> Grants
                                </button>
                              )}
                              <button
                                className="inventory-button inventory-button--secondary"
                                type="button"
                                disabled={activationMutation.isPending}
                                onClick={() =>
                                  activationMutation.mutate({
                                    role,
                                    isActive: !role.is_active,
                                  })
                                }
                              >
                                {role.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <PageState kind="empty" title="No roles match this search" />
              )}
              <p>
                Assign these live role codes to users in <Link to="/users">User Management</Link>.
              </p>
            </section>
          ) : (
            <section className="transaction-panel">
              <div className="transaction-panel-heading">
                <div>
                  <span className="transaction-kicker">LIVE PERMISSION CATALOG</span>
                  <h2>{filteredPermissions.length} permissions</h2>
                </div>
              </div>
              {filteredPermissions.length ? (
                <div className="transaction-table-scroll">
                  <table className="transaction-table">
                    <thead>
                      <tr><th>Code</th><th>Description</th><th>Granted to roles</th><th>Actions</th></tr>
                    </thead>
                    <tbody>
                      {filteredPermissions.map((permission) => (
                        <tr key={permission.code}>
                          <td>
                            <strong>{permission.code}</strong>
                            {permission.is_builtin && <small className="admin-inline-note">Built-in</small>}
                          </td>
                          <td>{permission.description ?? '—'}</td>
                          <td>{permission.role_codes.length ? permission.role_codes.join(', ') : 'None'}</td>
                          <td>
                            <div className="admin-table-actions">
                              <button
                                className="inventory-button inventory-button--secondary"
                                type="button"
                                onClick={() => editPermission(permission)}
                              >
                                <Pencil size={14} /> Description
                              </button>
                              {!permission.is_builtin && (
                                <button
                                  className="inventory-button inventory-button--secondary"
                                  type="button"
                                  disabled={
                                    permission.role_codes.length > 0 ||
                                    deletePermissionMutation.isPending
                                  }
                                  title={
                                    permission.role_codes.length
                                      ? 'Remove it from all roles before deleting.'
                                      : undefined
                                  }
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Delete the custom permission "${permission.code}"?`,
                                      )
                                    ) {
                                      deletePermissionMutation.mutate(permission.code)
                                    }
                                  }}
                                >
                                  <Trash2 size={14} /> Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <PageState kind="empty" title="No permissions match this search" />
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
