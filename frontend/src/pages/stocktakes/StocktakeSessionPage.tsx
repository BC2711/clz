import { useState } from 'react'
import { ClipboardCheck, Eye, PencilLine } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { StocktakeStatusBadge } from '../../components/stocktake/StocktakeStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useStocktakes } from '../../context/useStocktakes'
import { getStocktake, getStocktakeHistory } from '../../services/api/stockControl'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function StocktakeSessionPage() {
  const { stocktakeId } = useParams()
  const navigate = useNavigate()
  const {
    stocktakes,
    isLoading,
    error: stocktakesError,
    startStocktake,
    completeStocktake,
  } = useStocktakes()
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('stocktakes:manage')
  const canVerify = hasPermission('stocktakes:verify')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const sessionQuery = useQuery({
    queryKey: ['stocktakes', stocktakeId, 'detail'],
    queryFn: ({ signal }) => getStocktake(stocktakeId!, signal),
    enabled: Boolean(stocktakeId),
  })
  const session = sessionQuery.data ?? stocktakes.find((record) => record.id === stocktakeId)
  const historyQuery = useQuery({
    queryKey: ['stocktakes', stocktakeId, 'history'],
    queryFn: ({ signal }) => getStocktakeHistory(stocktakeId!, signal),
    enabled: Boolean(stocktakeId && session),
  })

  if (isLoading || sessionQuery.isLoading) {
    return <PageState kind="loading" title="Loading stocktake session" />
  }
  if (stocktakesError || sessionQuery.error) {
    return (
      <PageState
        kind="error"
        title="Stocktake session could not be loaded"
        description={(stocktakesError ?? sessionQuery.error)?.message}
      />
    )
  }
  if (!session) {
    return (
      <div className="page workflow-page stock-control-page">
        <PageState
          kind="error"
          title="Stocktake session not found"
          description="Return to the session register and choose an existing stocktake."
        />
        <Link className="inventory-button inventory-button--secondary" to="/stocktakes">Stocktake register</Link>
      </div>
    )
  }

  const firstProgress = Math.round(
    (session.first_counted_total / Math.max(session.count_total, 1)) * 100,
  )
  const verificationProgress = Math.round(
    (session.verification_counted_total / Math.max(session.count_total, 1)) * 100,
  )
  const firstComplete = session.first_counted_total === session.count_total
  const verificationComplete =
    session.verification_counted_total === session.count_total

  const start = async () => {
    setBusy(true)
    setActionError('')
    try {
      await startStocktake(session.id)
      navigate(`/stocktakes/${session.id}/blind-count`)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The stocktake could not be started.')
    } finally {
      setBusy(false)
    }
  }

  const close = async () => {
    setBusy(true)
    setActionError('')
    try {
      await completeStocktake(session.id)
      navigate(`/stocktakes/${session.id}/report`)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The stocktake could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const nextPath =
    session.status === 'Completed'
      ? `/stocktakes/${session.id}/report`
      : !firstComplete
        ? `/stocktakes/${session.id}/blind-count`
        : `/stocktakes/${session.id}/verify`

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCKTAKE PROGRESS</div>
          <h1>{session.reference}</h1>
          <p>{session.store_name} · Created {formatDate(session.created_at)}</p>
        </div>
        <StocktakeStatusBadge status={session.status} />
      </div>
      <PageState
        kind="success"
        title="Progress only — no stock changes"
        description="This dashboard tracks counts. Any variance requires a separately prepared, approved, and posted stock adjustment."
      />
      {actionError && <div className="workflow-error" role="alert">{actionError}</div>}
      <div className="stocktake-session-meta transaction-panel">
        <div><span>Store</span><strong>{session.store_name}</strong></div>
        <div><span>Categories</span><strong>{session.category_names.join(', ')}</strong></div>
        <div><span>Created by</span><strong>{session.created_by_display_name ?? '—'}</strong></div>
        <div><span>Assigned counters</span><strong>{session.counter_names.join(', ')}</strong></div>
        <div><span>Session notes</span><strong>{session.notes || '—'}</strong></div>
      </div>
      <div className="stocktake-progress-grid">
        <div className="stocktake-progress-card">
          <div><strong>Blind first count</strong><span>{session.first_counted_total} / {session.count_total} items</span></div>
          <progress value={firstProgress} max="100" aria-label="Blind first count progress" />
          <small>System quantities are not returned by the blind-count API.</small>
        </div>
        <div className="stocktake-progress-card">
          <div><strong>Verification count</strong><span>{session.verification_counted_total} / {session.count_total} items</span></div>
          <progress value={verificationProgress} max="100" aria-label="Verification count progress" />
          <small>System quantities are available only in the verification workflow.</small>
        </div>
      </div>
      <section className="transaction-panel stocktake-session-lines">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">COUNT SCOPE</span>
            <h2>Items in session</h2>
            <p>{session.count_total} count lines · source data from the active stocktake snapshot</p>
          </div>
          {(session.status === 'Draft' ||
            (session.status === 'In Progress' && !firstComplete)) &&
          canManage ? (
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              disabled={busy}
              onClick={() => void start()}
            >
              <PencilLine size={15} />
              {busy
                ? 'Preparing count sheet…'
                : session.status === 'Draft'
                  ? 'Start and assign counts'
                  : 'Assign unassigned counts'}
            </button>
          ) : session.status === 'In Progress' && firstComplete && !verificationComplete && canVerify ? (
            <Link className="inventory-button inventory-button--primary" to={nextPath}>
              <Eye size={15} /> Open verification
            </Link>
          ) : session.status === 'In Progress' && verificationComplete && canManage ? (
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              disabled={busy}
              onClick={() => void close()}
            >
              <ClipboardCheck size={15} /> {busy ? 'Completing…' : 'Complete stocktake'}
            </button>
          ) : session.status === 'Completed' ? (
            <Link className="inventory-button inventory-button--primary" to={nextPath}>
              <Eye size={15} /> View report
            </Link>
          ) : null}
        </div>
        <PageState
          kind="success"
          title={`Backend status: ${session.status}`}
          description={
            session.status === 'Draft'
              ? 'The session has no count snapshot until it is started.'
              : session.status === 'Completed'
                ? 'All count results are recorded. Closing did not change inventory.'
                : 'The workflow phase is determined by completed first-count and verification lines.'
          }
        />
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">SESSION HISTORY</span>
            <h2>Audit events</h2>
          </div>
        </div>
        {historyQuery.isPending ? (
          <PageState kind="loading" title="Loading stocktake history" />
        ) : historyQuery.error ? (
          <PageState kind="error" title="Stocktake history could not be loaded" description={historyQuery.error.message} />
        ) : historyQuery.data?.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table">
              <thead>
                <tr><th scope="col">EVENT</th><th scope="col">ACTOR</th><th scope="col">DATE</th><th scope="col">DETAILS</th></tr>
              </thead>
              <tbody>
                {historyQuery.data.map((event) => (
                  <tr key={event.id}>
                    <td>{event.action}</td>
                    <td>{event.actor_display_name ?? 'System'}</td>
                    <td>{formatDate(event.created_at)}</td>
                    <td>{event.after_data ? JSON.stringify(event.after_data) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState kind="empty" title="No audit events" />
        )}
      </section>
      <div className="stocktake-quick-links">
        <Link to="/stocktakes"><ClipboardCheck size={15} /> All stocktakes</Link>
        {session.status === 'Completed' && <Link to={`/stocktakes/${session.id}/report`}>Open report</Link>}
      </div>
    </div>
  )
}
