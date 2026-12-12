import { useState } from 'react'
import { ArrowLeft, CheckCheck } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStocktakes } from '../../context/useStocktakes'

export function BlindStocktakePage() {
  const navigate = useNavigate()
  const { stocktakeId } = useParams()
  const { items } = useInventory()
  const { stocktakes, updateBlindCount, submitBlindCount } = useStocktakes()
  const [error, setError] = useState('')
  const session = stocktakes.find((record) => record.id === stocktakeId)

  if (!session) {
    return <div className="page workflow-page stock-control-page"><PageState kind="error" title="Stocktake session not found" /></div>
  }
  if (session.status !== 'Counting') {
    return (
      <div className="page workflow-page stock-control-page">
        <PageState
          kind="error"
          title="Blind count is closed"
          description="This session has moved past first-count entry. Use its session dashboard to continue."
        />
        <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Back to session</Link>
      </div>
    )
  }

  const saveLine = (
    lineId: string,
    update: Parameters<typeof updateBlindCount>[2],
  ) => {
    const result = updateBlindCount(session.id, lineId, update)
    if (!result.ok) setError(result.error)
  }

  const submit = () => {
    const result = submitBlindCount(session.id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    navigate(`/stocktakes/${session.id}/verify`)
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">FIRST COUNT · BLIND</div>
          <h1>{session.reference} blind count</h1>
          <p>{session.store} · {session.categories.join(', ')}</p>
        </div>
        <span className="workflow-demo-label">SYSTEM QUANTITIES HIDDEN</span>
      </div>
      <PageState
        kind="success"
        title="Enter physical quantities only"
        description="No system stock quantities are displayed on this screen. Record the count observed at the bin, along with the counter and date."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">BLIND COUNT SHEET</span>
            <h2>Physical count entry</h2>
            <p>{session.lines.length} items · {session.counters.length} assigned counter{session.counters.length === 1 ? '' : 's'}</p>
          </div>
          <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>
            <ArrowLeft size={15} /> Session progress
          </Link>
        </div>
        <div className="transaction-table-scroll">
          <table className="transaction-table stocktake-blind-table">
            <thead>
              <tr>
                <th scope="col">PART NUMBER</th>
                <th scope="col">DESCRIPTION</th>
                <th scope="col">CATEGORY</th>
                <th scope="col">BIN LOCATION</th>
                <th scope="col">PHYSICAL COUNT</th>
                <th scope="col">COUNTER NAME</th>
                <th scope="col">DATE</th>
                <th scope="col">REMARKS</th>
              </tr>
            </thead>
            <tbody>
              {session.lines.map((line) => {
                const item = items.find((record) => record.id === line.itemId)
                if (!item) {
                  return (
                    <tr key={line.id}>
                      <td colSpan={8}>Inventory item for this count line was not found.</td>
                    </tr>
                  )
                }
                return (
                  <tr key={line.id}>
                    <td><strong>{item.partNumber}</strong></td>
                    <td>{item.description}</td>
                    <td>{item.category}</td>
                    <td>{item.binLocation}</td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-blind-count`}>Physical count for {item.partNumber}</label>
                      <input
                        id={`${line.id}-blind-count`}
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={line.physicalCount ?? ''}
                        onChange={(event) => saveLine(line.id, {
                          physicalCount: event.target.value === '' ? null : Number(event.target.value),
                        })}
                      />
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-counter`}>Counter name for {item.partNumber}</label>
                      <select
                        id={`${line.id}-counter`}
                        value={line.counterName}
                        onChange={(event) => saveLine(line.id, { counterName: event.target.value })}
                      >
                        {session.counters.map((counter) => <option key={counter}>{counter}</option>)}
                      </select>
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-count-date`}>Count date for {item.partNumber}</label>
                      <input
                        id={`${line.id}-count-date`}
                        type="date"
                        value={line.countedAt}
                        onChange={(event) => saveLine(line.id, { countedAt: event.target.value })}
                      />
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-count-remarks`}>Count remarks for {item.partNumber}</label>
                      <input
                        id={`${line.id}-count-remarks`}
                        value={line.remarks}
                        onChange={(event) => saveLine(line.id, { remarks: event.target.value })}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="transaction-form-footer">
          <p>Counts are saved in this tab. Submitting opens verification; it does not adjust stock.</p>
          <div>
            <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Cancel</Link>
            <button className="inventory-button inventory-button--primary" type="button" onClick={submit}>
              <CheckCheck size={15} /> Submit blind count
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
