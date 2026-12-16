import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useProcurement } from '../../context/useProcurement'
import {
  getSupplier,
  getSupplierHistory,
  getSupplierTransactions,
  type SupplierPayload,
  type SupplierRecord,
} from '../../services/api/procurement'

const emptySupplier: SupplierPayload = {
  code: '',
  name: '',
  contact_name: '',
  email: '',
  phone: '',
  address: '',
}

export function SuppliersPage() {
  const { suppliers, suppliersLoading, suppliersError, createSupplier, updateSupplier, deactivateSupplier } =
    useProcurement()
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('suppliers:manage')
  const [selectedId, setSelectedId] = useState('')
  const [form, setForm] = useState<SupplierPayload>(emptySupplier)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [formError, setFormError] = useState('')
  const supplierDetailsQuery = useQuery({
    queryKey: ['procurement', 'suppliers', selectedId, 'detail'],
    queryFn: ({ signal }) => getSupplier(selectedId, signal),
    enabled: Boolean(selectedId),
  })
  const selected =
    supplierDetailsQuery.data ??
    suppliers.find((supplier) => supplier.id === selectedId)
  const transactionsQuery = useQuery({
    queryKey: ['procurement', 'suppliers', selectedId, 'transactions'],
    queryFn: ({ signal }) => getSupplierTransactions(selectedId, signal),
    enabled: Boolean(selectedId),
  })
  const historyQuery = useQuery({
    queryKey: ['procurement', 'suppliers', selectedId, 'history'],
    queryFn: ({ signal }) => getSupplierHistory(selectedId, signal),
    enabled: Boolean(selectedId),
  })

  const selectSupplier = (supplier: SupplierRecord) => {
    setSelectedId(supplier.id)
    setForm({
      code: supplier.code,
      name: supplier.name,
      contact_name: supplier.contact_name ?? '',
      email: supplier.email ?? '',
      phone: supplier.phone ?? '',
      address: supplier.address ?? '',
    })
    setEditing(false)
    setFeedback('')
    setFormError('')
  }

  const startCreate = () => {
    setSelectedId('')
    setForm(emptySupplier)
    setEditing(true)
    setFeedback('')
    setFormError('')
  }

  const save = async () => {
    setSaving(true)
    setFormError('')
    setFeedback('')
    const payload: SupplierPayload = {
      code: form.code.trim(),
      name: form.name.trim(),
      contact_name: form.contact_name?.trim() || null,
      email: form.email?.trim() || null,
      phone: form.phone?.trim() || null,
      address: form.address?.trim() || null,
    }
    try {
      const saved = selectedId
        ? await updateSupplier(selectedId, payload)
        : await createSupplier(payload)
      selectSupplier(saved)
      setFeedback(selectedId ? 'Supplier information saved.' : 'Supplier registered.')
    } catch (requestError) {
      setFormError(
        requestError instanceof Error ? requestError.message : 'Supplier could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }

  const deactivate = async () => {
    if (!selected || !window.confirm(`Deactivate ${selected.name}?`)) return
    setSaving(true)
    setFormError('')
    try {
      const saved = await deactivateSupplier(selected.id)
      selectSupplier(saved)
      setFeedback('Supplier deactivated. Historical transactions remain available.')
    } catch (requestError) {
      setFormError(
        requestError instanceof Error
          ? requestError.message
          : 'Supplier could not be deactivated.',
      )
    } finally {
      setSaving(false)
    }
  }

  if (suppliersLoading) return <PageState kind="loading" title="Loading suppliers" />
  if (suppliersError) {
    return (
      <PageState
        kind="error"
        title="Supplier records could not be loaded"
        description={suppliersError.message}
      />
    )
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PROCUREMENT</div>
          <h1>Suppliers</h1>
          <p>Manage supplier records and review their recorded transactions.</p>
        </div>
        {canManage && (
          <button className="inventory-button inventory-button--primary" onClick={startCreate}>
            Register supplier
          </button>
        )}
      </div>
      {feedback && <div className="workflow-success" role="status">{feedback}</div>}
      {formError && <div className="workflow-error" role="alert">{formError}</div>}
      {supplierDetailsQuery.error && (
        <PageState kind="error" title="Could not refresh supplier details" description={supplierDetailsQuery.error.message} />
      )}
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">SUPPLIER REGISTER</span><h2>{suppliers.length} suppliers</h2></div>
        </div>
        {suppliers.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table">
              <thead><tr><th>CODE</th><th>SUPPLIER</th><th>CONTACT</th><th>STATUS</th><th>ACTION</th></tr></thead>
              <tbody>
                {suppliers.map((supplier) => (
                  <tr key={supplier.id}>
                    <td>{supplier.code}</td>
                    <td><strong>{supplier.name}</strong></td>
                    <td>{supplier.email ?? supplier.phone ?? '—'}</td>
                    <td>{supplier.is_active ? 'Active' : 'Inactive'}</td>
                    <td>
                      <button className="workflow-table-action" onClick={() => selectSupplier(supplier)}>
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <PageState kind="empty" title="No suppliers registered" />}
      </section>

      {(editing || selected) && (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">{selected ? 'SUPPLIER DETAILS' : 'NEW SUPPLIER'}</span>
              <h2>{selected?.name ?? 'Register supplier'}</h2>
            </div>
            {canManage && selected?.is_active && !editing && (
              <button className="inventory-button inventory-button--secondary" onClick={() => setEditing(true)}>
                Edit details
              </button>
            )}
          </div>
          {editing ? (
            <>
              <div className="transaction-form-grid">
                {([
                  ['code', 'Supplier code'],
                  ['name', 'Supplier name'],
                  ['contact_name', 'Contact name'],
                  ['email', 'Email'],
                  ['phone', 'Phone'],
                ] as const).map(([key, label]) => (
                  <label className="workflow-field" key={key}>
                    <span>{label}{key === 'code' || key === 'name' ? ' *' : ''}</span>
                    <input
                      value={form[key] ?? ''}
                      onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
                    />
                  </label>
                ))}
                <label className="workflow-field">
                  <span>Address</span>
                  <textarea rows={3} value={form.address ?? ''} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} />
                </label>
              </div>
              <div className="transaction-form-footer">
                <span>Supplier codes must be unique.</span>
                <div>
                  <button className="inventory-button inventory-button--secondary" onClick={() => setEditing(false)}>Cancel</button>
                  <button className="inventory-button inventory-button--primary" disabled={saving} onClick={() => void save()}>
                    {saving ? 'Saving…' : 'Save supplier'}
                  </button>
                </div>
              </div>
            </>
          ) : selected ? (
            <>
              <p>{selected.contact_name ?? 'No contact name'} · {selected.email ?? 'No email'} · {selected.phone ?? 'No phone'}</p>
              <p>{selected.address ?? 'No address recorded'}</p>
              {canManage && selected.is_active && (
                <button className="inventory-button inventory-button--danger" disabled={saving} onClick={() => void deactivate()}>
                  Deactivate supplier
                </button>
              )}
              <div className="procurement-detail-grid">
                <div>
                  <h3>Transaction history</h3>
                  {transactionsQuery.isPending ? <PageState kind="loading" title="Loading transactions" /> :
                    transactionsQuery.error ? <PageState kind="error" title="Could not load transactions" description={transactionsQuery.error.message} /> :
                      (transactionsQuery.data ?? []).map((transaction) => (
                        <p key={transaction.related_id}>
                          <strong>{transaction.reference}</strong> · {transaction.transaction_type.replaceAll('_', ' ')} · {transaction.status}
                          {transaction.amount !== null ? ` · ${transaction.currency_code} ${transaction.amount}` : ''}
                        </p>
                      ))}
                </div>
                <div>
                  <h3>Supplier audit history</h3>
                  {historyQuery.isPending ? <PageState kind="loading" title="Loading audit history" /> :
                    historyQuery.error ? <PageState kind="error" title="Could not load supplier history" description={historyQuery.error.message} /> :
                      (historyQuery.data ?? []).map((event) => (
                        <p key={event.id}><strong>{event.action}</strong> · {new Date(event.created_at).toLocaleString()}</p>
                      ))}
                </div>
              </div>
            </>
          ) : null}
        </section>
      )}
    </div>
  )
}
