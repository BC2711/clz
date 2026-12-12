import { ClipboardCheck, Eye, PencilLine } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { StocktakeStatusBadge } from '../../components/stocktake/StocktakeStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStocktakes } from '../../context/useStocktakes'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export function StocktakeSessionPage() {
  const { stocktakeId } = useParams()
  const { stocktakes } = useStocktakes()
  const { items } = useInventory()
  const session = stocktakes.find((record) => record.id === stocktakeId)

  if (!session) {
    return (
      <div className="page workflow-page stock-control-page">
        <PageState kind="error" title="Stocktake session not found" description="Return to the session register and choose an existing stocktake." />
        <Link className="inventory-button inventory-button--secondary" to="/stocktakes">Stocktake register</Link>
      </div>
    )
  }

  const firstCounted = session.lines.filter((line) => line.physicalCount !== null).length
  const secondCounted = session.lines.filter((line) => line.verificationCount !== null).length
  const firstProgress = Math.round((firstCounted / Math.max(session.lines.length, 1)) * 100)
  const secondProgress = Math.round((secondCounted / Math.max(session.lines.length, 1)) * 100)
  const nextPath =
    session.status === 'Counting'
      ? `/stocktakes/${session.id}/blind-count`
      : session.status === 'Verification'
        ? `/stocktakes/${session.id}/verify`
        : `/stocktakes/${session.id}/report`
  const nextLabel =
    session.status === 'Counting'
      ? 'Open blind count'
      : session.status === 'Verification'
        ? 'Open second count'
        : 'View stocktake report'

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCKTAKE PROGRESS</div>
          <h1>{session.reference}</h1>
          <p>{session.store} · Created {formatDate(session.createdAt)}</p>
        </div>
        <StocktakeStatusBadge status={session.status} />
      </div>
      <PageState
        kind="success"
        title="Progress only — no stock changes"
        description="This dashboard tracks count completion. Any variance requires a separately prepared, approved, and posted stock adjustment."
      />
      <div className="stocktake-session-meta transaction-panel">
        <div><span>Store</span><strong>{session.store}</strong></div>
        <div><span>Categories</span><strong>{session.categories.join(', ')}</strong></div>
        <div><span>Created by</span><strong>{session.createdBy}</strong></div>
        <div><span>Assigned counters</span><strong>{session.counters.join(', ')}</strong></div>
      </div>
      <div className="stocktake-progress-grid">
        <div className="stocktake-progress-card">
          <div><strong>Blind first count</strong><span>{firstCounted} / {session.lines.length} items</span></div>
          <progress value={firstProgress} max="100" aria-label="Blind first count progress" />
          <small>System quantities are not shown to counters.</small>
        </div>
        <div className="stocktake-progress-card">
          <div><strong>Second count verification</strong><span>{secondCounted} / {session.lines.length} items</span></div>
          <progress value={secondProgress} max="100" aria-label="Second count progress" />
          <small>System quantities appear only after the blind count is submitted.</small>
        </div>
      </div>
      <section className="transaction-panel stocktake-session-lines">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">COUNT SCOPE</span>
            <h2>Items in session</h2>
            <p>Progress values show entered counts only; no system balances are displayed here.</p>
          </div>
          <Link className="inventory-button inventory-button--primary" to={nextPath}>
            {session.status === 'Counting' ? <PencilLine size={15} /> : <Eye size={15} />}
            {nextLabel}
          </Link>
        </div>
        <div className="transaction-table-scroll">
          <table className="transaction-table transaction-register-table">
            <thead>
              <tr>
                <th scope="col">PART NUMBER</th>
                <th scope="col">DESCRIPTION</th>
                <th scope="col">CATEGORY</th>
                <th scope="col">BIN</th>
                <th scope="col">FIRST COUNT</th>
                <th scope="col">SECOND COUNT</th>
              </tr>
            </thead>
            <tbody>
              {session.lines.map((line) => {
                const item = items.find((record) => record.id === line.itemId)
                return (
                  <tr key={line.id}>
                    <td><strong>{item?.partNumber ?? 'Item unavailable'}</strong></td>
                    <td>{item?.description ?? '—'}</td>
                    <td>{item?.category ?? '—'}</td>
                    <td>{item?.binLocation ?? '—'}</td>
                    <td>{line.physicalCount === null ? 'Not counted' : 'Count entered'}</td>
                    <td>{line.verificationCount === null ? 'Not verified' : 'Count entered'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <div className="stocktake-quick-links">
        <Link to="/stocktakes"><ClipboardCheck size={15} /> All stocktakes</Link>
        {session.status === 'Completed' && <Link to={`/stocktakes/${session.id}/report`}>Open report</Link>}
      </div>
    </div>
  )
}
