import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { downloadFuelReport, fuelApi, type FuelFilters, type FuelRow } from '../../services/api/fuel'
import { Feedback } from './FuelShared'
import { display } from './fuelUtils'
import { useFuelCatalog } from './fuelHooks'

const reports = [
  ['receipts', 'Fuel receipts'],
  ['issues', 'Fuel issues'],
  ['daily-issues', 'Daily issues'],
  ['weekly-issues', 'Weekly issues'],
  ['monthly-issues', 'Monthly issues'],
  ['stock', 'Fuel stock by drum'],
  ['drum-movements', 'Drum movement history'],
  ['departmental-usage', 'Departmental fuel issued'],
  ['vehicle-issues', 'Vehicle issues'],
  ['vehicle-consumption', 'Vehicle measured consumption'],
  ['boat-issues', 'Boat issues'],
  ['boat-consumption', 'Boat measured consumption'],
  ['reconciliations', 'Stock reconciliation'],
  ['variances', 'Fuel variances'],
  ['adjustments', 'Adjustments and spillage'],
  ['user-activity', 'Fuel activity and approvals'],
] as const
type ReportName = (typeof reports)[number][0]
type ReportFilter = 'start_date' | 'end_date' | 'fuel_type_id' | 'storage_unit_id' | 'department_id' | 'asset_id'
const dates: ReportFilter[] = ['start_date', 'end_date']
const storage: ReportFilter[] = ['fuel_type_id', 'storage_unit_id']
const issue: ReportFilter[] = [...dates, ...storage, 'department_id', 'asset_id']
const consumption: ReportFilter[] = [...dates, 'fuel_type_id', 'department_id', 'asset_id']
const supported: Record<ReportName, ReportFilter[]> = {
  receipts: [...dates, ...storage], issues: issue, 'daily-issues': issue,
  'weekly-issues': issue, 'monthly-issues': issue, stock: storage,
  'drum-movements': [...dates, ...storage], 'departmental-usage': issue,
  'vehicle-issues': issue, 'vehicle-consumption': consumption,
  'boat-issues': issue, 'boat-consumption': consumption,
  reconciliations: [...dates, ...storage], variances: [...dates, ...storage],
  adjustments: [...dates, ...storage], 'user-activity': dates,
}

export function FuelDashboardPage() {
  const query = useQuery({ queryKey: ['fuel', 'dashboard'], queryFn: ({ signal }) => fuelApi.dashboard(signal) })
  if (query.isPending) return <PageState kind="loading" />
  if (query.error) return <PageState kind="error" description={query.error.message} />
  const data = query.data
  const metrics = [
    ['Diesel balance', `${data.diesel_balance_litres} L`],
    ['Petrol balance', `${data.petrol_balance_litres} L`],
    ['Active drums', data.active_drums],
    ['Active pumps', data.active_pumps],
    ['Received / net', `${data.litres_received} / ${data.net_litres_received} L`],
    ['Issued / net', `${data.litres_issued} / ${data.net_litres_issued} L`],
    ['Pending requests', data.pending_requests],
    ['Low-stock alerts', data.low_stock_alerts.length],
  ]
  return <>
    <p>Current ledger balances and lifetime gross / net quantities. Net figures account for approved reversals.</p>
    <div className="fuel-metrics">{metrics.map(([label, value]) => <div className="transaction-panel fuel-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <h2>Balances by drum</h2>
    {data.drums.length ? <section className="transaction-panel"><div className="transaction-table-scroll"><table className="transaction-table"><thead><tr><th>DRUM</th><th>LOCATION</th><th>BALANCE (L)</th><th>THRESHOLD (L)</th><th>STATUS</th></tr></thead><tbody>{data.drums.map((drum) => <tr key={drum.id}><td>{drum.code}</td><td>{drum.location}</td><td>{drum.balance_litres}</td><td>{display(drum.effective_low_stock_threshold_litres)}</td><td>{!drum.is_active ? 'Inactive' : drum.is_low_stock ? 'Low stock' : 'Active'}</td></tr>)}</tbody></table></div></section> : <PageState kind="empty" title="No fuel drums registered" />}
    <h2>Recent fuel transactions</h2>
    <RowsTable rows={data.recent_transactions} />
    <Link className="inventory-button inventory-button--secondary" to="/fuel/history">View transaction history</Link>
  </>
}

function RowsTable({ rows, columns }: { rows: FuelRow[]; columns?: string[] }) {
  if (!rows.length) return <PageState kind="empty" />
  const keys = columns ?? Object.keys(rows[0])
  return <section className="transaction-panel"><div className="transaction-table-scroll"><table className="transaction-table">
    <thead><tr>{keys.map((key) => <th key={key}>{key.replaceAll('_', ' ')}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={String(row.id ?? row.movement_id ?? index)}>{keys.map((key) => <td key={key}>{display(row[key])}</td>)}</tr>)}</tbody>
  </table></div></section>
}

export function FuelReports({ history = false }: { history?: boolean }) {
  const { hasPermission, hasAnyPermission } = usePermissions()
  const canReadAll = hasAnyPermission(['fuel:read', 'fuel:manage'])
  const permittedReports = reports.filter(([value]) =>
    (canReadAll || (value === 'stock' && hasPermission('fuel:stock_read')) ||
      (['daily-issues', 'weekly-issues', 'monthly-issues', 'departmental-usage'].includes(value) && hasPermission('fuel:usage_reports_read'))) &&
    (value !== 'user-activity' || hasPermission('audit_logs:read')),
  )
  const [name, setName] = useState<ReportName>(history ? 'drum-movements' : permittedReports[0]?.[0] ?? 'receipts')
  const [filters, setFilters] = useState<Partial<Record<ReportFilter, string>>>({})
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [exporting, setExporting] = useState(false)
  const catalog = useFuelCatalog({ types: canReadAll, drums: canReadAll, assets: canReadAll })
  const allowed = supported[name]
  const invalidDate = !!filters.start_date && !!filters.end_date && filters.start_date > filters.end_date
  const params: FuelFilters = { offset: page * 20, limit: 20 }
  for (const key of allowed) if (filters[key]) params[key] = filters[key]
  const query = useQuery({
    queryKey: ['fuel', 'reports', name, params],
    queryFn: ({ signal }) => fuelApi.report(name, params, signal),
    enabled: !invalidDate && (name !== 'user-activity' || hasPermission('audit_logs:read')),
  })
  const canExport = name !== 'user-activity' || hasPermission('audit_logs:export')
  const rows = (query.data?.rows ?? []).filter((row) => Object.values(row).some((value) => display(value).toLocaleLowerCase().includes(search.toLocaleLowerCase().trim())))
  function setFilter(key: ReportFilter, value: string) {
    setFilters((current) => ({ ...current, [key]: value }))
    setPage(0)
  }
  async function download(format: 'csv' | 'xlsx' | 'pdf') {
    setError(null)
    if (search.trim()) {
      setError(new Error('Clear the page search before exporting; it only filters the visible page.'))
      return
    }
    if ((query.data?.total ?? 0) > 5000) {
      setError(new Error('This report exceeds 5,000 records. Narrow the report filters before exporting.'))
      return
    }
    setExporting(true)
    try { await downloadFuelReport(name, { ...params, offset: 0, limit: 5000, require_complete: 'true' }, format) } catch (requestError) { setError(requestError) } finally { setExporting(false) }
  }
  return <>
    <p>Reports use posted ledger movements. Fuel issued is not fuel consumed; consumption reports use separately measured evidence. Downloads include all records matching the report filters, up to 5,000. Page search only filters the visible page and must be cleared before export.</p>
    <Feedback error={catalog.error} />
    <div className="transaction-form-grid">
      {!history && <label className="workflow-field"><span>Report</span><select value={name} onChange={(event) => { setName(event.target.value as ReportName); setFilters({}); setPage(0); setSearch('') }}>{permittedReports.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
      {allowed.includes('start_date') && <label className="workflow-field"><span>From (UTC)</span><input type="date" value={filters.start_date ?? ''} onChange={(e) => setFilter('start_date', e.target.value)} /></label>}
      {allowed.includes('end_date') && <label className="workflow-field"><span>To (UTC)</span><input type="date" value={filters.end_date ?? ''} onChange={(e) => setFilter('end_date', e.target.value)} /></label>}
      {allowed.includes('fuel_type_id') && <label className="workflow-field"><span>Fuel type{canReadAll ? '' : ' ID'}</span>{canReadAll ? <select value={filters.fuel_type_id ?? ''} onChange={(e) => setFilter('fuel_type_id', e.target.value)}><option value="">All types</option>{catalog.types.data?.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select> : <input value={filters.fuel_type_id ?? ''} onChange={(e) => setFilter('fuel_type_id', e.target.value)} placeholder="All types" />}</label>}
      {allowed.includes('storage_unit_id') && <label className="workflow-field"><span>Drum{canReadAll ? '' : ' ID'}</span>{canReadAll ? <select value={filters.storage_unit_id ?? ''} onChange={(e) => setFilter('storage_unit_id', e.target.value)}><option value="">All drums</option>{catalog.drums.data?.map((drum) => <option key={drum.id} value={drum.id}>{drum.code}</option>)}</select> : <input value={filters.storage_unit_id ?? ''} onChange={(e) => setFilter('storage_unit_id', e.target.value)} placeholder="All drums" />}</label>}
      {allowed.includes('department_id') && <label className="workflow-field"><span>Department ID</span><input value={filters.department_id ?? ''} onChange={(e) => setFilter('department_id', e.target.value)} placeholder="All departments" /></label>}
      {allowed.includes('asset_id') && <label className="workflow-field"><span>Asset{canReadAll ? '' : ' ID'}</span>{canReadAll ? <select value={filters.asset_id ?? ''} onChange={(e) => setFilter('asset_id', e.target.value)}><option value="">All assets</option>{catalog.assets.data?.map((asset) => <option key={asset.id} value={asset.id}>{asset.code} · {asset.name}</option>)}</select> : <input value={filters.asset_id ?? ''} onChange={(e) => setFilter('asset_id', e.target.value)} placeholder="All assets" />}</label>}
      <label className="workflow-field"><span>Search this page</span><input value={search} onChange={(e) => setSearch(e.target.value)} /></label>
    </div>
    {invalidDate && <div className="workflow-error" role="alert">The start date must not be after the end date.</div>}
    <div className="fuel-buttons">{canExport && (['csv', 'xlsx', 'pdf'] as const).map((format) => <button key={format} className="inventory-button inventory-button--secondary" disabled={exporting || invalidDate || query.isPending || !!query.error} type="button" onClick={() => void download(format)}>{format === 'xlsx' ? 'Excel' : format.toUpperCase()}</button>)}</div>
    <Feedback error={error} />
    {query.isPending && !invalidDate ? <PageState kind="loading" /> : query.error ? <PageState kind="error" description={query.error.message} /> : <RowsTable rows={rows} columns={query.data?.columns} />}
    <div className="fuel-pagination"><button className="inventory-button inventory-button--secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} · {query.data?.total ?? 0} records</span><button className="inventory-button inventory-button--secondary" disabled={!query.data || (page + 1) * 20 >= query.data.total} onClick={() => setPage(page + 1)}>Next</button></div>
  </>
}
