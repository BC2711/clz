import { useState } from 'react'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useProcurement } from '../../context/useProcurement'
import { useInventory } from '../../context/useInventory'
import { requisitionDepartments } from '../../data/mockRequisitions'

interface DraftLine {
  key: string
  itemId: string
  quantity: string
  estimatedUnitCostZmw: string
}

export function PurchaseRequestCreatePage() {
  const navigate = useNavigate()
  const { items } = useInventory()
  const { createPurchaseRequest } = useProcurement()
  const [department, setDepartment] = useState(requisitionDepartments[0] ?? '')
  const [requestedBy, setRequestedBy] = useState('')
  const [businessNeed, setBusinessNeed] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([
    {
      key: 'request-line-1',
      itemId: items[0]?.id ?? '',
      quantity: '1',
      estimatedUnitCostZmw: '',
    },
  ])
  const [error, setError] = useState('')

  const updateLine = (key: string, change: Partial<DraftLine>) => {
    setLines((current) =>
      current.map((line) => line.key === key ? { ...line, ...change } : line),
    )
  }

  const saveDraft = () => {
    setError('')
    if (!department) return setError('Select a requesting department.')
    if (!requestedBy.trim()) return setError('Enter the requester name.')
    if (!businessNeed.trim()) return setError('Describe the business need.')
    if (!lines.length) return setError('Add at least one request line.')
    const invalidLine = lines.find(
      (line) =>
        !line.itemId ||
        !Number.isSafeInteger(Number(line.quantity)) ||
        Number(line.quantity) <= 0 ||
        !line.estimatedUnitCostZmw.trim() ||
        !Number.isFinite(Number(line.estimatedUnitCostZmw)) ||
        Number(line.estimatedUnitCostZmw) < 0,
    )
    if (invalidLine) {
      return setError('Each request line needs an item, positive whole quantity, and non-negative estimated unit cost.')
    }

    const result = createPurchaseRequest({
      department,
      requestedBy: requestedBy.trim(),
      businessNeed: businessNeed.trim(),
      lines: lines.map((line) => ({
        itemId: line.itemId,
        quantity: Number(line.quantity),
        estimatedUnitCostZmw: Number(line.estimatedUnitCostZmw),
      })),
    })
    if (!result.ok) {
      setError(result.error)
      return
    }
    navigate(`/purchase-requests/${result.request.id}`)
  }

  return (
    <div className="page workflow-page procurement-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">PROCUREMENT · PURCHASE REQUEST</div>
          <h1>New purchase request</h1>
          <p>Prepare an itemized request with an indicative estimate for Finance review.</p>
        </div>
        <span className="workflow-demo-label">DEMO · CURRENT TAB ONLY</span>
      </div>
      <PageState
        kind="success"
        title="Estimates are not supplier quotations"
        description="Enter planning estimates only. Create the purchase request as a draft, then submit it from its detail page when ready."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {items.length === 0 ? (
        <section className="transaction-panel"><PageState kind="error" title="No inventory catalogue items" description="Add catalogue items before creating a purchase request." /></section>
      ) : (
        <section className="transaction-panel">
          <div className="transaction-panel-heading">
            <div><span className="transaction-kicker">REQUEST DETAILS</span><h2>Request information</h2></div>
          </div>
          <div className="transaction-form-grid">
            <label className="workflow-field">
              <span>Department <b>*</b></span>
              <select value={department} onChange={(event) => setDepartment(event.target.value)}>
                {requisitionDepartments.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="workflow-field">
              <span>Requested by <b>*</b></span>
              <input value={requestedBy} onChange={(event) => setRequestedBy(event.target.value)} />
            </label>
            <label className="workflow-field purchase-request-need">
              <span>Business need <b>*</b></span>
              <textarea rows={3} value={businessNeed} onChange={(event) => setBusinessNeed(event.target.value)} />
            </label>
          </div>
          <div className="purchase-request-lines-heading">
            <div><span className="transaction-kicker">REQUEST LINES</span><h3>Items and estimates</h3></div>
            <button
              className="inventory-button inventory-button--secondary"
              type="button"
              onClick={() => setLines((current) => [
                ...current,
                {
                  key: `request-line-${Date.now()}`,
                  itemId: items[0]?.id ?? '',
                  quantity: '1',
                  estimatedUnitCostZmw: '',
                },
              ])}
            >
              <Plus size={14} /> Add item
            </button>
          </div>
          <div className="transaction-table-scroll">
            <table className="transaction-table purchase-request-lines-table">
              <thead>
                <tr>
                  <th scope="col">ITEM</th>
                  <th scope="col">QUANTITY</th>
                  <th scope="col">EST. UNIT COST (ZMW)</th>
                  <th scope="col">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={line.key}>
                    <td>
                      <label className="sr-only" htmlFor={`${line.key}-item`}>Request item {index + 1}</label>
                      <select id={`${line.key}-item`} value={line.itemId} onChange={(event) => updateLine(line.key, { itemId: event.target.value })}>
                        {items.map((item) => <option key={item.id} value={item.id}>{item.partNumber} — {item.description}</option>)}
                      </select>
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.key}-quantity`}>Requested quantity {index + 1}</label>
                      <input id={`${line.key}-quantity`} type="number" min="1" step="1" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} />
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.key}-cost`}>Estimated unit cost ZMW {index + 1}</label>
                      <input id={`${line.key}-cost`} type="number" min="0" step="0.01" value={line.estimatedUnitCostZmw} onChange={(event) => updateLine(line.key, { estimatedUnitCostZmw: event.target.value })} placeholder="Enter estimate" />
                    </td>
                    <td>
                      <button className="workflow-table-action workflow-table-action--danger" type="button" disabled={lines.length <= 1} aria-label={`Remove request line ${index + 1}`} onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}>
                        <Trash2 size={14} /> Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="transaction-form-footer">
            <p>Saving creates an in-memory draft only. It is not submitted for review until you choose Submit on the detail page.</p>
            <div>
              <Link className="inventory-button inventory-button--secondary" to="/purchase-requests"><ArrowLeft size={14} /> Cancel</Link>
              <button className="inventory-button inventory-button--primary" type="button" onClick={saveDraft}>Save draft</button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
