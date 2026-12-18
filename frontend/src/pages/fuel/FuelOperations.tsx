import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { useAuth } from '../../context/useAuth'
import { usePermissions } from '../../context/usePermissions'
import { fuelApi } from '../../services/api/fuel'
import { getAllSuppliers } from '../../services/api/procurement'
import { Feedback, FuelAction, FuelForm, FuelTable } from './FuelShared'
import { display, isoDateTime, todayLocal } from './fuelUtils'
import { allPages, useFuelCatalog } from './fuelHooks'

const pageSize = 20
const option = (value: string, label: string) => ({ value, label })
const optional = (value: string) => value || null

export function FuelRequests({ approvals = false }: { approvals?: boolean }) {
  const { user } = useAuth()
  const { hasPermission } = usePermissions()
  const canRequest = hasPermission('fuel:request')
  const [page, setPage] = useState(0)
  const [status, setStatus] = useState(approvals ? 'submitted' : '')
  const catalog = useFuelCatalog({ types: true, assets: true })
  const query = useQuery({ queryKey: ['fuel', 'requests', page, status], queryFn: ({ signal }) => fuelApi.requests({ offset: page * pageSize, limit: pageSize, status: status || undefined }, signal) })
  return <>
    <Feedback error={catalog.error} />
    {!approvals && canRequest && <FuelForm title="Submit a fuel request" fields={[
      { name: 'reference', label: 'Request reference', required: true },
      { name: 'department_id', label: 'Your department', type: 'select', required: true, options: (user?.department_ids ?? []).map((id) => option(id, id)), hint: 'Only departments assigned to your account can request fuel.' },
      { name: 'asset_id', label: 'Vehicle or boat', type: 'select', required: true, options: (catalog.assets.data ?? []).filter((asset) => asset.is_active).map((asset) => option(asset.id, `${asset.code} · ${asset.name}`)) },
      { name: 'fuel_type_id', label: 'Fuel type', type: 'select', required: true, options: (catalog.types.data ?? []).filter((type) => type.is_active).map((type) => option(type.id, type.name)) },
      { name: 'litres_requested', label: 'Requested litres', type: 'number', min: '0.000001', required: true },
      { name: 'destination', label: 'Destination', required: true },
      { name: 'purpose', label: 'Purpose', type: 'textarea', required: true },
      { name: 'required_date', label: 'Required date', type: 'date', required: true },
    ]} onSubmit={(v) => fuelApi.post('/requests', v)} />}
    <label className="workflow-field"><span>Status</span><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0) }}><option value="">All statuses</option>{['submitted', 'approved', 'rejected', 'cancelled', 'draft'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    <FuelTable query={query} page={page} setPage={setPage} keyOf={(row) => row.id} searchText={(row) => `${row.reference} ${row.destination} ${row.status}`}
      columns={[
        { label: 'REFERENCE', render: (row) => row.reference },
        { label: 'ASSET', render: (row) => catalog.assets.data?.find((asset) => asset.id === row.asset_id)?.code ?? row.asset_id },
        { label: 'FUEL', render: (row) => catalog.types.data?.find((type) => type.id === row.fuel_type_id)?.name ?? row.fuel_type_id },
        { label: 'LITRES', render: (row) => row.litres_requested },
        { label: 'DESTINATION', render: (row) => row.destination },
        { label: 'STATUS', render: (row) => row.status },
        { label: 'DECISION NOTES', render: (row) => display(row.decision_notes) },
      ]} />
    {approvals && <FuelForm title="Review a submitted request" fields={[
      { name: 'request_id', label: 'Request', type: 'select', required: true, options: (query.data ?? []).filter((row) => row.status === 'submitted' && row.requested_by_id !== user?.id).map((row) => option(row.id, `${row.reference} · ${row.litres_requested} L`)), hint: 'You cannot review your own request.' },
      { name: 'decision', label: 'Decision', type: 'select', required: true, options: [option('approved', 'Approve'), option('rejected', 'Reject')] },
      { name: 'comments', label: 'Comments', type: 'textarea' },
    ]} onSubmit={(v) => fuelApi.post(`/requests/${v.request_id}/decision`, { decision: v.decision, comments: optional(v.comments) })} />}
  </>
}

export function FuelReceipts() {
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const canListSuppliers = hasAnyPermission(['suppliers:read', 'suppliers:manage'])
  const [page, setPage] = useState(0)
  const [lines, setLines] = useState(1)
  const catalog = useFuelCatalog({ types: true, drums: true })
  const suppliers = useQuery({ queryKey: ['fuel', 'suppliers'], queryFn: ({ signal }) => getAllSuppliers(signal, true), enabled: canManage && canListSuppliers })
  const query = useQuery({ queryKey: ['fuel', 'receipts', page], queryFn: ({ signal }) => fuelApi.receipts({ offset: page * pageSize, limit: pageSize }, signal) })
  return <>
    <Feedback error={catalog.error || suppliers.error} />
    {canManage && <>
      <FuelForm title="Create delivery receipt" fields={[
        { name: 'reference', label: 'Receipt reference', required: true },
        canListSuppliers
          ? { name: 'supplier_id', label: 'Supplier', type: 'select', required: true, options: (suppliers.data ?? []).map((supplier) => option(supplier.id, `${supplier.code} · ${supplier.name}`)), hint: suppliers.isPending ? 'Loading suppliers…' : undefined }
          : { name: 'supplier_id', label: 'Supplier ID', required: true, hint: 'Use an existing CLZ supplier ID; supplier listing requires supplier permissions.' },
        { name: 'delivery_reference', label: 'Delivery note/reference', required: true },
        { name: 'fuel_type_id', label: 'Fuel type', type: 'select', required: true, options: (catalog.types.data ?? []).filter((type) => type.is_active).map((type) => option(type.id, type.name)) },
        { name: 'litres_received', label: 'Total received litres', type: 'number', min: '0.000001', required: true },
        { name: 'received_at', label: 'Delivery time', type: 'datetime-local', required: true, initial: todayLocal() },
        ...Array.from({ length: lines }, (_, index) => [
          { name: `drum_${index}`, label: `Allocation ${index + 1}: drum`, type: 'select' as const, required: true, options: (catalog.drums.data ?? []).filter((drum) => drum.is_active).map((drum) => option(drum.id, drum.code)) },
          { name: `litres_${index}`, label: `Allocation ${index + 1}: litres`, type: 'number' as const, min: '0.000001', required: true },
        ]).flat(),
        { name: 'notes', label: 'Notes', type: 'textarea' },
      ]} onSubmit={(v) => fuelApi.post('/receipts', {
        reference: v.reference, supplier_id: v.supplier_id, delivery_reference: v.delivery_reference,
        fuel_type_id: v.fuel_type_id, litres_received: v.litres_received, received_at: isoDateTime(v.received_at),
        notes: optional(v.notes), lines: Array.from({ length: lines }, (_, index) => ({ storage_unit_id: v[`drum_${index}`], litres: v[`litres_${index}`] })),
      })}>
        <p>Allocations must total the delivery quantity and use drums of the selected fuel type.</p>
        <button type="button" className="inventory-button inventory-button--secondary" onClick={() => setLines(lines + 1)}>Add allocation</button>
        {lines > 1 && <button type="button" className="inventory-button inventory-button--secondary" onClick={() => setLines(lines - 1)}>Remove last allocation</button>}
      </FuelForm>
    </>}
    <FuelTable query={query} page={page} setPage={setPage} keyOf={(row) => row.id} searchText={(row) => `${row.reference} ${row.delivery_reference ?? ''} ${row.status}`}
      columns={[
        { label: 'REFERENCE', render: (row) => row.reference },
        { label: 'DELIVERY', render: (row) => display(row.delivery_reference) },
        { label: 'RECEIVED', render: (row) => row.received_at },
        { label: 'LITRES', render: (row) => display(row.litres_received) },
        { label: 'ALLOCATIONS', render: (row) => row.lines.map((line) => `${catalog.drums.data?.find((drum) => drum.id === line.storage_unit_id)?.code ?? line.storage_unit_id}: ${line.litres} L`).join(', ') },
        { label: 'STATUS', render: (row) => row.status },
        { label: 'ACTION', render: (row) => canManage && row.status === 'draft' ? <FuelAction label="Confirm and post" confirm="Post this delivery to the fuel ledger?" action={() => fuelApi.post(`/receipts/${row.id}/post`)} /> : '—' },
      ]} />
  </>
}

export function FuelIssuing() {
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const [page, setPage] = useState(0)
  const [issueId, setIssueId] = useState('')
  const [pumpId, setPumpId] = useState('')
  const [assignmentAsOf, setAssignmentAsOf] = useState(0)
  const catalog = useFuelCatalog({ types: true, drums: true, pumps: true, requests: canManage })
  const query = useQuery({ queryKey: ['fuel', 'issues', page], queryFn: ({ signal }) => fuelApi.issues({ offset: page * pageSize, limit: pageSize }, signal) })
  const issue = useQuery({ queryKey: ['fuel', 'issue', issueId], queryFn: ({ signal }) => fuelApi.issue(issueId, signal), enabled: !!issueId })
  const assignments = useQuery({ queryKey: ['fuel', 'issue-assignments', pumpId], queryFn: ({ signal }) => allPages((params, pageSignal) => fuelApi.assignments(pumpId, params, pageSignal), signal), enabled: !!pumpId })
  const activeAssignments = (assignments.data ?? []).filter((item) => new Date(item.starts_at).getTime() <= assignmentAsOf && (!item.ends_at || new Date(item.ends_at).getTime() > assignmentAsOf))
  const selectedIssue = issue.data
  const selectedPump = catalog.pumps.data?.find((pump) => pump.id === pumpId)
  return <>
    <p>Create a draft, add a pump and drum line, record required meter readings, then explicitly post. Drafts remain available if a step fails.</p>
    <Feedback error={catalog.error} />
    {canManage && <FuelForm title="Create dispensing draft" fields={[
      { name: 'reference', label: 'Issue reference', required: true },
      { name: 'request_id', label: 'Approved request', type: 'select', required: true, options: (catalog.requests.data ?? []).filter((request) => request.status === 'approved').map((request) => option(request.id, `${request.reference} · ${request.litres_requested} L`)) },
      { name: 'driver_or_operator', label: 'Driver or operator', required: true },
      { name: 'odometer', label: 'Vehicle odometer (km)', type: 'number', min: '0' },
      { name: 'engine_hours', label: 'Boat engine hours', type: 'number', min: '0' },
    ]} onSubmit={async (v) => { const result = await fuelApi.post<{ id: string }>('/issues', { reference: v.reference, request_id: v.request_id, driver_or_operator: v.driver_or_operator, odometer: optional(v.odometer), engine_hours: optional(v.engine_hours) }); setIssueId(result.id) }} />}
    <FuelTable query={query} page={page} setPage={setPage} keyOf={(row) => row.id} searchText={(row) => `${row.reference} ${row.status} ${row.driver_or_operator ?? ''}`} columns={[
      { label: 'REFERENCE', render: (row) => row.reference },
      { label: 'DRIVER / OPERATOR', render: (row) => display(row.driver_or_operator) },
      { label: 'ISSUED AT', render: (row) => display(row.issued_at) },
      { label: 'STATUS', render: (row) => row.status },
      { label: 'ACTION', render: (row) => <button className="workflow-table-action" onClick={() => setIssueId(row.id)}>Open</button> },
    ]} />
    {issueId && (issue.isPending ? <PageState kind="loading" /> : issue.error ? <Feedback error={issue.error} /> : selectedIssue && <>
      <section className="transaction-panel"><h2>{selectedIssue.reference} · {selectedIssue.status}</h2><p>Request: {selectedIssue.request.reference} · {selectedIssue.request.litres_requested} L · {selectedIssue.request.destination}</p>
        {selectedIssue.lines.length ? <div className="transaction-table-scroll"><table className="transaction-table"><thead><tr><th>LINE</th><th>DRUM</th><th>LITRES</th><th>METER</th><th>READINGS</th></tr></thead><tbody>{selectedIssue.lines.map((line) => <tr key={line.id}><td>{line.line_number}</td><td>{catalog.drums.data?.find((drum) => drum.id === line.storage_unit_id)?.code ?? line.storage_unit_id}</td><td>{line.litres}</td><td>{display(line.meter_type_snapshot)} / {line.measurement_method}</td><td>{line.readings.map((reading) => `${reading.reading_type}: ${reading.reading}`).join(', ') || '—'}</td></tr>)}</tbody></table></div> : <PageState kind="empty" title="No dispensing lines yet" />}
      </section>
      {canManage && selectedIssue.status === 'draft' && <>
        <label className="workflow-field"><span>Dispensing pump</span><select value={pumpId} onChange={(event) => { setPumpId(event.target.value); setAssignmentAsOf(Date.now()) }}><option value="">Select a pump</option>{catalog.pumps.data?.filter((pump) => pump.is_active).map((pump) => <option key={pump.id} value={pump.id}>{pump.code} · {pump.meter_type}</option>)}</select></label>
        {pumpId && <><Feedback error={assignments.error} /><FuelForm key={`line-${issueId}-${pumpId}`} title="Add dispensing line" fields={[
          { name: 'assignment_id', label: 'Effective drum assignment', type: 'select', required: true, options: activeAssignments.map((item) => option(item.id, `${catalog.drums.data?.find((drum) => drum.id === item.storage_unit_id)?.code ?? item.storage_unit_id} · ${item.starts_at}`)) },
          { name: 'litres', label: 'Dispensed litres', type: 'number', min: '0.000001', required: true },
          { name: 'measurement_method', label: 'Measurement', type: 'select', required: true, options: [option('meter', 'Meter'), option('manual', 'Manual')] },
          { name: 'manual_reason', label: 'Manual measurement reason', hint: 'Required for manual measurement or an unknown meter.' },
        ]} onSubmit={(v) => {
          const assignment = activeAssignments.find((item) => item.id === v.assignment_id)
          const now = Date.now()
          if (!assignment || new Date(assignment.starts_at).getTime() > now || (assignment.ends_at && new Date(assignment.ends_at).getTime() <= now)) throw new Error('Select a currently effective pump assignment.')
          return fuelApi.post(`/issues/${issueId}/lines`, { storage_unit_id: assignment.storage_unit_id, pump_assignment_id: assignment.id, line_number: Math.max(0, ...selectedIssue.lines.map((line) => line.line_number)) + 1, litres: v.litres, measurement_method: v.measurement_method, manual_reason: optional(v.manual_reason) })
        }} />
        {selectedPump && <p>Meter configuration: {selectedPump.meter_type}. Cumulative meters need opening and closing readings; resettable meters need a closing volume. Unknown meters require manual litres and a reason.</p>}
        <FuelForm key={`issue-reading-${issueId}-${pumpId}`} title="Record an issue meter reading" fields={[
          { name: 'line_id', label: 'Issue line', type: 'select', required: true, options: selectedIssue.lines.filter((line) => line.pump_id === pumpId && line.pump_assignment_id).map((line) => option(line.id, `Line ${line.line_number} · ${line.litres} L`)) },
          { name: 'reading_type', label: 'Reading type', type: 'select', required: true, options: [option('opening', 'Opening'), option('closing', 'Closing')] },
          { name: 'reading', label: 'Reading', type: 'number', min: '0', required: true },
          { name: 'read_at', label: 'Reading time', type: 'datetime-local', required: true, initial: todayLocal() },
        ]} onSubmit={(v) => {
          const line = selectedIssue.lines.find((item) => item.id === v.line_id)
          if (!line?.pump_assignment_id) throw new Error('Select a line with a pump assignment.')
          return fuelApi.post(`/pumps/${pumpId}/readings`, { pump_assignment_id: line.pump_assignment_id, issue_line_id: line.id, reading_type: v.reading_type, reading: v.reading, read_at: isoDateTime(v.read_at) })
        }} /></>}
        <FuelAction label="Confirm and post issue" confirm="Post this issue and deduct fuel from the selected drum?" action={() => fuelApi.post(`/issues/${issueId}/post`)} />
        <FuelForm key={`cancel-${issueId}`} title="Cancel draft issue" fields={[{ name: 'reason', label: 'Reason', type: 'textarea', required: true }]} submitLabel="Cancel draft" onSubmit={(v) => fuelApi.post(`/issues/${issueId}/cancel`, { reason: v.reason })} />
      </>}
    </>)}
  </>
}
