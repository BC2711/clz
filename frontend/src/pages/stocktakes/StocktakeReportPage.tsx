import { ArrowLeft, FileText } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { StocktakeStatusBadge } from '../../components/stocktake/StocktakeStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { useInventory } from '../../context/useInventory'
import { useStocktakes } from '../../context/useStocktakes'

export function StocktakeReportPage() {
  const { stocktakeId } = useParams()
  const { items } = useInventory()
  const { stocktakes } = useStocktakes()
  const session = stocktakes.find((record) => record.id === stocktakeId)

  if (!session) {
    return <div className="page workflow-page stock-control-page"><PageState kind="error" title="Stocktake session not found" /></div>
  }

  const reportLines = session.lines.map((line) => {
    const item = items.find((record) => record.id === line.itemId)
    const systemQuantity = line.systemQuantityAtVerification ?? item?.currentQuantity ?? null
    const variance =
      line.verificationCount === null || systemQuantity === null
        ? null
        : line.verificationCount - systemQuantity
    return { line, item, systemQuantity, variance }
  })
  const varianceCount = reportLines.filter(
    (record) => record.variance !== null && record.variance !== 0,
  ).length

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCKTAKE REPORT</div>
          <h1>{session.reference}</h1>
          <p>{session.store} · {session.categories.join(', ')}</p>
        </div>
        <StocktakeStatusBadge status={session.status} />
      </div>
      <PageState
        kind={session.status === 'Completed' ? 'success' : 'error'}
        title={session.status === 'Completed' ? 'Count report complete' : 'Report preview'}
        description={
          session.status === 'Completed'
            ? 'This report records first and second counts with calculated variances. It does not update inventory balances.'
            : 'This report is incomplete until all second counts have been recorded and the stocktake is completed.'
        }
      />
      <div className="stocktake-session-meta transaction-panel">
        <div><span>Store</span><strong>{session.store}</strong></div>
        <div><span>Created by</span><strong>{session.createdBy}</strong></div>
        <div><span>Assigned counters</span><strong>{session.counters.join(', ')}</strong></div>
        <div><span>Items with variance</span><strong>{varianceCount}</strong></div>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">RECONCILIATION SUMMARY</span>
            <h2>Count results</h2>
            <p>Variance is calculated as second physical count minus system quantity.</p>
          </div>
          <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>
            <ArrowLeft size={15} /> Session
          </Link>
        </div>
        <div className="transaction-table-scroll">
          <table className="transaction-table transaction-register-table stocktake-report-table">
            <thead>
              <tr>
                <th scope="col">PART NUMBER</th>
                <th scope="col">DESCRIPTION</th>
                <th scope="col">BIN</th>
                <th scope="col">FIRST COUNT</th>
                <th scope="col">SYSTEM QTY</th>
                <th scope="col">SECOND COUNT</th>
                <th scope="col">VARIANCE</th>
                <th scope="col">COUNTER / DATE</th>
                <th scope="col">VERIFIER / DATE</th>
                <th scope="col">REMARKS</th>
              </tr>
            </thead>
            <tbody>
              {reportLines.map(({ line, item, systemQuantity, variance }) => (
                <tr key={line.id}>
                  <td><strong>{item?.partNumber ?? 'Item unavailable'}</strong></td>
                  <td>{item?.description ?? '—'}</td>
                  <td>{item?.binLocation ?? '—'}</td>
                  <td>{line.physicalCount ?? '—'}</td>
                  <td>{systemQuantity ?? '—'}</td>
                  <td>{line.verificationCount ?? '—'}</td>
                  <td className={variance === null ? '' : variance === 0 ? 'stocktake-variance--zero' : 'stocktake-variance--nonzero'}>
                    {variance === null ? '—' : variance > 0 ? `+${variance}` : variance}
                  </td>
                  <td>{line.counterName}<br /><small>{line.countedAt || '—'}</small></td>
                  <td>{line.verificationCounterName}<br /><small>{line.verifiedAt || '—'}</small></td>
                  <td>{[line.remarks, line.verificationRemarks].filter(Boolean).join(' · ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <PageState
        kind="success"
        title={varianceCount > 0 ? 'Discrepancies require a separate adjustment' : 'No second-count variance found'}
        description={
          varianceCount > 0
            ? 'No discrepancy has changed inventory. To change a balance, prepare a stock adjustment, have the named approver approve it, then explicitly post it.'
            : 'This count report found no variance. Completing a stocktake does not change inventory balances.'
        }
      >
        {varianceCount > 0 && (
          <Link className="stocktake-report-action" to="/stock-adjustments">
            <FileText size={14} /> Open stock adjustments
          </Link>
        )}
      </PageState>
      <div className="stocktake-quick-links">
        <Link to="/stocktakes"><ArrowLeft size={15} /> All stocktakes</Link>
      </div>
    </div>
  )
}
