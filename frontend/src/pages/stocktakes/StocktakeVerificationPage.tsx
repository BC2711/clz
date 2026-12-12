import { useState } from 'react'
import { ArrowLeft, CheckCheck } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStocktakes } from '../../context/useStocktakes'

function formatVariance(value: number): string {
  return value > 0 ? `+${value}` : String(value)
}

export function StocktakeVerificationPage() {
  const navigate = useNavigate()
  const { stocktakeId } = useParams()
  const { items } = useInventory()
  const { stocktakes, updateVerificationCount, completeStocktake } = useStocktakes()
  const [error, setError] = useState('')
  const session = stocktakes.find((record) => record.id === stocktakeId)

  if (!session) {
    return <div className="page workflow-page stock-control-page"><PageState kind="error" title="Stocktake session not found" /></div>
  }
  if (session.status !== 'Verification') {
    return (
      <div className="page workflow-page stock-control-page">
        <PageState
          kind="error"
          title="Verification is not open"
          description="Submit the blind first count before opening the second count."
        />
        <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Back to session</Link>
      </div>
    )
  }

  const saveLine = (
    lineId: string,
    itemId: string,
    update: Parameters<typeof updateVerificationCount>[2],
  ) => {
    const item = items.find((record) => record.id === itemId)
    if (!item) {
      setError('An inventory item in this stocktake could not be found.')
      return
    }
    const result = updateVerificationCount(session.id, lineId, {
      ...update,
      systemQuantityAtVerification:
        session.lines.find((line) => line.id === lineId)?.systemQuantityAtVerification ??
        item.currentQuantity,
    })
    if (!result.ok) setError(result.error)
  }

  const complete = () => {
    const result = completeStocktake(session.id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    navigate(`/stocktakes/${session.id}/report`)
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">SECOND COUNT · VERIFICATION</div>
          <h1>{session.reference} verification</h1>
          <p>{session.store} · Verify each item with an independent physical count.</p>
        </div>
        <span className="workflow-demo-label">NO AUTOMATIC ADJUSTMENT</span>
      </div>
      <PageState
        kind="success"
        title="Compare second count with system balance"
        description="Variance is calculated as second physical count minus system quantity. Completing this session records a report only and does not change stock."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">VERIFICATION SHEET</span>
            <h2>Second physical count</h2>
            <p>System balances were captured when the blind count was submitted; first counts remain visible for comparison.</p>
          </div>
          <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>
            <ArrowLeft size={15} /> Session progress
          </Link>
        </div>
        <div className="transaction-table-scroll">
          <table className="transaction-table stocktake-verification-table">
            <thead>
              <tr>
                <th scope="col">PART NUMBER</th>
                <th scope="col">DESCRIPTION</th>
                <th scope="col">BIN</th>
                <th scope="col">FIRST COUNT</th>
                <th scope="col">SYSTEM QTY</th>
                <th scope="col">SECOND COUNT</th>
                <th scope="col">VARIANCE</th>
                <th scope="col">VERIFIER</th>
                <th scope="col">DATE</th>
                <th scope="col">REMARKS</th>
              </tr>
            </thead>
            <tbody>
              {session.lines.map((line) => {
                const item = items.find((record) => record.id === line.itemId)
                if (!item) {
                  return <tr key={line.id}><td colSpan={10}>Inventory item for this count line was not found.</td></tr>
                }
                const systemQuantity = line.systemQuantityAtVerification ?? item.currentQuantity
                const variance = line.verificationCount === null
                  ? null
                  : line.verificationCount - systemQuantity
                return (
                  <tr key={line.id}>
                    <td><strong>{item.partNumber}</strong></td>
                    <td>{item.description}</td>
                    <td>{item.binLocation}</td>
                    <td>{line.physicalCount ?? '—'}</td>
                    <td><strong>{systemQuantity}</strong></td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-verification-count`}>Second physical count for {item.partNumber}</label>
                      <input
                        id={`${line.id}-verification-count`}
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={line.verificationCount ?? ''}
                        onChange={(event) => saveLine(line.id, item.id, {
                          verificationCount: event.target.value === '' ? null : Number(event.target.value),
                        })}
                      />
                    </td>
                    <td className={variance === null ? '' : variance === 0 ? 'stocktake-variance--zero' : 'stocktake-variance--nonzero'}>
                      {variance === null ? '—' : formatVariance(variance)}
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-verifier`}>Verifier name for {item.partNumber}</label>
                      <select
                        id={`${line.id}-verifier`}
                        value={line.verificationCounterName}
                        onChange={(event) => saveLine(line.id, item.id, { verificationCounterName: event.target.value })}
                      >
                        {session.counters.map((counter) => <option key={counter}>{counter}</option>)}
                      </select>
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-verification-date`}>Verification date for {item.partNumber}</label>
                      <input
                        id={`${line.id}-verification-date`}
                        type="date"
                        value={line.verifiedAt}
                        onChange={(event) => saveLine(line.id, item.id, { verifiedAt: event.target.value })}
                      />
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${line.id}-verification-remarks`}>Verification remarks for {item.partNumber}</label>
                      <input
                        id={`${line.id}-verification-remarks`}
                        value={line.verificationRemarks}
                        onChange={(event) => saveLine(line.id, item.id, { verificationRemarks: event.target.value })}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="stocktake-variance-note">
          <strong>Variance = second physical count − system quantity.</strong>
          <span>A variance is not an adjustment request and never changes the stock balance automatically.</span>
        </div>
        <div className="transaction-form-footer">
          <p>All second counts, verifier names, and dates are required before completion.</p>
          <div>
            <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Save and leave</Link>
            <button className="inventory-button inventory-button--primary" type="button" onClick={complete}>
              <CheckCheck size={15} /> Complete stocktake
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
