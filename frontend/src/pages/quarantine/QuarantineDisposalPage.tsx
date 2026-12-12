import { Link } from 'react-router-dom'
import { Eye, Plus } from 'lucide-react'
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

export function QuarantineDisposalPage() {
  const { records } = useQuarantine()
  const { items } = useInventory()
  const { can } = useDemoRole()
  const activeRecords = records.filter((record) => record.status !== 'Disposed')
  const pendingApproval = records.filter(
    (record) => record.status === 'Pending Disposal Approval',
  ).length
  const quarantinedQuantity = activeRecords
    .filter((record) => record.status !== 'Identified')
    .reduce((total, record) => total + record.quantity, 0)

  return (
    <div className="page workflow-page quarantine-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY · CONTROLLED DISPOSAL</div>
          <h1>Quarantine and disposal</h1>
          <p>Identify, hold, inspect, authorize, and record controlled stock disposal.</p>
        </div>
        {can('quarantine:identify') && (
          <Link className="inventory-button inventory-button--primary" to="/quarantine-disposal/new">
            <Plus size={15} /> Identify item
          </Link>
        )}
      </div>
      <div className="workflow-demo-label">Illustrative, current-tab demo workflow</div>
      <PageState
        kind="success"
        title="Stock records are retained"
        description="A confirmed quarantine transfer removes the quantity from available stock and keeps it in a separate holding record. Disposal requires separate authorization and final recording; inventory records are never deleted."
      />
      <div className="workflow-metric-grid quarantine-metrics">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Open records</span>
          <strong>{activeRecords.length}</strong>
          <small>Items not yet disposed</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting approval</span>
          <strong>{pendingApproval}</strong>
          <small>Disposal approver action required</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Held quantity</span>
          <strong>{quarantinedQuantity}</strong>
          <small>Transferred to quarantine holding</small>
        </div>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">QUARANTINE REGISTER</span>
            <h2>Items and disposal history</h2>
            <p>{records.length} records · sample historical records do not change starting stock balances</p>
          </div>
        </div>
        {records.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table quarantine-table">
              <thead>
                <tr>
                  <th scope="col">REFERENCE</th>
                  <th scope="col">ITEM</th>
                  <th scope="col">CONDITION</th>
                  <th scope="col">QUANTITY</th>
                  <th scope="col">LOCATION</th>
                  <th scope="col">IDENTIFIED</th>
                  <th scope="col">STATUS</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => {
                  const item = items.find((entry) => entry.id === record.itemId)
                  return (
                    <tr key={record.id}>
                      <td><strong>{record.reference}</strong></td>
                      <td>
                        <strong>{item?.partNumber ?? 'Inventory item unavailable'}</strong>
                        <small>{item?.description ?? record.itemId}</small>
                      </td>
                      <td>{record.condition}</td>
                      <td>{record.quantity} {item?.unit ?? ''}</td>
                      <td>{record.quarantineLocation}</td>
                      <td>{new Date(record.identifiedAt).toLocaleDateString()}</td>
                      <td><span className={statusClass(record.status)}>{record.status}</span></td>
                      <td>
                        <Link className="inventory-icon-button" to={`/quarantine-disposal/${record.id}`} aria-label={`View ${record.reference}`}>
                          <Eye size={14} />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState
            kind="empty"
            title="No quarantine records"
            description="Items identified for quarantine will be listed here. Creating a record does not transfer stock until Stores confirms the move."
          />
        )}
      </section>
    </div>
  )
}
