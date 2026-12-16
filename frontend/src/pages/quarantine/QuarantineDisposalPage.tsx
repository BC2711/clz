import { Link } from 'react-router-dom'
import { Eye, Plus } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useInventory } from '../../context/useInventory'
import {
  getAllDisposalRequests,
  getAllQuarantineRecords,
} from '../../services/api/stockOperations'

function statusClass(status: string): string {
  if (status === 'Disposed' || status === 'Partially Disposed') return 'quarantine-status quarantine-status--complete'
  if (status === 'Pending Approval') return 'quarantine-status quarantine-status--pending'
  if (status === 'Approved') return 'quarantine-status quarantine-status--approved'
  if (status === 'Quarantined' || status === 'Recommended for Disposal') return 'quarantine-status quarantine-status--held'
  return 'quarantine-status quarantine-status--identified'
}

export function QuarantineDisposalPage() {
  const { items } = useInventory()
  const { can } = useDemoRole()
  const quarantineQuery = useQuery({
    queryKey: ['quarantine-records'],
    queryFn: ({ signal }) => getAllQuarantineRecords(signal),
  })
  const disposalQuery = useQuery({
    queryKey: ['disposal-requests'],
    queryFn: ({ signal }) => getAllDisposalRequests(signal),
  })

  const records = quarantineQuery.data ?? []
  const disposalRequests = disposalQuery.data ?? []
  const itemById = new Map(items.map((item) => [item.id, item]))
  const pendingApproval = disposalRequests.filter((request) => request.status === 'Pending Approval').length
  const heldQuantity = records.reduce(
    (total, record) => total + Math.max(0, Number(record.quantity_quarantined) - Number(record.quantity_disposed)),
    0,
  )
  const isLoading = quarantineQuery.isLoading || disposalQuery.isLoading
  const error = quarantineQuery.error ?? disposalQuery.error

  if (isLoading) {
    return <div className="page workflow-page"><PageState kind="loading" /></div>
  }
  if (error) {
    return (
      <div className="page workflow-page">
        <PageState kind="error" title="Could not load quarantine records" description={error.message} />
      </div>
    )
  }

  return (
    <div className="page workflow-page quarantine-page">
      <div className="page-heading workflow-page-heading">
        <div>
          <div className="eyebrow">INVENTORY · CONTROLLED DISPOSAL</div>
          <h1>Quarantine and disposal</h1>
          <p>Review quarantined stock, record inspections, authorize disposal, and post final movements.</p>
        </div>
        {can('quarantine:identify') && (
          <Link className="inventory-button inventory-button--primary" to="/quarantine-disposal/new">
            <Plus size={15} /> Transfer to quarantine
          </Link>
        )}
      </div>
      <PageState
        kind="success"
        title="Quarantine and disposal records are live"
        description="Confirmed quarantine and disposal actions update stock balances and the inventory ledger."
      />
      <div className="workflow-metric-grid quarantine-metrics">
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Quarantine records</span>
          <strong>{records.length}</strong>
          <small>Records persisted by the backend</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Awaiting approval</span>
          <strong>{pendingApproval}</strong>
          <small>Disposal request decisions required</small>
        </div>
        <div className="workflow-metric-card">
          <span className="workflow-metric-card__label">Held quantity</span>
          <strong>{heldQuantity}</strong>
          <small>Undisposed quantity in quarantine</small>
        </div>
      </div>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">QUARANTINE REGISTER</span>
            <h2>Items and disposal history</h2>
            <p>{records.length} records · current backend data</p>
          </div>
        </div>
        {records.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table quarantine-table">
              <thead>
                <tr>
                  <th scope="col">ITEM</th>
                  <th scope="col">REASON</th>
                  <th scope="col">QUANTITY HELD</th>
                  <th scope="col">QUANTITY DISPOSED</th>
                  <th scope="col">RECORDED</th>
                  <th scope="col">STATUS</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => {
                  const item = itemById.get(record.item_id)
                  return (
                    <tr key={record.id}>
                      <td>
                        <strong>{item?.partNumber ?? record.item_id}</strong>
                        <small>{item?.description ?? 'Inventory item'}</small>
                      </td>
                      <td>{record.reason_type}: {record.reason}</td>
                      <td>{String(record.quantity_quarantined)} {item?.unit ?? ''}</td>
                      <td>{String(record.quantity_disposed)} {item?.unit ?? ''}</td>
                      <td>{new Date(record.recorded_at).toLocaleDateString()}</td>
                      <td><span className={statusClass(record.status)}>{record.status}</span></td>
                      <td>
                        <Link className="inventory-icon-button" to={`/quarantine-disposal/${record.id}`} aria-label={`View quarantine record ${record.id}`}>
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
            description="Stock transferred to a quarantine location will be listed here."
          />
        )}
      </section>
      <section className="transaction-panel">
        <div className="transaction-panel-heading">
          <div>
            <span className="transaction-kicker">DISPOSAL REQUESTS</span>
            <h2>Authorization history</h2>
            <p>{disposalRequests.length} requests</p>
          </div>
        </div>
        {disposalRequests.length ? (
          <div className="transaction-table-scroll">
            <table className="transaction-table">
              <thead><tr><th>REFERENCE</th><th>REASON</th><th>ITEMS</th><th>REQUESTED</th><th>STATUS</th></tr></thead>
              <tbody>
                {disposalRequests.map((request) => (
                  <tr key={request.id}>
                    <td>
                      {request.items[0]?.quarantine_record_id ? (
                        <Link to={`/quarantine-disposal/${request.items[0].quarantine_record_id}`}>{request.reference}</Link>
                      ) : request.reference}
                    </td>
                    <td>{request.reason}</td>
                    <td>{request.items.length}</td>
                    <td>{new Date(request.requested_at).toLocaleDateString()}</td>
                    <td><span className={statusClass(request.status)}>{request.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <PageState kind="empty" title="No disposal requests" description="Inspected quarantine records can be submitted for independent approval." />
        )}
      </section>
    </div>
  )
}
