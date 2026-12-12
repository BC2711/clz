import { useState } from 'react'
import { Check, ShieldCheck, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStockAdjustments } from '../../context/useStockAdjustments'

function formatDate(value: string | undefined): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function StockAdjustmentApprovalsPage() {
  const { adjustments, approveAdjustment, postAdjustment } = useStockAdjustments()
  const { items } = useInventory()
  const [approverNames, setApproverNames] = useState<Record<string, string>>({})
  const [confirmPostId, setConfirmPostId] = useState('')
  const [feedback, setFeedback] = useState<{ id: string; kind: 'error' | 'success'; message: string } | null>(null)
  const [globalNotice, setGlobalNotice] = useState('')
  const pending = adjustments.filter((record) => record.status === 'Pending Approval')
  const approved = adjustments.filter((record) => record.status === 'Approved')

  const approve = (id: string) => {
    const result = approveAdjustment(id, approverNames[id] ?? '')
    if (!result.ok) {
      setFeedback({ id, kind: 'error', message: result.error })
      return
    }
    setFeedback({ id, kind: 'success', message: 'Approved. The inventory balance is still unchanged until it is explicitly posted.' })
  }

  const post = (id: string) => {
    const result = postAdjustment(id)
    if (!result.ok) {
      setFeedback({ id, kind: 'error', message: result.error })
      setConfirmPostId('')
      return
    }
    setGlobalNotice('Adjustment posted. The in-memory demo inventory balance now reflects the approved proposed quantity.')
    setConfirmPostId('')
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · AUTHORISATION</div>
          <h1>Approvals and posting</h1>
          <p>Approve requests as the named authorised approver, then explicitly post approved changes.</p>
        </div>
        <span className="workflow-demo-label">APPROVE ≠ POST</span>
      </div>
      <PageState
        kind="success"
        title="Only posting changes a demo balance"
        description="Approval records authorisation only. Posting is a separate, confirmed action and checks that the current balance still matches the request's previous balance."
      />
      {globalNotice && <div className="workflow-success" role="status">{globalNotice} <Link to="/stock-adjustments/history">View history</Link></div>}
      <div className="stocktake-quick-links stock-adjustment-links">
        <Link to="/stock-adjustments/review">Review request details</Link>
        <Link to="/stock-adjustments/history">View adjustment history</Link>
      </div>
      <section className="stock-adjustment-approval-section">
        <div className="stock-adjustment-section-heading">
          <div><span className="transaction-kicker">AUTHORISATION REQUIRED</span><h2>Pending approval ({pending.length})</h2></div>
        </div>
        {pending.length === 0 ? (
          <div className="transaction-panel"><PageState kind="empty" title="No pending approval requests" description="Submitted adjustments will appear here." /></div>
        ) : pending.map((adjustment) => {
          const item = items.find((record) => record.id === adjustment.itemId)
          const entryFeedback = feedback?.id === adjustment.id ? feedback : null
          return (
            <article className="transaction-panel stock-adjustment-approval-card" key={adjustment.id}>
              <div className="stock-adjustment-review-heading">
                <div><span className="transaction-kicker">{adjustment.reference}</span><h3>{item?.partNumber ?? 'Item unavailable'} · {item?.description ?? '—'}</h3></div>
                <StockAdjustmentStatusBadge status={adjustment.status} />
              </div>
              <div className="stock-adjustment-review-values">
                <div><span>Previous balance</span><strong>{adjustment.previousBalance}</strong></div>
                <div><span>Proposed balance</span><strong>{adjustment.proposedBalance}</strong></div>
                <div><span>Prepared by</span><strong>{adjustment.preparedBy}</strong></div>
              </div>
              <p className="stock-adjustment-approval-reason"><strong>Reason:</strong> {adjustment.reason}</p>
              <div className="stock-adjustment-approval-action">
                <label className="workflow-field">
                  <span>Authorised approver: {adjustment.authorisedApprover}</span>
                  <input
                    value={approverNames[adjustment.id] ?? ''}
                    onChange={(event) => setApproverNames((current) => ({ ...current, [adjustment.id]: event.target.value }))}
                    placeholder="Enter your name to approve"
                  />
                </label>
                <button className="inventory-button inventory-button--primary" type="button" onClick={() => approve(adjustment.id)}>
                  <ShieldCheck size={15} /> Approve request
                </button>
              </div>
              {entryFeedback && (
                <div className={entryFeedback.kind === 'error' ? 'workflow-error' : 'workflow-success'} role={entryFeedback.kind === 'error' ? 'alert' : 'status'}>
                  {entryFeedback.message}
                </div>
              )}
            </article>
          )
        })}
      </section>
      <section className="stock-adjustment-approval-section">
        <div className="stock-adjustment-section-heading">
          <div><span className="transaction-kicker">EXPLICIT STOCK CHANGE</span><h2>Approved, not posted ({approved.length})</h2></div>
        </div>
        {approved.length === 0 ? (
          <div className="transaction-panel"><PageState kind="empty" title="No approved adjustments awaiting posting" description="After approval, the request will appear here. Approval alone never changes inventory." /></div>
        ) : approved.map((adjustment) => {
          const item = items.find((record) => record.id === adjustment.itemId)
          const entryFeedback = feedback?.id === adjustment.id ? feedback : null
          const confirming = confirmPostId === adjustment.id
          return (
            <article className="transaction-panel stock-adjustment-approval-card" key={adjustment.id}>
              <div className="stock-adjustment-review-heading">
                <div><span className="transaction-kicker">{adjustment.reference} · Approved {formatDate(adjustment.approvedAt)}</span><h3>{item?.partNumber ?? 'Item unavailable'} · {item?.description ?? '—'}</h3></div>
                <StockAdjustmentStatusBadge status={adjustment.status} />
              </div>
              <div className="stock-adjustment-review-values">
                <div><span>Previous balance</span><strong>{adjustment.previousBalance}</strong></div>
                <div><span>Proposed balance</span><strong>{adjustment.proposedBalance}</strong></div>
                <div><span>Current demo balance</span><strong>{item?.currentQuantity ?? 'Unavailable'}</strong></div>
              </div>
              {confirming ? (
                <div className="stock-adjustment-post-confirm" role="alert">
                  <p>Post this approved adjustment? The demo balance for <strong>{item?.partNumber}</strong> will change from {adjustment.previousBalance} to {adjustment.proposedBalance}. This action is recorded in this tab only.</p>
                  <div>
                    <button className="inventory-button inventory-button--secondary" type="button" onClick={() => setConfirmPostId('')}>
                      <X size={14} /> Cancel
                    </button>
                    <button className="inventory-button inventory-button--primary" type="button" onClick={() => post(adjustment.id)}>
                      <Check size={14} /> Confirm post
                    </button>
                  </div>
                </div>
              ) : (
                <div className="stock-adjustment-approval-action stock-adjustment-post-action">
                  <span>Approved by {adjustment.approvedBy ?? '—'} · Balance unchanged until posting.</span>
                  <button className="inventory-button inventory-button--primary" type="button" onClick={() => {
                    setFeedback(null)
                    setConfirmPostId(adjustment.id)
                  }}>
                    <Check size={15} /> Post approved adjustment
                  </button>
                </div>
              )}
              {entryFeedback && (
                <div className={entryFeedback.kind === 'error' ? 'workflow-error' : 'workflow-success'} role={entryFeedback.kind === 'error' ? 'alert' : 'status'}>
                  {entryFeedback.message}
                </div>
              )}
            </article>
          )
        })}
      </section>
    </div>
  )
}
