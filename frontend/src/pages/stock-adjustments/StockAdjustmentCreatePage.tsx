import { useState } from 'react'
import type { ChangeEvent } from 'react'
import { ArrowLeft, Paperclip } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockAdjustments } from '../../context/useStockAdjustments'

export function StockAdjustmentCreatePage() {
  const navigate = useNavigate()
  const { items } = useInventory()
  const { createAdjustment } = useStockAdjustments()
  const [itemId, setItemId] = useState(items[0]?.id ?? '')
  const [proposedBalance, setProposedBalance] = useState('')
  const [reason, setReason] = useState('')
  const [supportingRemarks, setSupportingRemarks] = useState('')
  const [preparedBy, setPreparedBy] = useState('')
  const [authorisedApprover, setAuthorisedApprover] = useState('')
  const [supportingDocuments, setSupportingDocuments] = useState<string[]>([])
  const [error, setError] = useState('')
  const item = items.find((record) => record.id === itemId)

  const selectDocuments = (event: ChangeEvent<HTMLInputElement>) => {
    setSupportingDocuments(
      Array.from(event.target.files ?? []).map((file) => file.name),
    )
  }

  const save = (submitForApproval: boolean) => {
    setError('')
    if (!item) return setError('Select an inventory item.')
    if (!proposedBalance.trim()) return setError('Enter the proposed new balance.')
    const newBalance = Number(proposedBalance)
    if (!Number.isSafeInteger(newBalance) || newBalance < 0) {
      return setError('The proposed new balance must be a non-negative whole number.')
    }
    if (newBalance === item.currentQuantity) {
      return setError('The proposed balance must differ from the current balance.')
    }
    if (!reason.trim()) return setError('Enter the reason for this adjustment.')
    if (!preparedBy.trim()) return setError('Enter the person preparing the adjustment.')
    if (!authorisedApprover.trim()) return setError('Enter the authorised approver.')

    const adjustment = createAdjustment({
      itemId: item.id,
      previousBalance: item.currentQuantity,
      proposedBalance: newBalance,
      reason: reason.trim(),
      supportingRemarks: supportingRemarks.trim(),
      supportingDocuments,
      preparedBy: preparedBy.trim(),
      authorisedApprover: authorisedApprover.trim(),
      preparedAt: new Date().toISOString(),
    }, submitForApproval)
    navigate('/stock-adjustments', {
      state: {
        message: submitForApproval
          ? `${adjustment.reference} submitted for approval. No stock balance has changed.`
          : `${adjustment.reference} saved as a draft. No stock balance has changed.`,
      },
    })
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · PREPARATION</div>
          <h1>Prepare adjustment request</h1>
          <p>Document a proposed balance change for independent review and approval.</p>
        </div>
        <span className="workflow-demo-label">DEMO · NOT SENT TO API</span>
      </div>
      <PageState
        kind="success"
        title="Preparing a request does not change stock"
        description="A named authorised approver must approve the request before a separate post action can update the in-memory demo balance."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      {items.length === 0 ? (
        <section className="transaction-panel">
          <PageState kind="error" title="No inventory items available" description="Add an inventory item before preparing an adjustment." />
          <Link className="inventory-button inventory-button--secondary" to="/stock-adjustments">
            <ArrowLeft size={15} /> Back to adjustments
          </Link>
        </section>
      ) : (
        <section className="transaction-panel stock-adjustment-form-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">REQUEST DETAILS</span>
              <h2>Proposed stock balance</h2>
            </div>
          </div>
          <div className="transaction-form-grid">
            <label className="workflow-field">
              <span>Item <b>*</b></span>
              <select value={itemId} onChange={(event) => {
                setItemId(event.target.value)
                setProposedBalance('')
              }}>
                {items.map((record) => <option key={record.id} value={record.id}>{record.partNumber} — {record.description}</option>)}
              </select>
            </label>
            <label className="workflow-field">
              <span>Previous balance</span>
              <input value={item?.currentQuantity ?? ''} readOnly aria-readonly="true" />
              <small>Captured from the current demo inventory when this request is prepared.</small>
            </label>
            <label className="workflow-field">
              <span>Proposed new balance <b>*</b></span>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={proposedBalance}
                onChange={(event) => setProposedBalance(event.target.value)}
                placeholder="Enter whole number"
              />
            </label>
            <label className="workflow-field">
              <span>Person preparing adjustment <b>*</b></span>
              <input value={preparedBy} onChange={(event) => setPreparedBy(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Authorised approver <b>*</b></span>
              <input value={authorisedApprover} onChange={(event) => setAuthorisedApprover(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Reason <b>*</b></span>
              <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
            </label>
            <label className="workflow-field">
              <span>Supporting remarks</span>
              <textarea rows={3} value={supportingRemarks} onChange={(event) => setSupportingRemarks(event.target.value)} />
            </label>
            <div className="workflow-field stock-adjustment-attachments">
              <span>Supporting documents</span>
              <label className="stock-adjustment-file-input">
                <Paperclip size={15} />
                <span>Select documents</span>
                <input type="file" multiple onChange={selectDocuments} />
              </label>
              {supportingDocuments.length > 0 && (
                <ul>{supportingDocuments.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}</ul>
              )}
              <small>Demo only: file names are shown; files are not uploaded or persisted.</small>
            </div>
          </div>
          <div className="stocktake-variance-note">
            <strong>Preparation time is recorded when the request is saved.</strong>
            <span>Drafts and requests are temporary demo records and reset after reload.</span>
          </div>
          <div className="transaction-form-footer">
            <p>Approval and posting are separate steps. A draft or pending request cannot change a balance.</p>
            <div>
              <Link className="inventory-button inventory-button--secondary" to="/stock-adjustments">Cancel</Link>
              <button className="inventory-button inventory-button--secondary" type="button" onClick={() => save(false)}>Save draft</button>
              <button className="inventory-button inventory-button--primary" type="button" onClick={() => save(true)}>Submit for approval</button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
