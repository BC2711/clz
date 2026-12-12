import { useState } from 'react'
import { ArrowLeft, Pencil } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import {
  InventoryDataTable,
  type InventoryColumn,
} from '../../components/inventory/InventoryDataTable'
import { InventoryStatusBadge } from '../../components/inventory/InventoryStatusBadge'
import { getInventoryStatus } from '../../components/inventory/inventoryStatus'
import { PageState } from '../../components/ui/PageState'
import { useDemoRole } from '../../context/useDemoRole'
import { useInventory } from '../../context/useInventory'
import {
  inventoryHistoryByPartNumber,
  type InventoryHistoryRow,
  type InventoryItemHistory,
} from '../../data/mockInventory'

const historyTabs: { key: keyof InventoryItemHistory; label: string }[] = [
  { key: 'movements', label: 'Stock movements' },
  { key: 'goodsReceived', label: 'Goods received' },
  { key: 'issuing', label: 'Issuing' },
  { key: 'returnsAndTransfers', label: 'Returns & transfers' },
  { key: 'stocktakes', label: 'Stocktakes' },
]

const emptyHistory: InventoryItemHistory = {
  movements: [],
  goodsReceived: [],
  issuing: [],
  returnsAndTransfers: [],
  stocktakes: [],
}

function formatHistoryDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value.length === 10 ? `${value}T00:00:00` : value))
}

function getStatusClass(status: string): string {
  if (/received|returned|completed|counted/i.test(status)) return 'green'
  if (/pending|review/i.test(status)) return 'amber'
  return 'blue'
}

export function InventoryDetailPage() {
  const { itemId } = useParams()
  const location = useLocation()
  const { can } = useDemoRole()
  const { items } = useInventory()
  const [activeTab, setActiveTab] =
    useState<keyof InventoryItemHistory>('movements')
  const item = items.find((record) => record.id === itemId)

  if (!item) {
    return (
      <div className="page inventory-page">
        <PageState
          kind="error"
          title="Inventory item not found"
          description="The item may have been removed from this temporary demo session."
        >
          <Link className="inventory-inline-link" to="/inventory">
            Return to inventory
          </Link>
        </PageState>
      </div>
    )
  }

  const history =
    inventoryHistoryByPartNumber[item.partNumber] ?? emptyHistory
  const activeRows = history[activeTab]
  const columns: InventoryColumn<InventoryHistoryRow>[] = [
    {
      key: 'date',
      label: 'DATE',
      render: (row) => formatHistoryDate(row.date),
    },
    {
      key: 'reference',
      label: 'REFERENCE',
      className: 'inventory-history__reference',
      render: (row) => row.reference,
    },
    {
      key: 'description',
      label: 'ACTIVITY / DETAILS',
      className: 'inventory-history__description',
      render: (row) => row.description,
    },
    {
      key: 'quantity',
      label: 'QUANTITY',
      render: (row) => row.quantity,
    },
    {
      key: 'store',
      label: 'STORE',
      render: (row) => row.store,
    },
    {
      key: 'actor',
      label: 'RECORDED BY',
      render: (row) => row.actor,
    },
    {
      key: 'status',
      label: 'STATUS',
      render: (row) => (
        <span className={`status-badge status-badge--${getStatusClass(row.status)}`}>
          {row.status}
        </span>
      ),
    },
  ]
  const successMessage = (
    location.state as { successMessage?: string } | null
  )?.successMessage

  return (
    <div className="page inventory-page inventory-detail-page">
      <div className="page-heading inventory-detail-heading">
        <div>
          <div className="eyebrow">INVENTORY ITEM</div>
          <h1>{item.description}</h1>
          <p>
            <span className="inventory-detail-heading__part">{item.partNumber}</span>
            <span aria-hidden="true"> · </span>
            {item.category}
          </p>
        </div>
        <div className="inventory-page-heading__actions">
          <Link className="inventory-button inventory-button--secondary" to="/inventory">
            <ArrowLeft size={16} /> Inventory
          </Link>
          {can('inventory:manage') && (
            <Link
              className="inventory-button inventory-button--primary"
              to={`/inventory/${item.id}/edit`}
            >
              <Pencil size={15} /> Edit item
            </Link>
          )}
        </div>
      </div>

      {successMessage && (
        <PageState
          kind="success"
          title="Demo change applied"
          description={successMessage}
        />
      )}

      <section className="inventory-balance panel" aria-label="Current stock balance">
        <div className="inventory-balance__quantity">
          <span>Current quantity</span>
          <strong>
            {item.currentQuantity.toLocaleString()}
            <small>{item.unit}</small>
          </strong>
          <InventoryStatusBadge item={item} />
        </div>
        <div className="inventory-balance__levels">
          <div>
            <span>Minimum level</span>
            <strong>{item.minimumLevel.toLocaleString()} <small>{item.unit}</small></strong>
          </div>
          <div>
            <span>Maximum level</span>
            <strong>{item.maximumLevel.toLocaleString()} <small>{item.unit}</small></strong>
          </div>
          <div>
            <span>Stock status</span>
            <strong className={`inventory-balance__status inventory-balance__status--${getInventoryStatus(item).toLowerCase().replace(/ /g, '-')}`}>
              {getInventoryStatus(item)}
            </strong>
          </div>
        </div>
      </section>

      <section className="inventory-item-information panel">
        <div className="inventory-section-heading">
          <div>
            <h2>Item information</h2>
            <p>Current record details and storage location.</p>
          </div>
          <span className="inventory-demo-chip">DEMO DATA</span>
        </div>
        <dl className="inventory-detail-grid">
          <div><dt>Part number</dt><dd>{item.partNumber}</dd></div>
          <div><dt>Category</dt><dd>{item.category}</dd></div>
          <div><dt>Unit of measurement</dt><dd>{item.unit}</dd></div>
          <div><dt>Store</dt><dd>{item.store}</dd></div>
          <div><dt>Bin location</dt><dd>{item.binLocation}</dd></div>
          <div><dt>Supplier</dt><dd>{item.supplier ?? 'Not specified'}</dd></div>
          <div>
            <dt>Expiry date</dt>
            <dd>{item.expiryDate ? formatHistoryDate(item.expiryDate) : 'Not applicable'}</dd>
          </div>
        </dl>
      </section>

      <section className="inventory-history panel">
        <div className="inventory-section-heading">
          <div>
            <h2>Item history</h2>
            <p>Illustrative records for this item. History is not connected to a live system.</p>
          </div>
        </div>
        <div className="inventory-history__tabs" role="tablist" aria-label="Item history">
          {historyTabs.map((tab) => (
            <button
              key={tab.key}
              id={`inventory-tab-${tab.key}`}
              className={`inventory-history__tab${activeTab === tab.key ? ' inventory-history__tab--active' : ''}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              aria-controls="inventory-history-panel"
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
              <span>{history[tab.key].length}</span>
            </button>
          ))}
        </div>
        <div
          id="inventory-history-panel"
          className="inventory-history__panel"
          role="tabpanel"
          aria-labelledby={`inventory-tab-${activeTab}`}
          tabIndex={0}
        >
          <InventoryDataTable
            columns={columns}
            rows={activeRows}
            rowKey={(row) => row.id}
            caption={`${historyTabs.find((tab) => tab.key === activeTab)?.label} for ${item.partNumber}`}
            emptyMessage={`No ${historyTabs.find((tab) => tab.key === activeTab)?.label.toLocaleLowerCase()} sample records are available for this item.`}
          />
        </div>
      </section>
    </div>
  )
}
