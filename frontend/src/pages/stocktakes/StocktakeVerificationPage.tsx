import { useState } from 'react'
import { ArrowLeft, CheckCheck, Save } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { useStocktakes } from '../../context/useStocktakes'
import { getAllStocktakeVerificationCounts } from '../../services/api/stockControl'

interface VerificationDraft {
  physicalQuantity: string
  remarks: string
}

function formatVariance(value: number): string {
  return value > 0 ? `+${value}` : String(value)
}

export function StocktakeVerificationPage() {
  const navigate = useNavigate()
  const { stocktakeId } = useParams()
  const {
    stocktakes,
    isLoading: sessionsLoading,
    error: sessionsError,
    recordVerificationCount,
    completeStocktake,
  } = useStocktakes()
  const [drafts, setDrafts] = useState<Record<string, VerificationDraft>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [completing, setCompleting] = useState(false)
  const [error, setError] = useState('')
  const session = stocktakes.find((record) => record.id === stocktakeId)
  const countsQuery = useQuery({
    queryKey: ['stocktakes', stocktakeId, 'verification-counts'],
    queryFn: ({ signal }) =>
      getAllStocktakeVerificationCounts(stocktakeId!, signal),
    enabled: Boolean(
      stocktakeId &&
      session?.status === 'In Progress' &&
      session.first_counted_total === session.count_total,
    ),
  })

  if (sessionsLoading) {
    return <PageState kind="loading" title="Loading verification session" />
  }
  if (sessionsError) {
    return (
      <PageState
        kind="error"
        title="Stocktake session could not be loaded"
        description={sessionsError.message}
      />
    )
  }
  if (!session) {
    return <div className="page workflow-page stock-control-page"><PageState kind="error" title="Stocktake session not found" /></div>
  }
  if (session.status !== 'In Progress' || session.first_counted_total !== session.count_total) {
    return (
      <div className="page workflow-page stock-control-page">
        <PageState
          kind="error"
          title="Verification is not open"
          description="Complete every blind first count before viewing system quantities and recording verification counts."
        />
        <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Back to session</Link>
      </div>
    )
  }
  if (countsQuery.isPending) {
    return <PageState kind="loading" title="Loading verification count sheet" />
  }
  if (countsQuery.error) {
    return (
      <PageState
        kind="error"
        title="Verification sheet could not be loaded"
        description={countsQuery.error.message}
      />
    )
  }

  const counts = countsQuery.data ?? []
  const savedCount = counts.filter((count) => count.physical_quantity !== null).length
  const valueFor = (countId: string): VerificationDraft => {
    const saved = counts.find((count) => count.count_id === countId)
    return drafts[countId] ?? {
      physicalQuantity:
        saved?.physical_quantity === null || saved?.physical_quantity === undefined
          ? ''
          : String(saved.physical_quantity),
      remarks: saved?.remarks ?? '',
    }
  }

  const saveLine = async (countId: string) => {
    const draft = valueFor(countId)
    const quantity = Number(draft.physicalQuantity)
    if (!draft.physicalQuantity.trim() || !Number.isFinite(quantity) || quantity < 0) {
      setError('Enter a non-negative verification quantity before saving.')
      return
    }
    setSavingId(countId)
    setError('')
    try {
      await recordVerificationCount(session.id, countId, quantity, draft.remarks)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'The verification count could not be saved.',
      )
    } finally {
      setSavingId(null)
    }
  }

  const complete = async () => {
    setCompleting(true)
    setError('')
    try {
      await completeStocktake(session.id)
      navigate(`/stocktakes/${session.id}/report`)
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'The stocktake could not be completed.',
      )
    } finally {
      setCompleting(false)
    }
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">VERIFICATION COUNT</div>
          <h1>{session.reference} verification</h1>
          <p>{session.store_name} · System balances are from the session snapshot.</p>
        </div>
        <span className="workflow-demo-label">VERIFICATION DATA</span>
      </div>
      <PageState
        kind="success"
        title="System and physical quantities are shown"
        description="Variance is physical verification quantity minus the captured system quantity. A discrepancy never changes stock automatically."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">VERIFICATION SHEET</span>
            <h2>Second physical count</h2>
            <p>{savedCount} / {counts.length} verification counts saved</p>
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
                <th scope="col">PHYSICAL COUNT</th>
                <th scope="col">VARIANCE</th>
                <th scope="col">VERIFIED BY / DATE</th>
                <th scope="col">REMARKS</th>
                <th scope="col">ACTION</th>
              </tr>
            </thead>
            <tbody>
              {counts.map((count) => {
                const draft = valueFor(count.count_id)
                const physicalQuantity = draft.physicalQuantity.trim()
                  ? Number(draft.physicalQuantity)
                  : null
                const variance =
                  physicalQuantity !== null && Number.isFinite(physicalQuantity)
                    ? physicalQuantity - Number(count.system_quantity)
                    : null
                return (
                  <tr key={count.count_id}>
                    <td><strong>{count.part_number}</strong></td>
                    <td>{count.description}</td>
                    <td>{count.bin_location ?? 'No bin'}</td>
                    <td>{count.first_count_quantity}</td>
                    <td><strong>{count.system_quantity}</strong></td>
                    <td>
                      <label className="sr-only" htmlFor={`${count.count_id}-verification`}>Physical verification count for {count.part_number}</label>
                      <input
                        id={`${count.count_id}-verification`}
                        type="number"
                        min="0"
                        step="0.000001"
                        inputMode="decimal"
                        value={draft.physicalQuantity}
                        disabled={savingId === count.count_id}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [count.count_id]: { ...draft, physicalQuantity: event.target.value },
                        }))}
                      />
                    </td>
                    <td className={variance === null ? '' : variance === 0 ? 'stocktake-variance--zero' : 'stocktake-variance--nonzero'}>
                      {variance === null ? '—' : formatVariance(variance)}
                    </td>
                    <td>
                      {count.verified_by_display_name ?? 'Not recorded'}
                      <small>{count.verified_at ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(count.verified_at)) : '—'}</small>
                    </td>
                    <td>
                      <label className="sr-only" htmlFor={`${count.count_id}-remarks`}>Verification remarks for {count.part_number}</label>
                      <input
                        id={`${count.count_id}-remarks`}
                        value={draft.remarks}
                        disabled={savingId === count.count_id}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [count.count_id]: { ...draft, remarks: event.target.value },
                        }))}
                      />
                    </td>
                    <td>
                      <button
                        className="workflow-table-action"
                        type="button"
                        disabled={savingId === count.count_id}
                        onClick={() => void saveLine(count.count_id)}
                      >
                        <Save size={14} /> {savingId === count.count_id ? 'Saving…' : 'Save'}
                      </button>
                    </td>
                  </tr>
                )
              })}
              {counts.length === 0 && (
                <tr><td colSpan={10} className="requisition-table__empty">No first-count records are ready for verification.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="stocktake-variance-note">
          <strong>Variance = physical verification quantity − system quantity.</strong>
          <span>A variance is not an adjustment request and never changes stock automatically.</span>
        </div>
        <div className="transaction-form-footer">
          <p>Every verification count must be saved before the session can be completed.</p>
          <div>
            <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Save and leave</Link>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              disabled={
                completing ||
                counts.length !== session.count_total ||
                savedCount !== session.count_total ||
                counts.length === 0
              }
              onClick={() => void complete()}
            >
              <CheckCheck size={15} /> {completing ? 'Completing…' : 'Complete stocktake'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
