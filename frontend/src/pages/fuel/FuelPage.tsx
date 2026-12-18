import { Link, Navigate, useParams } from 'react-router-dom'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import { FuelAdjustments, FuelReconciliations } from './FuelControl'
import { FuelAssets, FuelAssignments, FuelPumps, FuelStorage, FuelTypes } from './FuelInventory'
import { FuelIssuing, FuelReceipts, FuelRequests } from './FuelOperations'
import { FuelDashboardPage, FuelReports } from './FuelReporting'
import './fuel.css'

const pages = [
  ['dashboard', 'Dashboard'],
  ['types', 'Fuel types'],
  ['storage', 'Drums'],
  ['pumps', 'Pumps'],
  ['assignments', 'Pump assignments'],
  ['receipts', 'Receipts'],
  ['requests', 'Requests'],
  ['approvals', 'Approvals'],
  ['issuing', 'Issuing'],
  ['vehicles', 'Vehicles'],
  ['boats', 'Boats'],
  ['reconciliations', 'Reconciliation'],
  ['adjustments', 'Adjustments'],
  ['reports', 'Reports'],
  ['history', 'Transaction history'],
] as const
type Section = (typeof pages)[number][0]

export function FuelPage() {
  const { section } = useParams()
  const { canAccessPath } = usePermissions()
  const available = pages.filter(([key]) => canAccessPath(`/fuel/${key}`))
  if (!section) return available.length ? <Navigate to={`/fuel/${available[0][0]}`} replace /> : <PageState kind="error" title="Permission required" />
  const page = pages.find(([key]) => key === section)
  if (!page) return <PageState kind="error" title="Fuel page not found" />
  const selected: Section = page[0]
  return <div className="page workflow-page fuel-page">
    <div className="page-heading workflow-page-heading"><div><div className="eyebrow">FUEL MANAGEMENT</div><h1>{page[1]}</h1><p>Live fuel records in the CLZ system.</p></div></div>
    <nav className="fuel-navigation" aria-label="Fuel management sections">
      {available.map(([key, title]) => <Link key={key} to={`/fuel/${key}`} className={selected === key ? 'fuel-navigation__link fuel-navigation__link--active' : 'fuel-navigation__link'} aria-current={selected === key ? 'page' : undefined}>{title}</Link>)}
    </nav>
    {selected === 'dashboard' && <FuelDashboardPage />}
    {selected === 'types' && <FuelTypes />}
    {selected === 'storage' && <FuelStorage />}
    {selected === 'pumps' && <FuelPumps />}
    {selected === 'assignments' && <FuelAssignments />}
    {selected === 'receipts' && <FuelReceipts />}
    {selected === 'requests' && <FuelRequests key="requests" />}
    {selected === 'approvals' && <FuelRequests key="approvals" approvals />}
    {selected === 'issuing' && <FuelIssuing />}
    {selected === 'vehicles' && <FuelAssets key="vehicle" category="vehicle" />}
    {selected === 'boats' && <FuelAssets key="boat" category="boat" />}
    {selected === 'reconciliations' && <FuelReconciliations />}
    {selected === 'adjustments' && <FuelAdjustments />}
    {selected === 'reports' && <FuelReports key="reports" />}
    {selected === 'history' && <FuelReports key="history" history />}
  </div>
}
