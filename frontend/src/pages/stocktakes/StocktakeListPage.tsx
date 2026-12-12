import { ClipboardCheck, Eye, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StocktakeStatusBadge } from '../../components/stocktake/StocktakeStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useStocktakes } from '../../context/useStocktakes'
import { useInventory } from '../../context/useInventory'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function StocktakeListPage() {
  const { stocktakes } = useStocktakes()
  const { items } = useInventory()
  const counting = stocktakes.filter((session) => session.status === 'Counting').length
  const verifying = stocktakes.filter((session) => session.status === 'Verification').length
  const completed = stocktakes.filter((session) => session.status === 'Completed').length

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY CONTROL</div>
          <h1>Stocktakes</h1>
          <p>Plan counts, monitor progress, and review verified count reports.</p>
        </div>
        <span className="workflow-demo-label">DEMO WORKFLOW</span>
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
            <p>{stocktakes.length} sessions · illustrative data and current-tab demo sessions</p>
          </div>
          <Link className="inventory-button inventory-button--primary" to="/stocktakes/new">
            <Plus size={15} /> Create stocktake
          </Link>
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
                {stocktakes.map((session) => {
                  const counted = session.lines.filter(
                    (line) => line.physicalCount !== null,
                  ).length
                  const verified = session.lines.filter(
                    (line) => line.verificationCount !== null,
                  ).length
                  return (
                    <tr key={session.id}>
                      <td><strong>{session.reference}</strong></td>
                      <td>{session.store}</td>
                      <td>{session.categories.join(', ')}</td>
                      <td>{session.lines.length}</td>
                      <td>{counted}/{session.lines.length} counted · {verified}/{session.lines.length} verified</td>
                      <td>{formatDate(session.createdAt)}</td>
                      <td><StocktakeStatusBadge status={session.status} /></td>
                      <td>
                        <Link className="workflow-table-action" to={`/stocktakes/${session.id}`}>
                          <Eye size={14} /> Open
                        </Link>
                      </td>
                    </tr>
                  )
                })}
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
        {items.length === 0 && (
          <div className="workflow-error" role="alert">
            Inventory items are unavailable; a stocktake cannot be created without countable items.
          </div>
        )}
      </section>
      <div className="stocktake-quick-links">
        <Link to="/stocktakes/new"><ClipboardCheck size={15} /> New session</Link>
        <Link to="/stock-adjustments">Stock adjustment workflow</Link>
      </div>
    </div>
  )
}
