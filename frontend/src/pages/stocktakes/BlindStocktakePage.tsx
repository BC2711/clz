import { useState } from 'react'
import { ArrowLeft, CheckCheck, Save } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import { useStocktakes } from '../../context/useStocktakes'
import { getAllStocktakeBlindCounts } from '../../services/api/stockControl'

interface CountDraft {
  physicalQuantity: string
  remarks: string
}

export function BlindStocktakePage() {
  const navigate = useNavigate()
  const { stocktakeId } = useParams()
  const { user } = useAuth()
  const {
    stocktakes,
    isLoading: sessionsLoading,
    error: sessionsError,
    recordPhysicalCount,
    submitBlindCount,
  } = useStocktakes()
  const [drafts, setDrafts] = useState<Record<string, CountDraft>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const session = stocktakes.find((record) => record.id === stocktakeId)
  const countsQuery = useQuery({
    queryKey: ['stocktakes', stocktakeId, 'blind-counts'],
    queryFn: ({ signal }) => getAllStocktakeBlindCounts(stocktakeId!, signal),
    enabled: Boolean(stocktakeId && session?.status === 'In Progress'),
  })

  if (sessionsLoading) {
    return <PageState kind="loading" title="Loading stocktake session" />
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
  if (session.status !== 'In Progress') {
    return (
      <div className="page workflow-page stock-control-page">
        <PageState
          kind="error"
          title="Blind count is not open"
          description="Start an active stocktake before recording first counts."
        />
        <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Back to session</Link>
      </div>
    )
  }
  if (countsQuery.isPending) {
    return <PageState kind="loading" title="Loading blind count sheet" />
  }
  if (countsQuery.error) {
    return (
      <PageState
        kind="error"
        title="Blind count sheet could not be loaded"
        description={countsQuery.error.message}
      />
    )
  }

  const counts = countsQuery.data ?? []
  const currentUserId = user?.id
  const savedCount = counts.filter((count) => count.physical_quantity !== null).length
  const valueFor = (countId: string): CountDraft => {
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
      setError('Enter a non-negative physical quantity before saving.')
      return
    }
    setSavingId(countId)
    setError('')
    try {
      await recordPhysicalCount(session.id, countId, quantity, draft.remarks)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The physical count could not be saved.')
    } finally {
      setSavingId(null)
    }
  }

  const submit = async () => {
    setSubmitting(true)
    setError('')
    try {
      await submitBlindCount(session.id)
      navigate(`/stocktakes/${session.id}/verify`)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'The blind counts could not be submitted.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="page workflow-page stock-control-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">FIRST COUNT · BLIND</div>
          <h1>{session.reference} blind count</h1>
          <p>{session.store_name} · {session.category_names.join(', ')}</p>
        </div>
        <span className="workflow-demo-label">SYSTEM QUANTITIES HIDDEN</span>
      </div>
      <PageState
        kind="success"
        title="Enter physical quantities only"
        description="The blind-count API does not include system balances. Record the observed quantity and remarks for each count line."
      />
      {error && <div className="workflow-error" role="alert">{error}</div>}
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">BLIND COUNT SHEET</span>
            <h2>Physical count entry</h2>
            <p>{savedCount} / {counts.length} counts saved · values recorded by the signed-in counter</p>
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
                <th scope="col">COUNTER</th>
                <th scope="col">COUNT DATE</th>
                <th scope="col">REMARKS</th>
                <th scope="col">ACTION</th>
              </tr>
            </thead>
            <tbody>
              {counts.map((count) => {
                const draft = valueFor(count.count_id)
                const isAssigned = count.counter_id === currentUserId
                return (
                  <tr key={count.count_id}>
                    <td><strong>{count.part_number}</strong></td>
                    <td>{count.description}</td>
                    <td>{count.category ?? '—'}</td>
                    <td>{count.bin_location ?? 'No bin'}</td>
                    <td>
                      <label className="sr-only" htmlFor={`${count.count_id}-quantity`}>Physical count for {count.part_number}</label>
                      <input
                        id={`${count.count_id}-quantity`}
                        type="number"
                        min="0"
                        step="0.000001"
                        inputMode="decimal"
                        disabled={!isAssigned || savingId === count.count_id}
                        value={draft.physicalQuantity}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [count.count_id]: { ...draft, physicalQuantity: event.target.value },
                        }))}
                      />
                    </td>
                    <td>{count.counter ?? 'Unassigned'}</td>
                    <td>{count.count_date ? new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(count.count_date)) : 'Not counted'}</td>
                    <td>
                      <label className="sr-only" htmlFor={`${count.count_id}-remarks`}>Count remarks for {count.part_number}</label>
                      <input
                        id={`${count.count_id}-remarks`}
                        value={draft.remarks}
                        disabled={!isAssigned || savingId === count.count_id}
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
                        disabled={!isAssigned || savingId === count.count_id}
                        onClick={() => void saveLine(count.count_id)}
                      >
                        <Save size={14} /> {savingId === count.count_id ? 'Saving…' : 'Save'}
                      </button>
                    </td>
                  </tr>
                )
              })}
              {counts.length === 0 && (
                <tr><td colSpan={9} className="requisition-table__empty">No count lines are available in this session.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="transaction-form-footer">
          <p>Submitting is enabled after every count is saved. Counts do not adjust stock.</p>
          <div>
            <Link className="inventory-button inventory-button--secondary" to={`/stocktakes/${session.id}`}>Session progress</Link>
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              disabled={submitting || savedCount !== counts.length || counts.length === 0}
              onClick={() => void submit()}
            >
              <CheckCheck size={15} /> {submitting ? 'Checking counts…' : 'Submit first counts'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
