import { ArrowLeft, FileText } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { StocktakeStatusBadge } from '../../components/stocktake/StocktakeStatusBadge'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { useStocktakes } from '../../context/useStocktakes'
import { getAllStocktakeVerificationCounts } from '../../services/api/stockControl'

export function StocktakeReportPage() {
  const { stocktakeId } = useParams()
  const { stocktakes, isLoading, error } = useStocktakes()
  const { hasPermission } = usePermissions()
  const canCreateAdjustment = hasPermission('stock_adjustments:manage')
  const session = stocktakes.find((record) => record.id === stocktakeId)
  const countsQuery = useQuery({
    queryKey: ['stocktakes', stocktakeId, 'verification-counts'],
    queryFn: ({ signal }) =>
      getAllStocktakeVerificationCounts(stocktakeId!, signal),
    enabled: Boolean(stocktakeId && session),
  })

  const reportCounts = countsQuery.data ?? []
  const varianceCount = reportCounts.filter(
    (count) =>
      count.physical_quantity !== null &&
      Number(count.physical_quantity) !== Number(count.system_quantity),
  ).length

  if (isLoading || (session && countsQuery.isPending)) {
    return <PageState kind="loading" title="Loading stocktake report" />
  }
  if (error) {
    return (
      <PageState
        kind="error"
        title="Stocktake report could not be loaded"
        description={error.message}
      />
    )
  }
  if (countsQuery.error) {
    return (
      <PageState
        kind="error"
        title="Stocktake report could not be loaded"
        description={countsQuery.error.message}
      />
    )
  }
  if (!session) {
    return <div className="page workflow-page stock-control-page"><PageState kind="error" title="Stocktake session not found" /></div>
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">STOCKTAKE REPORT</div>
          <h1>{session.reference}</h1>
          <p>{session.store_name} · {session.category_names.join(', ')}</p>
        </div>
        <StocktakeStatusBadge status={session.status} />
      </div>
      <PageState
        kind={session.status === 'Completed' ? 'success' : 'error'}
        title={session.status === 'Completed' ? 'Count report complete' : 'Report preview'}
        description={
          session.status === 'Completed'
            ? 'The report contains backend-recorded first and verification counts. Closing the stocktake did not update inventory.'
            : 'This report is incomplete until all blind and verification counts have been recorded and the stocktake is completed.'
        }
      />
      <div className="stocktake-session-meta transaction-panel">
        <div><span>Store</span><strong>{session.store_name}</strong></div>
        <div><span>Created by</span><strong>{session.created_by_display_name ?? '—'}</strong></div>
        <div><span>Assigned counters</span><strong>{session.counter_names.join(', ')}</strong></div>
        <div><span>Items with variance</span><strong>{varianceCount}</strong></div>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">RECONCILIATION SUMMARY</span>
            <h2>Count results</h2>
            <p>Variance equals verification physical quantity minus the captured system quantity.</p>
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
                <th scope="col">VERIFICATION COUNT</th>
                <th scope="col">VARIANCE</th>
                <th scope="col">VERIFIED BY / DATE</th>
                <th scope="col">REMARKS</th>
              </tr>
            </thead>
            <tbody>
              {reportCounts.map((count) => {
                const variance =
                  count.physical_quantity === null
                    ? null
                    : Number(count.physical_quantity) - Number(count.system_quantity)
                return (
                  <tr key={count.count_id}>
                    <td><strong>{count.part_number}</strong></td>
                    <td>{count.description}</td>
                    <td>{count.bin_location ?? 'No bin'}</td>
                    <td>{count.first_count_quantity}</td>
                    <td>{count.system_quantity}</td>
                    <td>{count.physical_quantity ?? 'Not verified'}</td>
                    <td className={variance === null ? '' : variance === 0 ? 'stocktake-variance--zero' : 'stocktake-variance--nonzero'}>
                      {variance === null ? '—' : variance > 0 ? `+${variance}` : variance}
                    </td>
                    <td>
                      {count.verified_by_display_name ?? '—'}
                      <small>{count.verified_at ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(count.verified_at)) : '—'}</small>
                    </td>
                    <td>{count.remarks ?? '—'}</td>
                  </tr>
                )
              })}
              {reportCounts.length === 0 && (
                <tr><td className="requisition-table__empty" colSpan={9}>No verification records are available yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <PageState
        kind="success"
        title={varianceCount > 0 ? 'Discrepancies require a separate adjustment' : 'No second-count variance found'}
        description={
          varianceCount > 0
            ? 'No discrepancy has changed inventory. To change a balance, prepare a stock adjustment, have an authorised user approve it, then explicitly post it.'
            : 'This count report found no variance. Completing a stocktake does not change inventory balances.'
        }
      >
        {varianceCount > 0 && canCreateAdjustment && (
          <Link className="stocktake-report-action" to="/stock-adjustments/new">
            <FileText size={14} /> Prepare stock adjustment
          </Link>
        )}
      </PageState>
      <div className="stocktake-quick-links">
        <Link to="/stocktakes"><ArrowLeft size={15} /> All stocktakes</Link>
      </div>
    </div>
  )
}
