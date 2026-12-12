import { useState } from 'react'
import type { FormEvent } from 'react'
import { Archive, ArrowLeft, Check, ShieldCheck, Trash2 } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useQuarantine } from '../../context/useQuarantine'
import { useInventory } from '../../context/useInventory'
import type { QuarantineStatus } from '../../data/mockQuarantine'

function statusClass(status: QuarantineStatus): string {
  if (status === 'Disposed') return 'quarantine-status quarantine-status--complete'
  if (status === 'Pending Disposal Approval') return 'quarantine-status quarantine-status--pending'
  if (status === 'Approved for Disposal') return 'quarantine-status quarantine-status--approved'
  if (status === 'Quarantined') return 'quarantine-status quarantine-status--held'
  return 'quarantine-status quarantine-status--identified'
}

function displayDate(value?: string): string {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

export function QuarantineDetailPage() {
  const { recordId } = useParams()
  const location = useLocation()
  const { records, transferToQuarantine, recordInspection, submitForDisposalApproval, approveDisposal, finalizeDisposal } = useQuarantine()
  const { items } = useInventory()
  const { role, can } = useDemoRole()
  const record = records.find((item) => item.id === recordId)
  const inventoryItem = record && items.find((item) => item.id === record.itemId)
  const [findings, setFindings] = useState(record?.inspectionFindings ?? '')
  const [recommendation, setRecommendation] = useState(record?.recommendation ?? '')
  const [inspector, setInspector] = useState(record?.inspectionOfficer ?? '')
  const [approver, setApprover] = useState('')
  const [disposalDate, setDisposalDate] = useState('')
  const [responsibleOfficer, setResponsibleOfficer] = useState('')
  const [confirmTransfer, setConfirmTransfer] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const routeMessage =
    location.state &&
    typeof location.state === 'object' &&
    'message' in location.state &&
    typeof location.state.message === 'string'
      ? location.state.message
      : ''

  if (!record) {
    return (
      <div className="page workflow-page">
        <PageState kind="error" title="Quarantine record not found" description="The record may not exist in this demo session or the page was refreshed." />
        <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal"><ArrowLeft size={15} /> Back to register</Link>
      </div>
    )
  }

  const runAction = (action: () => { ok: boolean; error?: string }, message: string) => {
    setError('')
    setSuccess('')
    const result = action()
    if (!result.ok) {
      setError(result.error ?? 'The action could not be completed.')
      return false
    }
    setSuccess(message)
    return true
  }

  const onTransfer = () => {
    const completed = runAction(
      () => transferToQuarantine(record.id),
      'Physical transfer recorded. The quantity is now excluded from available stock and held for inspection.',
    )
    if (completed) setConfirmTransfer(false)
  }
  const onInspection = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    runAction(
      () => recordInspection(record.id, findings, recommendation, inspector),
      'Inspection findings saved in this demo session.',
    )
  }
  const onSubmitApproval = () => {
    runAction(
      () => submitForDisposalApproval(record.id),
      'Submitted to the Disposal Approver. The held quantity remains in quarantine.',
    )
  }
  const onApprove = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    runAction(
      () => approveDisposal(record.id, approver),
      'Disposal authorized. The final stock-record update is still pending.',
    )
  }
  const onFinalize = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    runAction(
      () => finalizeDisposal(record.id, disposalDate, responsibleOfficer),
      'Disposal and final stock record update recorded in this demo session.',
    )
  }

  return (
    <div className="page workflow-page quarantine-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">QUARANTINE · RECORD DETAIL</div>
          <h1>{record.reference}</h1>
          <p>Controlled stock handling and disposal audit trail.</p>
        </div>
        <Link className="inventory-button inventory-button--secondary" to="/quarantine-disposal">
          <ArrowLeft size={15} /> Back to register
        </Link>
      </div>
      <div className="workflow-demo-label">Illustrative, current-tab demo workflow</div>
      {routeMessage && <div className="workflow-notice" role="status">{routeMessage}</div>}
      {success && <div className="workflow-success" role="status">{success}</div>}
      {error && <div className="workflow-error" role="alert">{error}</div>}

      <section className="transaction-panel quarantine-detail-overview">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">ITEM SUMMARY</span>
            <h2>{inventoryItem?.partNumber ?? record.itemId} · {inventoryItem?.description ?? 'Inventory item unavailable'}</h2>
            <p><span className={statusClass(record.status)}>{record.status}</span></p>
          </div>
        </div>
        <dl className="quarantine-detail-grid">
          <div><dt>Condition</dt><dd>{record.condition}</dd></div>
          <div><dt>Quantity</dt><dd>{record.quantity} {inventoryItem?.unit ?? ''}</dd></div>
          <div><dt>Source</dt><dd>{record.sourceStore} · {record.sourceBin}</dd></div>
          <div><dt>Quarantine / disposal location</dt><dd>{record.quarantineLocation}</dd></div>
          <div><dt>Identified by</dt><dd>{record.identifiedBy}</dd></div>
          <div><dt>Identified at</dt><dd>{displayDate(record.identifiedAt)}</dd></div>
          <div className="quarantine-detail-grid__wide"><dt>Reason for quarantine</dt><dd>{record.reason}</dd></div>
          {record.inspectionFindings && <div className="quarantine-detail-grid__wide"><dt>Inspection findings</dt><dd>{record.inspectionFindings}</dd></div>}
          {record.recommendation && <div className="quarantine-detail-grid__wide"><dt>Recommendation</dt><dd>{record.recommendation}</dd></div>}
          {record.inspectionOfficer && <div><dt>Inspected by</dt><dd>{record.inspectionOfficer}</dd></div>}
          {record.authorizedApprover && <div><dt>Authorized by</dt><dd>{record.authorizedApprover} · {displayDate(record.approvedAt)}</dd></div>}
          {record.disposalDate && <div><dt>Disposal date</dt><dd>{record.disposalDate}</dd></div>}
          {record.responsibleOfficer && <div><dt>Responsible officer</dt><dd>{record.responsibleOfficer}</dd></div>}
          {record.finalStockRecordUpdatedAt && <div><dt>Final stock record updated</dt><dd>{displayDate(record.finalStockRecordUpdatedAt)}</dd></div>}
        </dl>
      </section>

      {record.status === 'Identified' && can('quarantine:transfer') && (
        <section className="transaction-panel quarantine-action-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">STORES · PHYSICAL TRANSFER</span>
              <h2>Move the item to quarantine</h2>
              <p>This confirmed transfer reduces the available stock balance by the recorded quantity.</p>
            </div>
          </div>
          {confirmTransfer ? (
            <div className="quarantine-confirm" role="alert">
              <strong>Confirm physical transfer of {record.quantity} {inventoryItem?.unit ?? 'units'}?</strong>
              <span>Available balance will decrease by this amount. The quarantined quantity remains separately tracked and cannot be disposed until authorized.</span>
              <div>
                <button className="inventory-button inventory-button--secondary" type="button" onClick={() => setConfirmTransfer(false)}>Cancel</button>
                <button className="inventory-button inventory-button--primary" type="button" onClick={onTransfer}><Check size={14} /> Confirm transfer</button>
              </div>
            </div>
          ) : (
            <button className="inventory-button inventory-button--primary" type="button" onClick={() => setConfirmTransfer(true)}>
              <Archive size={14} /> Confirm physical transfer
            </button>
          )}
        </section>
      )}

      {record.status === 'Quarantined' && can('quarantine:inspect') && (
        <section className="transaction-panel quarantine-action-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">STORES · INSPECTION</span>
              <h2>Inspect and recommend</h2>
              <p>Complete findings before submitting the record for independent disposal authorization.</p>
            </div>
          </div>
          <form onSubmit={onInspection}>
            <div className="transaction-form-grid quarantine-form-grid quarantine-form-grid--single">
              <label className="workflow-field"><span>Inspecting officer <b>*</b></span><input required value={inspector} onChange={(event) => setInspector(event.target.value)} /></label>
              <label className="workflow-field"><span>Inspection findings <b>*</b></span><textarea required value={findings} onChange={(event) => setFindings(event.target.value)} /></label>
              <label className="workflow-field"><span>Recommendation <b>*</b></span><textarea required value={recommendation} onChange={(event) => setRecommendation(event.target.value)} /></label>
            </div>
            <div className="quarantine-action-row">
              <button className="inventory-button inventory-button--secondary" type="submit">Save inspection</button>
              <button className="inventory-button inventory-button--primary" type="button" onClick={onSubmitApproval} disabled={!record.inspectionFindings.trim() || !record.recommendation.trim() || !record.inspectionOfficer?.trim()}>
                <ShieldCheck size={14} /> Submit for disposal approval
              </button>
            </div>
          </form>
        </section>
      )}

      {record.status === 'Pending Disposal Approval' && can('disposal:approve') && (
        <section className="transaction-panel quarantine-action-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">DISPOSAL APPROVER · AUTHORIZATION</span>
              <h2>Review disposal request</h2>
              <p>Authorization does not remove the quarantined record or complete the stock-record update.</p>
            </div>
          </div>
          <form className="quarantine-approval-form" onSubmit={onApprove}>
            <label className="workflow-field"><span>Authorized approver <b>*</b></span><input required value={approver} onChange={(event) => setApprover(event.target.value)} /></label>
            <button className="inventory-button inventory-button--primary" type="submit"><ShieldCheck size={14} /> Authorize disposal</button>
          </form>
        </section>
      )}

      {record.status === 'Approved for Disposal' && can('disposal:finalize') && (
        <section className="transaction-panel quarantine-action-panel">
          <div className="transaction-panel-heading">
            <div>
              <span className="transaction-kicker">DISPOSAL APPROVER · FINAL RECORD UPDATE</span>
              <h2>Record completed disposal</h2>
              <p>This separate step closes the quarantined holding balance and records the final disposition. No inventory item is deleted.</p>
            </div>
          </div>
          <form className="quarantine-approval-form" onSubmit={onFinalize}>
            <label className="workflow-field"><span>Disposal date <b>*</b></span><input required type="date" value={disposalDate} onChange={(event) => setDisposalDate(event.target.value)} /></label>
            <label className="workflow-field"><span>Responsible officer <b>*</b></span><input required value={responsibleOfficer} onChange={(event) => setResponsibleOfficer(event.target.value)} /></label>
            <button className="inventory-button inventory-button--primary" type="submit"><Trash2 size={14} /> Record disposal and final stock update</button>
          </form>
        </section>
      )}

      <section className="transaction-panel quarantine-timeline">
        <div className="transaction-panel-heading">
          <div><span className="transaction-kicker">AUDIT TRAIL</span><h2>Record history</h2></div>
        </div>
        <ol>
          {record.timeline.map((event) => (
            <li key={event.id}>
              <span className={statusClass(event.status)}>{event.status}</span>
              <p>{event.note}</p>
              <small>{event.actor} · {displayDate(event.date)}</small>
            </li>
          ))}
        </ol>
      </section>
      <div className="quarantine-role-note">Current demo role: {role}. Changing roles previews different actions; this is not authentication or production authorization.</div>
    </div>
  )
}
