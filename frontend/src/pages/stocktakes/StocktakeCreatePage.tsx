import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import { useStocktakes } from '../../context/useStocktakes'
import {
  getInventoryCategories,
  getInventoryStores,
} from '../../services/api/inventory'

export function StocktakeCreatePage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { createStocktake } = useStocktakes()
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
  })
  const categoriesQuery = useQuery({
    queryKey: ['inventory', 'categories'],
    queryFn: ({ signal }) => getInventoryCategories(false, signal),
  })
  const [storeId, setStoreId] = useState('')
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const stores = storesQuery.data ?? []
  const store = stores.find((record) => record.id === storeId) ?? stores[0]
  const categories = categoriesQuery.data ?? []
  const selectedCategories = categories.filter((category) =>
    categoryIds.includes(category.id),
  )

  const toggleCategory = (categoryId: string) => {
    setCategoryIds((current) =>
      current.includes(categoryId)
        ? current.filter((value) => value !== categoryId)
        : [...current, categoryId],
    )
  }

  const saveSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (!store) return setError('Select a store.')
    if (selectedCategories.length === 0) {
      return setError('Select at least one category.')
    }
    if (!user?.id) {
      return setError('Your authenticated account could not be identified.')
    }

    setSaving(true)
    try {
      const session = await createStocktake({
        store_id: store.id,
        category_ids: selectedCategories.map((category) => category.id),
        counter_ids: [user.id],
        notes: notes.trim() || null,
      })
      navigate(`/stocktakes/${session.id}`)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'The stocktake session could not be created.',
      )
    } finally {
      setSaving(false)
    }
  }

  const loadError = storesQuery.error ?? categoriesQuery.error
  if (storesQuery.isPending || categoriesQuery.isPending) {
    return <PageState kind="loading" title="Loading stocktake setup data" />
  }
  if (loadError) {
    return (
      <PageState
        kind="error"
        title="Stocktake setup data could not be loaded"
        description={loadError.message}
      />
    )
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCKTAKE SETUP</div>
          <h1>Create stocktake session</h1>
          <p>Choose the scope and create a server-backed session before starting the blind count.</p>
        </div>
      </div>
      <PageState
        kind="success"
        title="First count is blind"
        description="System quantities are captured by the backend but never returned by the blind-count endpoint."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {stores.length === 0 || categories.length === 0 ? (
        <section className="transaction-panel">
          <PageState
            kind="error"
            title="Stocktake setup options are unavailable"
            description="Create an active store and at least one active category before creating a stocktake."
          />
          <Link className="inventory-button inventory-button--secondary" to="/stocktakes">
            <ArrowLeft size={15} /> Back to stocktakes
          </Link>
        </section>
      ) : (
        <form className="transaction-panel stocktake-setup-form" onSubmit={(event) => void saveSession(event)} noValidate>
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">SESSION DETAILS</span>
              <h2>Define stocktake scope</h2>
            </div>
          </div>
          <div className="transaction-form-grid">
            <label className="workflow-field">
              <span>Store <b>*</b></span>
              <select
                value={store?.id ?? ''}
                onChange={(event) => setStoreId(event.target.value)}
                required
              >
                {stores.map((record) => (
                  <option key={record.id} value={record.id}>{record.name}</option>
                ))}
              </select>
            </label>
            <label className="workflow-field">
              <span>Assigned counter</span>
              <input value={user?.display_name ?? ''} readOnly aria-readonly="true" />
              <small>The signed-in stocktake manager will record this session&#39;s counts.</small>
            </label>
            <div className="workflow-field stocktake-category-field">
              <span>Categories <b>*</b></span>
              <div className="stocktake-category-list">
                {categories.map((category) => (
                  <label key={category.id}>
                    <input
                      type="checkbox"
                      checked={categoryIds.includes(category.id)}
                      onChange={() => toggleCategory(category.id)}
                    />
                    <span>{category.name}</span>
                  </label>
                ))}
              </div>
            </div>
            <label className="workflow-field">
              <span>Session notes</span>
              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
          </div>
          <div className="stocktake-scope-summary">
            <strong>{selectedCategories.length} categories selected</strong>
            <span>Count lines and system snapshots are generated when the session is started.</span>
          </div>
          <div className="transaction-form-footer">
            <p>Creating a stocktake does not modify any stock balance.</p>
            <div>
              <Link className="inventory-button inventory-button--secondary" to="/stocktakes">Cancel</Link>
              <button
                className="inventory-button inventory-button--primary"
                type="submit"
                disabled={saving}
              >
                {saving ? 'Creating…' : 'Create session'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
