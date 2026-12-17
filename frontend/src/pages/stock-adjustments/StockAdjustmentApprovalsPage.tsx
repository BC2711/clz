import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ShieldCheck, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StockAdjustmentStatusBadge } from '../../components/stocktake/StockAdjustmentStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { usePermissions } from '../../context/usePermissions'
import { useStockAdjustments } from '../../context/useStockAdjustments'
import {
  getPendingStockAdjustments,
  getStockAdjustment,
} from '../../services/api/stockControl'

function formatDate(value: string | null): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function StockAdjustmentApprovalsPage() {
  const {
    adjustments,
    isLoading,
    error: adjustmentsError,
    approveAdjustment,
    postAdjustment,
  } = useStockAdjustments()
  const { items, error: inventoryError } = useInventory()
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('stock_adjustments:manage')
  const pendingQuery = useQuery({
    queryKey: ['stock-adjustments', 'pending-approval'],
    queryFn: ({ signal }) => getPendingStockAdjustments(signal),
    enabled: hasPermission('stock_adjustments:approve'),
  })
  const [approvalComments, setApprovalComments] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmPostId, setConfirmPostId] = useState('')
  const [feedback, setFeedback] = useState<{ id: string; kind: 'error' | 'success'; message: string } | null>(null)
  const [globalNotice, setGlobalNotice] = useState('')
  const pending = pendingQuery.data ?? []
  const approved = adjustments.filter((record) => record.status === 'Approved')

  if (isLoading || pendingQuery.isLoading) {
    return <PageState kind="loading" title="Loading adjustment approvals" />
  }
  if (adjustmentsError || inventoryError || pendingQuery.error) {
    const error = adjustmentsError ?? inventoryError ?? pendingQuery.error
    return (
      <PageState
        kind="error"
        title="Adjustment approval data could not be loaded"
        description={error?.message}
      />
    )
  }

  const approve = async (id: string) => {
    setBusyId(id)
    setFeedback(null)
    try {
      const current = await getStockAdjustment(id)
      if (current.status !== 'Pending Approval') {
        throw new Error('This request is no longer pending approval. Refresh the page and review its current status.')
      }
      await approveAdjustment(id, approvalComments[id] ?? '')
      setFeedback({ id, kind: 'success', message: 'Approved by your authenticated account. Stock is unchanged until an adjustment manager posts it.' })
    } catch (requestError) {
      setFeedback({
        id,
        kind: 'error',
        message: requestError instanceof Error ? requestError.message : 'The adjustment could not be approved.',
      })
    } finally {
      setBusyId(null)
    }
  }

  const post = async (id: string) => {
    setBusyId(id)
    setFeedback(null)
    try {
      const current = await getStockAdjustment(id)
      if (current.status !== 'Approved') {
        throw new Error('This request is no longer approved and awaiting posting. Refresh the page and review its current status.')
      }
      const adjustment = await postAdjustment(id)
      setGlobalNotice(`${adjustment.reference} posted to the stock transaction ledger.`)
      setConfirmPostId('')
    } catch (requestError) {
      setFeedback({
        id,
        kind: 'error',
        message: requestError instanceof Error ? requestError.message : 'The approved adjustment could not be posted.',
      })
      setConfirmPostId('')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCK ADJUSTMENT · AUTHORISATION</div>
          <h1>Approvals and posting</h1>
          <p>Approve requests as an authorised user, then explicitly post approved changes.</p>
        </div>
      </div>
      <PageState
        kind="success"
        title="Approval and posting are separate"
        description="Only posting records the balance change in the stock ledger. The backend prevents the preparer from approving their own request."
      />
      {globalNotice && <div className="workflow-success" role="status">{globalNotice} <Link to="/stock-adjustments/history">View history</Link></div>}
      {feedback && (
        <div className={feedback.kind === 'error' ? 'workflow-error' : 'workflow-success'} role={feedback.kind === 'error' ? 'alert' : 'status'}>
          {feedback.message}
        </div>
      )}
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
          const item = items.find((record) => record.id === adjustment.item_id)
          const entryFeedback = feedback?.id === adjustment.id ? feedback : null
          return (
            <article className="transaction-panel stock-adjustment-approval-card" key={adjustment.id}>
              <div className="stock-adjustment-review-heading">
                <div><span className="transaction-kicker">{adjustment.reference}</span><h3>{item?.partNumber ?? adjustment.item_id} · {item?.description ?? '—'}</h3></div>
                <StockAdjustmentStatusBadge status={adjustment.status} />
              </div>
              <div className="stock-adjustment-review-values">
                <div><span>Previous balance</span><strong>{adjustment.previous_balance ?? '—'}</strong></div>
                <div><span>Proposed balance</span><strong>{adjustment.proposed_balance ?? '—'}</strong></div>
                <div><span>Prepared by</span><strong>{adjustment.prepared_by_display_name}</strong></div>
              </div>
              <p className="stock-adjustment-approval-reason"><strong>Reason:</strong> {adjustment.reason}</p>
              <div className="stock-adjustment-approval-action">
                <label className="workflow-field">
                  <span>Approval comments <small>Optional</small></span>
                  <input
                    value={approvalComments[adjustment.id] ?? ''}
                    onChange={(event) => setApprovalComments((current) => ({ ...current, [adjustment.id]: event.target.value }))}
                    maxLength={2000}
                  />
                </label>
                <button
                  className="inventory-button inventory-button--primary"
                  type="button"
                  disabled={busyId === adjustment.id}
                  onClick={() => void approve(adjustment.id)}
                >
                  <ShieldCheck size={15} /> {busyId === adjustment.id ? 'Approving…' : 'Approve request'}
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
          const item = items.find((record) => record.id === adjustment.item_id)
          const entryFeedback = feedback?.id === adjustment.id ? feedback : null
          const confirming = confirmPostId === adjustment.id
          return (
            <article className="transaction-panel stock-adjustment-approval-card" key={adjustment.id}>
              <div className="stock-adjustment-review-heading">
                <div>
                  <span className="transaction-kicker">{adjustment.reference} · Approved {formatDate(adjustment.approved_at)}</span>
                  <h3>{item?.partNumber ?? adjustment.item_id} · {item?.description ?? '—'}</h3>
                </div>
                <StockAdjustmentStatusBadge status={adjustment.status} />
              </div>
              <div className="stock-adjustment-review-values">
                <div><span>Previous balance</span><strong>{adjustment.previous_balance ?? '—'}</strong></div>
                <div><span>Proposed balance</span><strong>{adjustment.proposed_balance ?? '—'}</strong></div>
                <div><span>Current balance</span><strong>{item?.locations?.find((location) => location.storeId === adjustment.store_id && location.binLocationId === adjustment.bin_location_id)?.quantity ?? 'Unavailable'}</strong></div>
              </div>
              <div className="stock-adjustment-approval-history">
                <strong>Approval history</strong>
                <span>Prepared by {adjustment.prepared_by_display_name} · {formatDate(adjustment.created_at)}</span>
                <span>Approved by {adjustment.approved_by_display_name ?? 'Unavailable'} · {formatDate(adjustment.approved_at)}</span>
                <span>{adjustment.approval_comments || 'No approval comments recorded.'}</span>
              </div>
              {confirming ? (
                <div className="stock-adjustment-post-confirm" role="alert">
                  <p>Post this approved adjustment? The backend will change the selected stock balance from <strong>{adjustment.previous_balance}</strong> to <strong>{adjustment.proposed_balance}</strong> and record the ledger transaction.</p>
                  <div>
                    <button className="inventory-button inventory-button--secondary" type="button" disabled={busyId === adjustment.id} onClick={() => setConfirmPostId('')}>
                      <X size={14} /> Cancel
                    </button>
                    <button className="inventory-button inventory-button--primary" type="button" disabled={busyId === adjustment.id} onClick={() => void post(adjustment.id)}>
                      <Check size={14} /> {busyId === adjustment.id ? 'Posting…' : 'Confirm post'}
                    </button>
                  </div>
                </div>
              ) : canManage ? (
                <div className="stock-adjustment-approval-action stock-adjustment-post-action">
                  <span>Approved by {adjustment.approved_by_display_name ?? '—'} · Balance unchanged until posting.</span>
                  <button className="inventory-button inventory-button--primary" type="button" onClick={() => {
                    setFeedback(null)
                    setConfirmPostId(adjustment.id)
                  }}>
                    <Check size={15} /> Post approved adjustment
                  </button>
                </div>
              ) : (
                <div className="stock-adjustment-approval-action stock-adjustment-post-action">
                  <span>An adjustment manager must post this approved request.</span>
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
