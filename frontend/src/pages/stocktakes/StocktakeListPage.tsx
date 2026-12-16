import { ClipboardCheck, Eye, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StocktakeStatusBadge } from '../../components/stocktake/StocktakeStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useStocktakes } from '../../context/useStocktakes'
import { usePermissions } from '../../context/usePermissions'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function StocktakeListPage() {
  const { stocktakes, isLoading, error } = useStocktakes()
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('stocktakes:manage')
  const counting = stocktakes.filter(
    (session) =>
      session.status === 'In Progress' &&
      session.first_counted_total < session.count_total,
  ).length
  const verifying = stocktakes.filter(
    (session) =>
      session.status === 'In Progress' &&
      session.first_counted_total === session.count_total &&
      session.verification_counted_total < session.count_total,
  ).length
  const completed = stocktakes.filter(
    (session) => session.status === 'Completed',
  ).length

  if (isLoading) {
    return <PageState kind="loading" title="Loading stocktake sessions" />
  }
  if (error) {
    return (
      <PageState
        kind="error"
        title="Stocktake sessions could not be loaded"
        description={error.message}
      />
    )
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY CONTROL</div>
          <h1>Stocktakes</h1>
          <p>Plan counts, monitor progress, and review verified count reports.</p>
        </div>
        {canManage && (
          <Link className="inventory-button inventory-button--primary" to="/stocktakes/new">
            <Plus size={15} /> Create stocktake
          </Link>
        )}
      </div>
      <PageState
        kind="success"
        title="Counts do not adjust inventory"
        description="Stocktake variances are report-only. A separate adjustment request, approval, and post are required to change a balance."
      />
      <div className="workflow-metric-grid">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Blind counts open</span>
          <strong>{counting}</strong>
          <small>System quantities remain hidden</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting verification</span>
          <strong>{verifying}</strong>
          <small>Second physical count required</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Completed reports</span>
          <strong>{completed}</strong>
          <small>No balance change from counts</small>
        </div>
      </div>
      <section className="transaction-panel stocktake-register">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">STOCKTAKE SESSIONS</span>
            <h2>Session register</h2>
            <p>{stocktakes.length} sessions from the CLZ API</p>
          </div>
        </div>
        {stocktakes.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table transaction-register-table">
              <thead>
                <tr>
                  <th scope="col">REFERENCE</th>
                  <th scope="col">STORE</th>
                  <th scope="col">CATEGORIES</th>
                  <th scope="col">ITEMS</th>
                  <th scope="col">COUNT PROGRESS</th>
                  <th scope="col">CREATED</th>
                  <th scope="col">STATUS</th>
                  <th scope="col">ACTION</th>
                </tr>
              </thead>
              <tbody>
                {stocktakes.map((session) => (
                  <tr key={session.id}>
                    <td><strong>{session.reference}</strong></td>
                    <td>{session.store_name}</td>
                    <td>{session.category_names.join(', ')}</td>
                    <td>{session.count_total}</td>
                    <td>
                      {session.first_counted_total}/{session.count_total} counted ·{' '}
                      {session.verification_counted_total}/{session.count_total} verified
                    </td>
                    <td>{formatDate(session.created_at)}</td>
                    <td><StocktakeStatusBadge status={session.status} /></td>
                    <td>
                      <Link className="workflow-table-action" to={`/stocktakes/${session.id}`}>
                        <Eye size={14} /> Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState
            kind="empty"
            title="No stocktake sessions"
            description="Create a session to assign counters and begin a blind physical count."
          />
        )}
      </section>
      <div className="stocktake-quick-links">
        {canManage && <Link to="/stocktakes/new"><ClipboardCheck size={15} /> New session</Link>}
        <Link to="/stock-adjustments">Stock adjustment workflow</Link>
      </div>
    </div>
  )
}
