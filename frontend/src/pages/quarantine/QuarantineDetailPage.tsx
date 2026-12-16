import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArrowLeft, ShieldCheck, Trash2 } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useInventory } from '../../context/useInventory'
import {
  getInventoryBinLocations,
  getInventoryStores,
} from '../../services/api/inventory'
import {
  completeDisposalRequest,
  createDisposalRequest,
  decideDisposalRequest,
  getAllDisposalRequests,
  getQuarantineRecord,
  getQuarantineRecordHistory,
  getQuarantineRecordLedger,
  getDisposalRequestHistory,
  getDisposalRequestLedger,
  inspectQuarantineRecord,
} from '../../services/api/stockOperations'

function statusClass(status: string): string {
  if (status === 'Disposed' || status === 'Partially Disposed') return 'quarantine-status quarantine-status--complete'
  if (status === 'Pending Approval') return 'quarantine-status quarantine-status--pending'
  if (status === 'Approved') return 'quarantine-status quarantine-status--approved'
  if (status === 'Quarantined' || status === 'Recommended for Disposal') return 'quarantine-status quarantine-status--held'
  return 'quarantine-status quarantine-status--identified'
}

function displayDate(value?: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

export function QuarantineDetailPage() {
  const { recordId } = useParams()
  const location = useLocation()
  const queryClient = useQueryClient()
  const { items } = useInventory()
  const { can } = useDemoRole()
  const [findings, setFindings] = useState('')
  const [recommendation, setRecommendation] = useState('')
  const [disposalReason, setDisposalReason] = useState('')
  const [decisionComments, setDecisionComments] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const recordQuery = useQuery({
    queryKey: ['quarantine-record', recordId],
    queryFn: () => getQuarantineRecord(recordId!),
    enabled: Boolean(recordId),
  })
  const requestsQuery = useQuery({
    queryKey: ['disposal-requests'],
    queryFn: ({ signal }) => getAllDisposalRequests(signal),
  })
  const historyQuery = useQuery({
    queryKey: ['quarantine-history', recordId],
    queryFn: ({ signal }) => getQuarantineRecordHistory(recordId!, signal),
    enabled: Boolean(recordId),
  })
  const ledgerQuery = useQuery({
    queryKey: ['quarantine-ledger', recordId],
    queryFn: ({ signal }) => getQuarantineRecordLedger(recordId!, signal),
    enabled: Boolean(recordId),
  })
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores'],
    queryFn: ({ signal }) => getInventoryStores(false, signal),
  })
  const binsQuery = useQuery({
    queryKey: ['inventory', 'store-bin-locations', storesQuery.data?.map((store) => store.id)],
    queryFn: async ({ signal }) => {
      const entries = await Promise.all(
        (storesQuery.data ?? []).map(async (store) => ({
          storeId: store.id,
          bins: await getInventoryBinLocations(store.id, false, signal),
        })),
      )
      return entries.flatMap((entry) => entry.bins.map((bin) => ({ ...bin, storeId: entry.storeId })))
    },
    enabled: Boolean(storesQuery.data?.length),
  })

  const record = recordQuery.data
  const requests = requestsQuery.data ?? []
  const disposalRequest = requests.find(
    (request) =>
      (request.status === 'Pending Approval' || request.status === 'Approved') &&
      request.items.some((line) => line.quarantine_record_id === record?.id),
  )
  const disposalHistoryQuery = useQuery({
    queryKey: ['disposal-request-history', disposalRequest?.id],
    queryFn: ({ signal }) => getDisposalRequestHistory(disposalRequest!.id, signal),
    enabled: Boolean(disposalRequest?.id),
  })
  const disposalLedgerQuery = useQuery({
    queryKey: ['disposal-request-ledger', disposalRequest?.id],
    queryFn: ({ signal }) => getDisposalRequestLedger(disposalRequest!.id, signal),
    enabled: Boolean(disposalRequest?.id),
  })

  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const storeById = useMemo(
    () => new Map((storesQuery.data ?? []).map((store) => [store.id, store])),
    [storesQuery.data],
  )
  const binById = useMemo(
    () => new Map((binsQuery.data ?? []).map((bin) => [bin.id, bin])),
    [binsQuery.data],
  )
  const inventoryItem = record ? itemById.get(record.item_id) : undefined
  const remainingQuantity = record
    ? Math.max(0, Number(record.quantity_quarantined) - Number(record.quantity_disposed))
    : 0
  const recordError = recordQuery.error ?? requestsQuery.error

  const refreshRecords = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['quarantine-record', recordId] }),
      queryClient.invalidateQueries({ queryKey: ['quarantine-records'] }),
      queryClient.invalidateQueries({ queryKey: ['disposal-requests'] }),
      queryClient.invalidateQueries({ queryKey: ['inventory', 'all'] }),
    ])
  }
  const inspectionMutation = useMutation({
    mutationFn: () => inspectQuarantineRecord(recordId!, { findings, recommendation }),
    onSuccess: async () => {
      await refreshRecords()
      setSuccess('Inspection findings and recommendation saved.')
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const disposalMutation = useMutation({
    mutationFn: () =>
      createDisposalRequest({
        reason: disposalReason.trim(),
        items: [{ quarantine_record_id: recordId!, quantity_to_dispose: remainingQuantity }],
      }),
    onSuccess: async (created) => {
      await refreshRecords()
      setSuccess(`${created.reference} submitted for independent approval.`)
      setError('')
      setDisposalReason('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const decisionMutation = useMutation({
    mutationFn: (decision: 'Approved' | 'Rejected') =>
      decideDisposalRequest(disposalRequest!.id, {
        decision,
        comments: decisionComments.trim() || null,
      }),
    onSuccess: async (updated) => {
      await refreshRecords()
      setSuccess(`Disposal request ${updated.status.toLowerCase()}.`)
      setError('')
      setDecisionComments('')
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const completeMutation = useMutation({
    mutationFn: () => completeDisposalRequest(disposalRequest!.id),
    onSuccess: async (updated) => {
      await refreshRecords()
      setSuccess(`${updated.reference} completed and posted to stock.`)
      setError('')
    },
    onError: (cause: Error) => setError(cause.message),
  })

  const routeMessage =
    location.state &&
    typeof location.state === 'object' &&
    'message' in location.state &&
    typeof location.state.message === 'string'
      ? location.state.message
      : ''

  if (recordQuery.isLoading || requestsQuery.isLoading) {
    return <div className="page workflow-page"><PageState kind="loading" /></div>
  }
  if (recordError) {
    return (
      <div className="page workflow-page">
        <PageState kind="error" title="Could not load quarantine record" description={recordError.message} />
        <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal"><ArrowLeft size={15} /> Back to register</Link>
      </div>
    )
  }
  if (!record) {
    return (
      <div className="page workflow-page">
        <PageState kind="error" title="Quarantine record not found" description="The record may have been removed or the identifier is invalid." />
        <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal"><ArrowLeft size={15} /> Back to register</Link>
      </div>
    )
  }

  const sourceStore = record.source_store_id ? storeById.get(record.source_store_id) : undefined
  const quarantineStore = storeById.get(record.store_id)
  const sourceBin = record.source_bin_location_id ? binById.get(record.source_bin_location_id) : undefined
  const quarantineBin = record.bin_location_id ? binById.get(record.bin_location_id) : undefined
  const relatedHistory = historyQuery.data ?? []
  const relatedLedger = ledgerQuery.data ?? []
  const disposalHistory = disposalHistoryQuery.data ?? []
  const disposalLedger = disposalLedgerQuery.data ?? []

  const onInspection = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSuccess('')
    if (!findings.trim() || !recommendation.trim()) {
      setError('Enter inspection findings and a recommendation.')
      return
    }
    inspectionMutation.mutate()
  }
  const onDisposalRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSuccess('')
    if (!disposalReason.trim()) {
      setError('Enter the reason for the disposal request.')
      return
    }
    if (remainingQuantity <= 0) {
      setError('No undisposed quantity remains for this record.')
      return
    }
    disposalMutation.mutate()
  }
  const submitDecision = (decision: 'Approved' | 'Rejected') => {
    setError('')
    setSuccess('')
    if (decision === 'Rejected' && !decisionComments.trim()) {
      setError('Provide a reason when rejecting a disposal request.')
      return
    }
    decisionMutation.mutate(decision)
  }
  const onApprove = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    submitDecision('Approved')
  }

  return (
    <div className="page workflow-page quarantine-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">QUARANTINE · RECORD DETAIL</div>
          <h1>{inventoryItem?.partNumber ?? record.item_id}</h1>
          <p>Backend-controlled stock handling and disposal audit trail.</p>
        </div>
        <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal">
          <ArrowLeft size={15} /> Back to register
        </Link>
      </div>
      {routeMessage && <div className="workflow-notice" role="status">{routeMessage}</div>}
      {success && <div className="workflow-success" role="status">{success}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <section className="transaction-panel quarantine-detail-overview">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">ITEM SUMMARY</span>
            <h2>{inventoryItem?.partNumber ?? record.item_id} · {inventoryItem?.description ?? 'Inventory item unavailable'}</h2>
            <p><span className={statusClass(record.status)}>{record.status}</span></p>
          </div>
        </div>
        <dl className="quarantine-detail-grid">
          <div><dt>Condition</dt><dd>{record.condition ?? record.reason_type}</dd></div>
          <div><dt>Quantity quarantined</dt><dd>{String(record.quantity_quarantined)} {inventoryItem?.unit ?? ''}</dd></div>
          <div><dt>Quantity disposed</dt><dd>{String(record.quantity_disposed)} {inventoryItem?.unit ?? ''}</dd></div>
          <div><dt>Source</dt><dd>{sourceStore?.name ?? record.source_store_id ?? '—'} · {sourceBin?.code ?? 'No bin'}</dd></div>
          <div><dt>Quarantine location</dt><dd>{quarantineStore?.name ?? record.store_id} · {quarantineBin?.code ?? record.bin_location_id ?? '—'}</dd></div>
          <div><dt>Recorded by</dt><dd>{record.recorded_by_id ?? '—'}</dd></div>
          <div><dt>Recorded at</dt><dd>{displayDate(record.recorded_at)}</dd></div>
          <div className="quarantine-detail-grid__wide"><dt>Reason for quarantine</dt><dd>{record.reason_type}: {record.reason}</dd></div>
          {record.inspection_findings && <div className="quarantine-detail-grid__wide"><dt>Inspection findings</dt><dd>{record.inspection_findings}</dd></div>}
          {record.recommendation && <div className="quarantine-detail-grid__wide"><dt>Recommendation</dt><dd>{record.recommendation}</dd></div>}
          {record.inspected_by_id && <div><dt>Inspected by</dt><dd>{record.inspected_by_id} · {displayDate(record.inspected_at)}</dd></div>}
        </dl>
      </section>

      {record.status === 'Quarantined' && can('quarantine:inspect') && (
        <section className="transaction-panel quarantine-action-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">INSPECTION</span>
              <h2>Inspect and recommend</h2>
              <p>Inspection is recorded against this quarantine record before a disposal request can be created.</p>
            </div>
          </div>
          <form onSubmit={onInspection}>
            <div className="transaction-form-grid quarantine-form-grid quarantine-form-grid--single">
              <label className="workflow-field"><span>Inspection findings <b>*</b></span><textarea required value={findings} onChange={(event) => setFindings(event.target.value)} /></label>
              <label className="workflow-field"><span>Recommendation <b>*</b></span><textarea required value={recommendation} onChange={(event) => setRecommendation(event.target.value)} /></label>
            </div>
            <div className="quarantine-action-row">
              <button className="inventory-button inventory-button--primary" type="submit" disabled={inspectionMutation.isPending}>
                <Archive size={14} /> {inspectionMutation.isPending ? 'Saving…' : 'Save inspection'}
              </button>
            </div>
          </form>
        </section>
      )}

      {record.inspected_at && record.recommendation && remainingQuantity > 0 && !disposalRequest && can('quarantine:inspect') && (
        <section className="transaction-panel quarantine-action-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">DISPOSAL REQUEST</span>
              <h2>Submit for independent approval</h2>
              <p>{remainingQuantity} {inventoryItem?.unit ?? 'units'} remain in quarantine.</p>
            </div>
          </div>
          <form className="quarantine-approval-form" onSubmit={onDisposalRequest}>
            <label className="workflow-field"><span>Request reason <b>*</b></span><textarea required value={disposalReason} onChange={(event) => setDisposalReason(event.target.value)} /></label>
            <button className="inventory-button inventory-button--primary" type="submit" disabled={disposalMutation.isPending}>
              <ShieldCheck size={14} /> {disposalMutation.isPending ? 'Submitting…' : 'Submit disposal request'}
            </button>
          </form>
        </section>
      )}

      {disposalRequest && (
        <section className="transaction-panel quarantine-action-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">DISPOSAL · {disposalRequest.reference}</span>
              <h2>Disposal request</h2>
              <p><span className={statusClass(disposalRequest.status)}>{disposalRequest.status}</span> · {disposalRequest.reason}</p>
            </div>
          </div>
          <dl className="quarantine-detail-grid">
            <div><dt>Requested</dt><dd>{displayDate(disposalRequest.requested_at)}</dd></div>
            <div><dt>Requested by</dt><dd>{disposalRequest.requested_by_id}</dd></div>
            {disposalRequest.approved_by_id && <div><dt>Decided by</dt><dd>{disposalRequest.approved_by_id} · {displayDate(disposalRequest.approved_at)}</dd></div>}
            <div><dt>Quantity requested</dt><dd>{String(disposalRequest.items.find((line) => line.quarantine_record_id === record.id)?.quantity_to_dispose ?? 0)}</dd></div>
            {disposalRequest.approvals.map((approval) => (
              <div className="quarantine-detail-grid__wide" key={approval.id}>
                <dt>{approval.decision} · {displayDate(approval.decided_at)}</dt>
                <dd>{approval.comments ?? 'No comments'}</dd>
              </div>
            ))}
          </dl>
          {disposalRequest.status === 'Pending Approval' && can('disposal:approve') && (
            <form className="quarantine-approval-form" onSubmit={onApprove}>
              <label className="workflow-field"><span>Decision comments</span><textarea value={decisionComments} onChange={(event) => setDecisionComments(event.target.value)} /></label>
              <div className="quarantine-action-row">
                <button className="inventory-button inventory-button--secondary" type="button" onClick={() => submitDecision('Rejected')} disabled={decisionMutation.isPending}>
                  Reject request
                </button>
                <button className="inventory-button inventory-button--primary" type="submit" disabled={decisionMutation.isPending}>
                  <ShieldCheck size={14} /> {decisionMutation.isPending ? 'Saving…' : 'Approve disposal'}
                </button>
              </div>
            </form>
          )}
          {disposalRequest.status === 'Approved' && can('disposal:finalize') && (
            <div className="quarantine-action-row">
              <span>Completing this request records disposal now and updates quarantined balances.</span>
              <button className="inventory-button inventory-button--primary" type="button" onClick={() => completeMutation.mutate()} disabled={completeMutation.isPending}>
                <Trash2 size={14} /> {completeMutation.isPending ? 'Completing…' : 'Record completed disposal'}
              </button>
            </div>
          )}
        </section>
      )}

      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">AUDIT TRAIL</span><h2>Record history and stock movements</h2></div>
        </div>
        {historyQuery.isError || ledgerQuery.isError || disposalHistoryQuery.isError || disposalLedgerQuery.isError ? (
          <PageState kind="error" title="Could not load audit details" description={(historyQuery.error ?? ledgerQuery.error ?? disposalHistoryQuery.error ?? disposalLedgerQuery.error)?.message} />
        ) : (
          <>
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead><tr><th>TIME</th><th>ACTION</th><th>ACTOR</th></tr></thead>
                <tbody>
                  {[...relatedHistory, ...disposalHistory].map((entry) => (
                    <tr key={entry.id}><td>{displayDate(entry.created_at)}</td><td>{entry.action}</td><td>{entry.actor_id ?? '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead><tr><th>TIME</th><th>REFERENCE</th><th>MOVEMENT</th><th>QUANTITY DELTA</th></tr></thead>
                <tbody>
                  {[...relatedLedger, ...disposalLedger].map((entry) => (
                    <tr key={entry.id}>
                      <td>{displayDate(entry.transaction_at)}</td>
                      <td>{entry.reference_number}</td>
                      <td>{entry.transaction_type}</td>
                      <td>{Number(entry.quantity_in) - Number(entry.quantity_out)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
