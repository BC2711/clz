import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePermissions } from '../../context/usePermissions'
import { fuelApi, type FuelDrum } from '../../services/api/fuel'
import { Feedback, FuelForm, FuelTable } from './FuelShared'
import { display } from './fuelUtils'
import { allPages, useFuelCatalog } from './fuelHooks'

const pageSize = 20
const option = (value: string, label: string) => ({ value, label })
const optional = (value: string) => value || null

export function FuelReconciliations() {
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const canReadDrums = hasAnyPermission(['fuel:read', 'fuel:manage'])
  const [page, setPage] = useState(0)
  const [drumId, setDrumId] = useState('')
  const [snapshot, setSnapshot] = useState<FuelDrum | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [message, setMessage] = useState('')
  const catalog = useFuelCatalog({ drums: canReadDrums })
  const query = useQuery({ queryKey: ['fuel', 'reconciliations', page], queryFn: ({ signal }) => fuelApi.reconciliations({ offset: page * pageSize, limit: pageSize }, signal) })
  async function beginCount() {
    setSnapshot(null)
    setError(null)
    setMessage('')
    setLoading(true)
    try { setSnapshot(await fuelApi.drum(drumId)) } catch (requestError) { setError(requestError) } finally { setLoading(false) }
  }
  return <>
    <p>A count never changes stock. Take a fresh system snapshot, physically count the drum, and submit promptly. Any intervening ledger movement invalidates the count.</p>
    <Feedback error={catalog.error} />
    {canManage && <section className="transaction-panel">
      <label className="workflow-field"><span>Drum to count</span><select value={drumId} onChange={(event) => { setDrumId(event.target.value); setSnapshot(null) }}><option value="">Select a drum</option>{catalog.drums.data?.filter((drum) => drum.is_active).map((drum) => <option key={drum.id} value={drum.id}>{drum.code}</option>)}</select></label>
      <button className="inventory-button inventory-button--secondary" type="button" disabled={!drumId || loading} onClick={() => void beginCount()}>{loading ? 'Retrieving…' : 'Start count with current balance'}</button>
      <Feedback error={error} />
      {message && <div className="workflow-success" role="status">{message}</div>}
      {snapshot && <><p>Snapshot: <strong>{snapshot.balance_litres} L</strong> · ledger entries: {snapshot.ledger_entries_count}. Physically count now; do not refresh this snapshot after counting.</p>
        <FuelForm key={`${snapshot.id}-${snapshot.ledger_entries_count}`} title="Submit physical count" fields={[
          { name: 'reference', label: 'Count reference', required: true },
          { name: 'measured_litres', label: 'Measured physical litres', type: 'number', min: '0', required: true },
          { name: 'notes', label: 'Discrepancy explanation', type: 'textarea', hint: 'Required when physical and system quantities differ.' },
        ]} onSubmit={async (v) => {
          await fuelApi.post('/reconciliations', { reference: v.reference, storage_unit_id: snapshot.id, measured_litres: v.measured_litres, counted_at: new Date().toISOString(), expected_ledger_entries: snapshot.ledger_entries_count, notes: optional(v.notes) })
          setSnapshot(null)
          setMessage('Physical count submitted successfully.')
        }} />
      </>}
    </section>}
    <FuelTable query={query} page={page} setPage={setPage} keyOf={(row) => row.id} searchText={(row) => `${row.reference} ${row.notes ?? ''}`} columns={[
      { label: 'REFERENCE', render: (row) => row.reference },
      { label: 'DRUM', render: (row) => catalog.drums.data?.find((drum) => drum.id === row.storage_unit_id)?.code ?? row.storage_unit_id },
      { label: 'COUNTED AT', render: (row) => row.counted_at },
      { label: 'SYSTEM (L)', render: (row) => row.book_litres },
      { label: 'PHYSICAL (L)', render: (row) => row.measured_litres },
      { label: 'VARIANCE (L)', render: (row) => row.variance_litres },
      { label: 'INVESTIGATION', render: (row) => row.submitted_for_investigation ? 'Submitted' : 'Matched' },
      { label: 'NOTES', render: (row) => display(row.notes) },
    ]} />
  </>
}

export function FuelAdjustments() {
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const canApprove = hasPermission('fuel:approve_corrections')
  const [page, setPage] = useState(0)
  const [reversalPage, setReversalPage] = useState(0)
  const [drumId, setDrumId] = useState('')
  const catalog = useFuelCatalog({ drums: canManage })
  const adjustments = useQuery({ queryKey: ['fuel', 'adjustments', page], queryFn: ({ signal }) => fuelApi.adjustments({ offset: page * pageSize, limit: pageSize }, signal) })
  const reversals = useQuery({ queryKey: ['fuel', 'reversals', reversalPage], queryFn: ({ signal }) => fuelApi.reversals({ offset: reversalPage * pageSize, limit: pageSize }, signal) })
  const counts = useQuery({ queryKey: ['fuel', 'reconciliations', 'options'], queryFn: ({ signal }) => allPages(fuelApi.reconciliations, signal), enabled: canManage })
  const movements = useQuery({ queryKey: ['fuel', 'reversal-movements', drumId], queryFn: ({ signal }) => allPages((params, pageSignal) => fuelApi.movements(drumId, params, pageSignal), signal), enabled: canManage && !!drumId })
  return <>
    <p>Corrections require a reason and approval by a different authorized user. Posted movements must be reversed, never edited.</p>
    <Feedback error={catalog.error || counts.error} />
    {canManage && <FuelForm title="Submit an adjustment" fields={[
      { name: 'reference', label: 'Reference', required: true },
      { name: 'storage_unit_id', label: 'Drum', type: 'select', required: true, options: (catalog.drums.data ?? []).filter((drum) => drum.is_active).map((drum) => option(drum.id, `${drum.code} · ${drum.balance_litres} L`)) },
      { name: 'reconciliation_id', label: 'Related count', type: 'select', options: (counts.data ?? []).filter((row) => row.submitted_for_investigation).map((row) => option(row.id, `${row.reference} · variance ${row.variance_litres} L`)), hint: 'Optional; linked adjustments must exactly match a current count variance.' },
      { name: 'adjustment_type', label: 'Type', type: 'select', required: true, options: [option('opening', 'Opening balance'), option('adjustment', 'Correction / meter discrepancy'), option('loss', 'Loss'), option('spillage', 'Spillage')] },
      { name: 'litres_delta', label: 'Signed litres change', type: 'number', required: true, hint: 'Use a negative quantity for losses and spillage.' },
      { name: 'reason', label: 'Reason', type: 'textarea', required: true },
    ]} onSubmit={(v) => fuelApi.post('/adjustments', { reference: v.reference, storage_unit_id: v.storage_unit_id, reconciliation_id: optional(v.reconciliation_id), adjustment_type: v.adjustment_type, litres_delta: v.litres_delta, reason: v.reason })} />}
    <h2>Adjustments</h2>
    <FuelTable query={adjustments} page={page} setPage={setPage} keyOf={(row) => row.id} searchText={(row) => `${row.reference ?? ''} ${row.status} ${row.reason}`}
      columns={[
        { label: 'REFERENCE', render: (row) => display(row.reference) },
        { label: 'TYPE', render: (row) => display(row.adjustment_type) },
        { label: 'DRUM', render: (row) => catalog.drums.data?.find((drum) => drum.id === row.storage_unit_id)?.code ?? display(row.storage_unit_id) },
        { label: 'CHANGE (L)', render: (row) => display(row.litres_delta) },
        { label: 'REASON', render: (row) => row.reason },
        { label: 'STATUS', render: (row) => row.status },
      ]} />
    {canApprove && <FuelForm title="Review an adjustment" fields={[
      { name: 'id', label: 'Submitted adjustment', type: 'select', required: true, options: (adjustments.data ?? []).filter((row) => row.status === 'submitted').map((row) => option(row.id, `${row.reference} · ${row.litres_delta} L`)) },
      { name: 'decision', label: 'Decision', type: 'select', required: true, options: [option('approved', 'Approve and post'), option('rejected', 'Reject')] },
      { name: 'comments', label: 'Comments', type: 'textarea' },
    ]} onSubmit={(v) => fuelApi.post(`/adjustments/${v.id}/decision`, { decision: v.decision, comments: optional(v.comments) })} />}
    <h2>Reversals</h2>
    {canManage && <section className="transaction-panel">
      <label className="workflow-field"><span>Drum for reversal</span><select value={drumId} onChange={(event) => setDrumId(event.target.value)}><option value="">Select a drum</option>{catalog.drums.data?.map((drum) => <option key={drum.id} value={drum.id}>{drum.code}</option>)}</select></label>
      {drumId && <><Feedback error={movements.error} /><FuelForm key={drumId} title="Submit a reversal" fields={[
        { name: 'movement_id', label: 'Original movement', type: 'select', required: true, options: (movements.data ?? []).filter((row) => row.movement_type !== 'reversal').map((row) => option(row.id, `${row.transaction_reference} · ${row.movement_type} · ${row.litres_delta} L`)) },
        { name: 'reason', label: 'Reason', type: 'textarea', required: true },
      ]} onSubmit={(v) => fuelApi.post('/reversals', { original_movement_id: v.movement_id, reason: v.reason })} /></>}
    </section>}
    <FuelTable query={reversals} page={reversalPage} setPage={setReversalPage} keyOf={(row) => row.id}
      columns={[
        { label: 'ORIGINAL MOVEMENT', render: (row) => display(row.original_movement_id) },
        { label: 'REASON', render: (row) => row.reason },
        { label: 'STATUS', render: (row) => row.status },
        { label: 'APPROVER', render: (row) => display(row.approved_by_id) },
      ]} />
    {canApprove && <FuelForm title="Review a reversal" fields={[
      { name: 'id', label: 'Submitted reversal', type: 'select', required: true, options: (reversals.data ?? []).filter((row) => row.status === 'submitted').map((row) => option(row.id, `${row.original_movement_id} · ${row.reason}`)) },
      { name: 'decision', label: 'Decision', type: 'select', required: true, options: [option('approved', 'Approve and post'), option('rejected', 'Reject')] },
      { name: 'comments', label: 'Comments', type: 'textarea' },
    ]} onSubmit={(v) => fuelApi.post(`/reversals/${v.id}/decision`, { decision: v.decision, comments: optional(v.comments) })} />}
  </>
}
