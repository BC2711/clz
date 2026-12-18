import { useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { todayLocal } from './fuelUtils'

export type Option = { value: string; label: string }
export interface Field {
  name: string
  label: string
  type?: 'text' | 'number' | 'date' | 'datetime-local' | 'select' | 'textarea'
  required?: boolean
  options?: Option[]
  min?: string
  step?: string
  hint?: string
  initial?: string
}

export function Feedback({ error }: { error: unknown }) {
  if (!error) return null
  return <div className="workflow-error" role="alert">{error instanceof Error ? error.message : 'The request failed.'}</div>
}

export function FuelForm({
  title, fields, submitLabel = 'Save', onSubmit, children,
}: {
  title: string
  fields: Field[]
  submitLabel?: string
  onSubmit: (values: Record<string, string>) => Promise<unknown>
  children?: ReactNode
}) {
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const values: Record<string, string> = {}
    for (const field of fields) {
      const value = data.get(field.name)
      values[field.name] = typeof value === 'string' ? value.trim() : ''
      if (field.required && !values[field.name]) {
        setError(new Error(`${field.label} is required.`))
        return
      }
    }
    setSaving(true)
    setError(null)
    setMessage('')
    try {
      await onSubmit(values)
      await queryClient.invalidateQueries({ queryKey: ['fuel'] })
      form.reset()
      setMessage('Saved successfully.')
    } catch (requestError) {
      setError(requestError)
    } finally {
      setSaving(false)
    }
  }
  return (
    <details className="transaction-panel fuel-form">
      <summary><strong>{title}</strong></summary>
      <form onSubmit={submit}>
        <div className="transaction-form-grid">
          {fields.map((field) => (
            <label className="workflow-field" key={field.name}>
              <span>{field.label}{field.required ? ' *' : ''}</span>
              {field.type === 'select' ? (
                <select name={field.name} required={field.required} defaultValue={field.initial ?? ''}>
                  <option value="">Select…</option>
                  {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              ) : field.type === 'textarea' ? (
                <textarea name={field.name} required={field.required} defaultValue={field.initial} />
              ) : (
                <>
                  <input name={field.name} type={field.type ?? 'text'} required={field.required}
                    defaultValue={field.initial} min={field.min} step={field.type === 'number' ? field.step ?? 'any' : field.type === 'datetime-local' ? '1' : undefined} />
                  {field.type === 'datetime-local' && <button type="button" className="workflow-table-action" onClick={(event) => {
                    const input = event.currentTarget.form?.elements.namedItem(field.name)
                    if (input instanceof HTMLInputElement) input.value = todayLocal()
                  }}>Use current time</button>}
                </>
              )}
              {field.hint && <small>{field.hint}</small>}
            </label>
          ))}
        </div>
        {children}
        <Feedback error={error} />
        {message && <div className="workflow-success" role="status">{message}</div>}
        <button className="inventory-button inventory-button--primary" disabled={saving} type="submit">
          {saving ? 'Saving…' : submitLabel}
        </button>
      </form>
    </details>
  )
}

export function FuelAction({
  label, action, confirm, disabled = false,
}: {
  label: string
  action: () => Promise<unknown>
  confirm?: string
  disabled?: boolean
}) {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState('')
  async function run() {
    if (confirm && !window.confirm(confirm)) return
    setPending(true)
    setError(null)
    setMessage('')
    try {
      await action()
      await queryClient.invalidateQueries({ queryKey: ['fuel'] })
      setMessage('Completed.')
    } catch (requestError) {
      setError(requestError)
    } finally {
      setPending(false)
    }
  }
  return (
    <span className="fuel-action">
      <button type="button" className="workflow-table-action" disabled={pending || disabled} onClick={() => void run()}>
        {pending ? 'Working…' : label}
      </button>
      <Feedback error={error} />
      {message && <small role="status">{message}</small>}
    </span>
  )
}

export interface Column<T> {
  label: string
  render: (row: T) => ReactNode
}

export function FuelTable<T>({
  query, columns, keyOf, page, setPage, pageSize = 20, searchText,
}: {
  query: UseQueryResult<T[], Error>
  columns: Column<T>[]
  keyOf: (row: T) => string
  page: number
  setPage: (page: number) => void
  pageSize?: number
  searchText?: (row: T) => string
}) {
  const [search, setSearch] = useState('')
  const rows = query.data ?? []
  const visible = searchText
    ? rows.filter((row) => searchText(row).toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()))
    : rows
  return (
    <section className="transaction-panel">
      {searchText && <label className="workflow-field fuel-search"><span>Search this page</span><input value={search} onChange={(event) => setSearch(event.target.value)} /></label>}
      {query.isPending ? <PageState kind="loading" /> : query.error ? <PageState kind="error" description={query.error.message} /> : visible.length === 0 ? <PageState kind="empty" /> : (
        <div className="transaction-table-scroll">
          <table className="transaction-table">
            <thead><tr>{columns.map((column) => <th key={column.label}>{column.label}</th>)}</tr></thead>
            <tbody>{visible.map((row) => <tr key={keyOf(row)}>{columns.map((column) => <td key={column.label}>{column.render(row)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <div className="fuel-pagination">
        <button className="inventory-button inventory-button--secondary" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page + 1}</span>
        <button className="inventory-button inventory-button--secondary" type="button" disabled={rows.length < pageSize || query.isFetching} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </section>
  )
}

