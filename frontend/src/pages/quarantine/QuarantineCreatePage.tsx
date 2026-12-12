import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useQuarantine } from '../../context/useQuarantine'
import { useInventory } from '../../context/useInventory'
import {
  quarantineLocations,
  type QuarantineCondition,
} from '../../data/mockQuarantine'

const conditions: QuarantineCondition[] = [
  'Expired',
  'Damaged',
  'Obsolete',
  'Unwanted',
]

function isQuarantineCondition(value: string): value is QuarantineCondition {
  return conditions.some((condition) => condition === value)
}

export function QuarantineCreatePage() {
  const navigate = useNavigate()
  const { items } = useInventory()
  const { can } = useDemoRole()
  const { createRecord } = useQuarantine()
  const [itemId, setItemId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [condition, setCondition] = useState<QuarantineCondition>('Damaged')
  const [reason, setReason] = useState('')
  const [identifiedBy, setIdentifiedBy] = useState('')
  const [location, setLocation] = useState(quarantineLocations[0])
  const [error, setError] = useState('')
  const selectedItem = items.find((item) => item.id === itemId)

  if (!can('quarantine:identify')) {
    return (
      <div className="page workflow-page">
        <PageState
          kind="error"
          title="Stores access required"
          description="Only the Stores demo role can identify items for quarantine."
        />
      </div>
    )
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    const result = createRecord({
      itemId,
      quantity: Number(quantity),
      condition,
      reason,
      identifiedBy,
      quarantineLocation: location,
    })
    if (!result.ok) {
      setError(result.error)
      return
    }
    navigate(`/quarantine-disposal/${result.id}`, {
      state: { message: 'Identification recorded. No stock has moved yet.' },
    })
  }

  return (
    <div className="page workflow-page quarantine-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">QUARANTINE · IDENTIFICATION</div>
          <h1>Identify stock for quarantine</h1>
          <p>Record the item and reason. Stock remains available until the transfer is explicitly confirmed.</p>
        </div>
        <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal">
          <ArrowLeft size={15} /> Back to register
        </Link>
      </div>
      <div className="workflow-demo-label">Demo-only record · not persisted to an API</div>
      <form className="transaction-panel quarantine-form" onSubmit={submit}>
        {error && <div className="workflow-error" role="alert">{error}</div>}
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">IDENTIFICATION DETAILS</span>
            <h2>Item and condition</h2>
            <p>Only available stock may be transferred to the quarantine holding location.</p>
          </div>
        </div>
        <div className="transaction-form-grid quarantine-form-grid">
          <label className="workflow-field">
            <span>Item <b>*</b></span>
            <select required value={itemId} onChange={(event) => setItemId(event.target.value)}>
              <option value="">Select inventory item</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.partNumber} — {item.description} ({item.currentQuantity} {item.unit} available)
                </option>
              ))}
            </select>
          </label>
          <label className="workflow-field">
            <span>Quantity to quarantine <b>*</b></span>
            <input
              required
              type="number"
              min="1"
              max={selectedItem?.currentQuantity ?? undefined}
              step="1"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </label>
          <label className="workflow-field">
            <span>Condition <b>*</b></span>
            <select value={condition} onChange={(event) => { if (isQuarantineCondition(event.target.value)) setCondition(event.target.value) }}>
              {conditions.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="workflow-field">
            <span>Quarantine location <b>*</b></span>
            <select value={location} onChange={(event) => setLocation(event.target.value)}>
              {quarantineLocations.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="workflow-field">
            <span>Identifying officer <b>*</b></span>
            <input required value={identifiedBy} onChange={(event) => setIdentifiedBy(event.target.value)} />
          </label>
          <label className="workflow-field quarantine-form-grid__wide">
            <span>Reason for quarantine <b>*</b></span>
            <textarea required value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
        </div>
        {selectedItem && (
          <div className="workflow-notice quarantine-source-note">
            Source: {selectedItem.store} · {selectedItem.binLocation} · {selectedItem.currentQuantity} {selectedItem.unit} available.
          </div>
        )}
        <div className="requisition-form-footer">
          <span>Creating an identification record does not change any stock balance.</span>
          <div>
            <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal">Cancel</Link>
            <button className="inventory-button inventory-button--primary" type="submit">
              Record identification <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
