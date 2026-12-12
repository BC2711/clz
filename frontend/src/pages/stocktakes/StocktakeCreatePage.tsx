import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Plus, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStocktakes } from '../../context/useStocktakes'
import { inventoryCategories, inventoryStores } from '../../data/mockInventory'

export function StocktakeCreatePage() {
  const navigate = useNavigate()
  const { items } = useInventory()
  const { createStocktake } = useStocktakes()
  const [store, setStore] = useState(inventoryStores[0] ?? '')
  const [categories, setCategories] = useState<string[]>([])
  const [counters, setCounters] = useState([''])
  const [createdBy, setCreatedBy] = useState('')
  const [error, setError] = useState('')

  const availableCategories = useMemo(
    () => inventoryCategories.filter((category) =>
      items.some((item) => item.store === store && item.category === category),
    ),
    [items, store],
  )
  const includedItems = items.filter(
    (item) => item.store === store && categories.includes(item.category),
  )

  const toggleCategory = (category: string) => {
    setCategories((current) =>
      current.includes(category)
        ? current.filter((value) => value !== category)
        : [...current, category],
    )
  }

  const saveSession = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const assignedCounters = counters.map((counter) => counter.trim()).filter(Boolean)
    if (!store) return setError('Select a store.')
    if (categories.length === 0) return setError('Select at least one category.')
    if (includedItems.length === 0) return setError('No inventory items match this store and category selection.')
    if (assignedCounters.length === 0) return setError('Assign at least one stock counter.')
    if (!createdBy.trim()) return setError('Enter the person creating this session.')

    const session = createStocktake({
      store,
      categories,
      counters: assignedCounters,
      createdBy: createdBy.trim(),
      itemIds: includedItems.map((item) => item.id),
    })
    navigate(`/stocktakes/${session.id}`)
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCKTAKE SETUP</div>
          <h1>Create stocktake session</h1>
          <p>Choose the scope and assign counters before opening the blind count.</p>
        </div>
        <span className="workflow-demo-label">DEMO WORKFLOW</span>
      </div>
      <PageState
        kind="success"
        title="First count is blind"
        description="Assigned counters will not see system quantities. Verification reveals the system balance only after the blind count is submitted."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {items.length === 0 ? (
        <section className="transaction-panel">
          <PageState kind="error" title="No inventory to count" description="Add inventory records before creating a stocktake session." />
          <Link className="inventory-button inventory-button--secondary" to="/stocktakes">
            <ArrowLeft size={15} /> Back to stocktakes
          </Link>
        </section>
      ) : (
        <form className="transaction-panel stocktake-setup-form" onSubmit={saveSession} noValidate>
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
                value={store}
                onChange={(event) => {
                  setStore(event.target.value)
                  setCategories([])
                }}
              >
                {inventoryStores.map((location) => <option key={location}>{location}</option>)}
              </select>
            </label>
            <label className="workflow-field">
              <span>Created by <b>*</b></span>
              <input value={createdBy} onChange={(event) => setCreatedBy(event.target.value)} />
            </label>
            <div className="workflow-field stocktake-category-field">
              <span>Categories <b>*</b></span>
              <div className="stocktake-category-list">
                {availableCategories.length ? availableCategories.map((category) => (
                  <label key={category}>
                    <input
                      type="checkbox"
                      checked={categories.includes(category)}
                      onChange={() => toggleCategory(category)}
                    />
                    <span>{category}</span>
                  </label>
                )) : <p>No categories are available for this store.</p>}
              </div>
            </div>
            <div className="workflow-field stocktake-counters-field">
              <span>Assigned stock counters <b>*</b></span>
              <div className="stocktake-counter-list">
                {counters.map((counter, index) => (
                  <div className="stocktake-counter-row" key={`counter-${index}`}>
                    <label className="sr-only" htmlFor={`counter-${index}`}>Counter {index + 1} name</label>
                    <input
                      id={`counter-${index}`}
                      value={counter}
                      placeholder="Counter name"
                      onChange={(event) => setCounters((current) =>
                        current.map((value, row) => row === index ? event.target.value : value),
                      )}
                    />
                    <button
                      className="icon-button"
                      type="button"
                      aria-label={`Remove counter ${index + 1}`}
                      disabled={counters.length === 1}
                      onClick={() => setCounters((current) => current.filter((_, row) => row !== index))}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
                <button className="inventory-button inventory-button--secondary" type="button" onClick={() => setCounters((current) => [...current, ''])}>
                  <Plus size={14} /> Add counter
                </button>
              </div>
            </div>
          </div>
          <div className="stocktake-scope-summary">
            <strong>{includedItems.length} items in this session</strong>
            <span>Only items matching the selected store and categories will be included. System stock remains hidden during first count.</span>
          </div>
          <div className="transaction-form-footer">
            <p>The session is created in this tab only; completing counts will not change balances.</p>
            <div>
              <Link className="inventory-button inventory-button--secondary" to="/stocktakes">Cancel</Link>
              <button className="inventory-button inventory-button--primary" type="submit">Create session</button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
