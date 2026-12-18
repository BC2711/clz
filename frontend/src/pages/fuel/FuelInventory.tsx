import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { fuelApi, type FuelAsset, type FuelDrum, type FuelPump, type FuelType } from '../../services/api/fuel'
import { getAllDepartments } from '../../services/api/departments'
import { Feedback, FuelAction, FuelForm, FuelTable } from './FuelShared'
import { display, isoDateTime, todayLocal } from './fuelUtils'
import { allPages, useFuelCatalog } from './fuelHooks'

const pageSize = 20
const option = (value: string, label: string) => ({ value, label })
const optional = (value: string) => value || null

export function FuelTypes() {
  const { hasPermission } = usePermissions()
  const [selected, setSelected] = useState<FuelType | null>(null)
  const query = useQuery({ queryKey: ['fuel', 'types'], queryFn: ({ signal }) => fuelApi.types(signal) })
  if (query.isPending) return <PageState kind="loading" />
  if (query.error) return <PageState kind="error" description={query.error.message} />
  return <>
    <p>Type thresholds are defaults for drums without an override.</p>
    {hasPermission('fuel:manage') && <FuelForm title="Register a fuel type" fields={[
      { name: 'code', label: 'Fuel type code', required: true },
      { name: 'name', label: 'Fuel type name', required: true },
    ]} onSubmit={(values) => fuelApi.post('/types', values)} />}
    <section className="transaction-panel"><div className="transaction-table-scroll"><table className="transaction-table">
      <thead><tr><th>CODE</th><th>FUEL TYPE</th><th>DEFAULT THRESHOLD (L)</th><th>STATUS</th><th /></tr></thead>
      <tbody>{query.data.map((item) => <tr key={item.id}><td>{item.code}</td><td>{item.name}</td><td>{display(item.low_stock_threshold_litres)}</td><td>{item.is_active ? 'Active' : 'Inactive'}</td><td>{hasPermission('fuel:manage') && <button className="workflow-table-action" onClick={() => setSelected(item)}>Set threshold</button>}</td></tr>)}</tbody>
    </table></div></section>
    {selected && <FuelForm key={selected.id} title={`Default threshold: ${selected.name}`} fields={[{ name: 'threshold', label: 'Litres', type: 'number', min: '0', initial: selected.low_stock_threshold_litres === null ? '' : String(selected.low_stock_threshold_litres), hint: 'Leave blank to clear.' }]}
      onSubmit={async (values) => { const result = await fuelApi.patch<FuelType>(`/types/${selected.id}/threshold`, { low_stock_threshold_litres: optional(values.threshold) }); setSelected(result) }} />}
  </>
}

export function FuelStorage() {
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<FuelDrum | null>(null)
  const catalog = useFuelCatalog({ types: true })
  const query = useQuery({ queryKey: ['fuel', 'drums', page], queryFn: ({ signal }) => fuelApi.drums({ offset: page * pageSize, limit: pageSize }, signal) })
  const types = catalog.types.data ?? []
  return <>
    <Feedback error={catalog.error} />
    {canManage && <FuelForm title="Register a drum" fields={[
      { name: 'code', label: 'Unique drum code', required: true },
      { name: 'fuel_type_id', label: 'Fuel type', type: 'select', required: true, options: types.filter((item) => item.is_active).map((item) => option(item.id, item.name)) },
      { name: 'location', label: 'Storage location', required: true },
      { name: 'capacity_litres', label: 'Verified capacity (litres)', type: 'number', min: '0.000001', hint: 'Leave blank if capacity has not been verified.' },
      { name: 'threshold', label: 'Drum low-stock threshold (litres)', type: 'number', min: '0' },
    ]} onSubmit={(v) => fuelApi.post('/storage-units', { code: v.code, fuel_type_id: v.fuel_type_id, location: v.location, capacity_litres: optional(v.capacity_litres), low_stock_threshold_litres: optional(v.threshold) })} />}
    <FuelTable query={query} page={page} setPage={setPage} keyOf={(row) => row.id} searchText={(row) => `${row.code} ${row.location}`}
      columns={[
        { label: 'DRUM', render: (row) => row.code },
        { label: 'FUEL', render: (row) => types.find((type) => type.id === row.fuel_type_id)?.name ?? row.fuel_type_id },
        { label: 'LOCATION', render: (row) => row.location },
        { label: 'BALANCE (L)', render: (row) => display(row.balance_litres) },
        { label: 'THRESHOLD (L)', render: (row) => display(row.effective_low_stock_threshold_litres) },
        { label: 'STATUS', render: (row) => !row.is_active ? 'Inactive' : row.is_low_stock ? 'Low stock' : 'Active' },
        { label: 'ACTION', render: (row) => <button className="workflow-table-action" onClick={() => setSelected(row)}>Details</button> },
      ]} />
    {selected && canManage && <FuelForm key={`${selected.id}-${selected.ledger_entries_count}`} title={`Update ${selected.code}`} fields={[
      { name: 'location', label: 'Location', required: true, initial: selected.location },
      { name: 'capacity', label: 'Verified capacity (litres)', type: 'number', min: '0.000001', initial: selected.capacity_litres === null ? '' : String(selected.capacity_litres), hint: 'Blank clears the verified capacity.' },
      { name: 'threshold', label: 'Drum threshold (litres)', type: 'number', min: '0', initial: selected.low_stock_threshold_litres === null ? '' : String(selected.low_stock_threshold_litres), hint: 'Blank inherits the fuel-type default.' },
    ]} onSubmit={async (v) => { const result = await fuelApi.patch<FuelDrum>(`/storage-units/${selected.id}`, { location: v.location, capacity_litres: optional(v.capacity), low_stock_threshold_litres: optional(v.threshold) }); setSelected(result) }} />}
    {selected && canManage && <FuelAction label={selected.is_active ? 'Deactivate drum' : 'Activate drum'} confirm={`Change status of ${selected.code}?`} action={async () => { const result = await fuelApi.patch<FuelDrum>(`/storage-units/${selected.id}`, { is_active: !selected.is_active }); setSelected(result) }} />}
  </>
}

export function FuelPumps() {
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<FuelPump | null>(null)
  const query = useQuery({ queryKey: ['fuel', 'pumps', page], queryFn: ({ signal }) => fuelApi.pumps({ offset: page * pageSize, limit: pageSize }, signal) })
  const meterOptions = [option('unknown', 'Unknown'), option('cumulative', 'Cumulative'), option('resettable', 'Resettable')]
  return <>
    {canManage && <FuelForm title="Register a pump" fields={[
      { name: 'code', label: 'Pump code', required: true },
      { name: 'serial_number', label: 'Serial number' },
      { name: 'meter_type', label: 'Meter type', type: 'select', required: true, options: meterOptions },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ]} onSubmit={(v) => fuelApi.post('/pumps', { code: v.code, serial_number: optional(v.serial_number), meter_type: v.meter_type, notes: optional(v.notes) })} />}
    <FuelTable query={query} page={page} setPage={setPage} keyOf={(row) => row.id} searchText={(row) => `${row.code} ${row.serial_number ?? ''}`}
      columns={[
        { label: 'PUMP', render: (row) => row.code },
        { label: 'SERIAL', render: (row) => display(row.serial_number) },
        { label: 'METER', render: (row) => row.meter_type },
        { label: 'STATUS', render: (row) => row.is_active ? 'Active' : 'Inactive' },
        { label: 'ACTION', render: (row) => <button className="workflow-table-action" onClick={() => setSelected(row)}>Details</button> },
      ]} />
    {selected && canManage && <FuelForm key={selected.id} title={`Update ${selected.code}`} fields={[
      { name: 'serial_number', label: 'Serial number', initial: selected.serial_number ?? '' },
      { name: 'meter_type', label: 'Meter type', type: 'select', required: true, initial: selected.meter_type, options: meterOptions },
      { name: 'meter_change_reason', label: 'Reason for changing meter type', hint: 'Required when changing the meter configuration.' },
    ]} onSubmit={async (v) => { const result = await fuelApi.patch<FuelPump>(`/pumps/${selected.id}`, { serial_number: optional(v.serial_number), meter_type: v.meter_type, meter_change_reason: optional(v.meter_change_reason) }); setSelected(result) }} />}
    {selected && canManage && <FuelAction label={selected.is_active ? 'Deactivate pump' : 'Activate pump'} confirm={`Change status of ${selected.code}?`} action={async () => { const result = await fuelApi.patch<FuelPump>(`/pumps/${selected.id}`, { is_active: !selected.is_active }); setSelected(result) }} />}
  </>
}

export function FuelAssignments() {
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const [pumpId, setPumpId] = useState('')
  const [page, setPage] = useState(0)
  const [readingPage, setReadingPage] = useState(0)
  const catalog = useFuelCatalog({ drums: true, pumps: true })
  const assignments = useQuery({ queryKey: ['fuel', 'assignments', pumpId, page], queryFn: ({ signal }) => fuelApi.assignments(pumpId, { offset: page * pageSize, limit: pageSize }, signal), enabled: !!pumpId })
  const assignmentOptions = useQuery({ queryKey: ['fuel', 'assignment-options', pumpId], queryFn: ({ signal }) => allPages((params, pageSignal) => fuelApi.assignments(pumpId, params, pageSignal), signal), enabled: canManage && !!pumpId })
  const readings = useQuery({ queryKey: ['fuel', 'readings', pumpId, readingPage], queryFn: ({ signal }) => fuelApi.readings(pumpId, { offset: readingPage * pageSize, limit: pageSize }, signal), enabled: !!pumpId })
  return <>
    <Feedback error={catalog.error || assignmentOptions.error} />
    <label className="workflow-field"><span>Pump</span><select value={pumpId} onChange={(e) => { setPumpId(e.target.value); setPage(0); setReadingPage(0) }}><option value="">Select a pump</option>{catalog.pumps.data?.map((pump) => <option key={pump.id} value={pump.id}>{pump.code} · {pump.meter_type}</option>)}</select></label>
    {pumpId && <>
      {canManage && <FuelForm key={pumpId} title="Assign a drum" fields={[
        { name: 'storage_unit_id', label: 'Drum', type: 'select', required: true, options: (catalog.drums.data ?? []).filter((drum) => drum.is_active).map((drum) => option(drum.id, `${drum.code} · ${drum.balance_litres} L`)) },
        { name: 'starts_at', label: 'Effective from', type: 'datetime-local', required: true, initial: todayLocal() },
        { name: 'ends_at', label: 'Effective until', type: 'datetime-local' },
      ]} onSubmit={(v) => fuelApi.post(`/pumps/${pumpId}/assignments`, { storage_unit_id: v.storage_unit_id, starts_at: isoDateTime(v.starts_at), ends_at: v.ends_at ? isoDateTime(v.ends_at) : null })} />}
      <FuelTable query={assignments} page={page} setPage={setPage} keyOf={(row) => row.id} columns={[
        { label: 'DRUM', render: (row) => catalog.drums.data?.find((drum) => drum.id === row.storage_unit_id)?.code ?? row.storage_unit_id },
        { label: 'FROM', render: (row) => display(row.starts_at) },
        { label: 'UNTIL', render: (row) => display(row.ends_at) },
      ]} />
      {canManage && <FuelForm key={`close-${pumpId}`} title="Close an assignment" fields={[
        { name: 'assignment_id', label: 'Open assignment', type: 'select', required: true, options: (assignmentOptions.data ?? []).filter((item) => !item.ends_at).map((item) => option(item.id, `${catalog.drums.data?.find((drum) => drum.id === item.storage_unit_id)?.code ?? item.storage_unit_id} · ${item.starts_at}`)) },
        { name: 'ends_at', label: 'Effective until', type: 'datetime-local', required: true, initial: todayLocal() },
      ]} onSubmit={(v) => fuelApi.post(`/pumps/${pumpId}/assignments/${v.assignment_id}/close`, { ends_at: isoDateTime(v.ends_at) })} />}
      {canManage && <FuelForm key={`reading-${pumpId}`} title="Record a standalone meter reading" fields={[
        { name: 'assignment_id', label: 'Assignment', type: 'select', required: true, options: (assignmentOptions.data ?? []).map((item) => option(item.id, `${catalog.drums.data?.find((drum) => drum.id === item.storage_unit_id)?.code ?? item.storage_unit_id} · ${item.starts_at}`)) },
        { name: 'reading_type', label: 'Reading type', type: 'select', required: true, options: [option('opening', 'Opening'), option('closing', 'Closing'), option('reset', 'Reset')] },
        { name: 'reading', label: 'Meter reading', type: 'number', min: '0', required: true },
        { name: 'read_at', label: 'Read at', type: 'datetime-local', required: true, initial: todayLocal() },
        { name: 'reason', label: 'Reason', hint: 'Required for a reset.' },
      ]} onSubmit={(v) => fuelApi.post(`/pumps/${pumpId}/readings`, { pump_assignment_id: v.assignment_id, reading_type: v.reading_type, reading: v.reading, read_at: isoDateTime(v.read_at), reason: optional(v.reason) })} />}
      <h2>Meter readings</h2>
      <FuelTable query={readings} page={readingPage} setPage={setReadingPage} keyOf={(row) => row.id} columns={[
        { label: 'DATE', render: (row) => row.read_at },
        { label: 'TYPE', render: (row) => row.reading_type },
        { label: 'READING', render: (row) => row.reading },
        { label: 'DELTA (L)', render: (row) => display(row.delta_litres) },
      ]} />
    </>}
  </>
}

export function FuelAssets({ category }: { category: 'vehicle' | 'boat' }) {
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canManage = hasPermission('fuel:manage')
  const canRead = hasAnyPermission(['fuel:read', 'fuel:manage'])
  const [selected, setSelected] = useState<FuelAsset | null>(null)
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const catalog = useFuelCatalog({ types: true, assets: true })
  const departments = useQuery({ queryKey: ['departments', 'fuel-catalog'], queryFn: ({ signal }) => getAllDepartments(signal), enabled: canManage })
  const filtered = (catalog.assets.data ?? []).filter((asset) =>
    asset.asset_type === category &&
    `${asset.code} ${asset.name} ${asset.registration_number ?? ''} ${asset.boat_identifier ?? ''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  const rows = filtered.slice(page * pageSize, (page + 1) * pageSize)
  return <>
    <Feedback error={catalog.error || departments.error} />
    {canManage && <FuelForm key={category} title={`Register ${category}`} fields={[
      { name: 'code', label: 'Asset code', required: true },
      { name: 'name', label: 'Description', required: true },
      { name: 'identifier', label: category === 'vehicle' ? 'Vehicle registration' : 'Boat identifier', required: true },
      ...(category === 'boat' ? [{ name: 'engine', label: 'Engine identifier' }] : []),
      { name: 'department_id', label: 'Department', type: 'select', required: true, options: (departments.data ?? []).map((department) => option(department.id, `${department.code} · ${department.name}`)), hint: departments.isPending ? 'Loading departments…' : undefined },
    ]} onSubmit={(v) => fuelApi.post('/assets', { code: v.code, name: v.name, asset_type: category, department_id: v.department_id, ...(category === 'vehicle' ? { registration_number: v.identifier } : { boat_identifier: v.identifier, engine_identifier: optional(v.engine) }) })} />}
    {catalog.loading ? <PageState kind="loading" /> : catalog.error ? null : <section className="transaction-panel">
      <label className="workflow-field fuel-search"><span>Search assets</span><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0) }} /></label>
      <div className="transaction-table-scroll"><table className="transaction-table"><thead><tr><th>CODE</th><th>DESCRIPTION</th><th>IDENTIFIER</th><th>DEPARTMENT</th><th>STATUS</th><th /></tr></thead>
        <tbody>{rows.map((asset) => <tr key={asset.id}><td>{asset.code}</td><td>{asset.name}</td><td>{display(category === 'vehicle' ? asset.registration_number : asset.boat_identifier)}</td><td>{display(asset.department_id)}</td><td>{asset.is_active ? 'Active' : 'Inactive'}</td><td><button className="workflow-table-action" onClick={() => setSelected(asset)}>Details</button></td></tr>)}</tbody></table></div>
      {!rows.length && <PageState kind="empty" />}
      <div className="fuel-pagination"><button className="inventory-button inventory-button--secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1}</span><button className="inventory-button inventory-button--secondary" disabled={(page + 1) * pageSize >= filtered.length} onClick={() => setPage(page + 1)}>Next</button></div>
    </section>}
    {selected && canManage && <FuelForm key={selected.id} title={`Update ${selected.code}`} fields={[
      { name: 'name', label: 'Description', required: true, initial: selected.name },
      { name: 'identifier', label: category === 'vehicle' ? 'Registration' : 'Boat identifier', required: true, initial: (category === 'vehicle' ? selected.registration_number : selected.boat_identifier) ?? '' },
      ...(category === 'boat' ? [{ name: 'engine', label: 'Engine identifier', initial: selected.engine_identifier ?? '' }] : []),
      { name: 'department_id', label: 'Department', type: 'select', required: true, initial: selected.department_id ?? '', options: (departments.data ?? []).map((department) => option(department.id, `${department.code} · ${department.name}`)) },
    ]} onSubmit={async (v) => { const result = await fuelApi.patch<FuelAsset>(`/assets/${selected.id}`, { name: v.name, department_id: v.department_id, ...(category === 'vehicle' ? { registration_number: v.identifier } : { boat_identifier: v.identifier, engine_identifier: optional(v.engine) }) }); setSelected(result) }} />}
    {selected && canManage && <FuelAction label={selected.is_active ? 'Deactivate asset' : 'Activate asset'} confirm={`Change status of ${selected.code}?`} action={async () => { const result = await fuelApi.patch<FuelAsset>(`/assets/${selected.id}`, { is_active: !selected.is_active }); setSelected(result) }} />}
    {selected && canRead && <>
      <h2>{selected.code}: issued fuel and measured consumption</h2>
      <p>Issued litres are not automatically consumption. Consumption requires independent measurement and evidence.</p>
      {canManage && <FuelForm key={`measure-${selected.id}`} title="Record measured consumption" fields={[
        { name: 'fuel_type_id', label: 'Fuel type', type: 'select', required: true, options: (catalog.types.data ?? []).map((type) => option(type.id, type.name)) },
        { name: 'period_start', label: 'Period start', type: 'datetime-local', required: true },
        { name: 'period_end', label: 'Period end', type: 'datetime-local', required: true },
        { name: 'start_reading', label: category === 'vehicle' ? 'Starting odometer (km)' : 'Starting engine hours', type: 'number', min: '0', required: true },
        { name: 'end_reading', label: category === 'vehicle' ? 'Ending odometer (km)' : 'Ending engine hours', type: 'number', min: '0', required: true },
        { name: 'litres_consumed', label: 'Measured litres consumed', type: 'number', min: '0', required: true },
        { name: 'evidence_reference', label: 'Evidence reference', required: true },
      ]} onSubmit={(v) => fuelApi.post(`/assets/${selected.id}/consumption`, { ...v, period_start: isoDateTime(v.period_start), period_end: isoDateTime(v.period_end) })} />}
      <h3>Issue history</h3><AssetHistory key={`issues-${selected.id}`} assetId={selected.id} kind="issues" />
      <h3>Measured consumption</h3><AssetHistory key={`consumption-${selected.id}`} assetId={selected.id} kind="consumption" />
    </>}
  </>
}

function AssetHistory({ assetId, kind }: { assetId: string; kind: 'issues' | 'consumption' }) {
  const [page, setPage] = useState(0)
  const query = useQuery({
    queryKey: ['fuel', 'asset-history', assetId, kind, page],
    queryFn: ({ signal }) => kind === 'issues'
      ? fuelApi.assetIssues(assetId, { offset: page * pageSize, limit: pageSize }, signal)
      : fuelApi.consumption(assetId, { offset: page * pageSize, limit: pageSize }, signal),
  })
  const columns = Object.keys(query.data?.[0] ?? {}).map((column) => ({
    label: column.replaceAll('_', ' '),
    render: (row: import('../../services/api/fuel').FuelRow) => display(row[column]),
  }))
  return <FuelTable query={query} page={page} setPage={setPage} keyOf={(row) => String(row.id ?? row.issue_id)} columns={columns} />
}
