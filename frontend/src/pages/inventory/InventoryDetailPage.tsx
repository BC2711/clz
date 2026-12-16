import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArchiveX,
  Pencil,
  RotateCcw,
} from 'lucide-react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  InventoryDataTable,
  type InventoryColumn,
} from '../../components/inventory/InventoryDataTable'
import { InventoryStatusBadge } from '../../components/inventory/InventoryStatusBadge'
import { getInventoryStatus } from '../../components/inventory/inventoryStatus'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { PageState } from '../../components/ui/PageState'
import { usePermissions } from '../../context/usePermissions'
import type {
  InventoryHistoryRow,
} from '../../data/mockInventory'
import { ApiError } from '../../services/api/client'
import {
  deactivateInventoryItem,
  getInventoryCategories,
  getInventoryItem,
  getInventoryItems,
  getInventoryStores,
  getInventorySuppliers,
  getInventoryUnits,
  getItemMovements,
  getStockBalances,
  updateInventoryItem,
  type StockMovement,
} from '../../services/api/inventory'
import { mapInventoryItemRecord } from '../../services/api/inventoryMapper'

const movementTabs = [
  { key: 'all', label: 'All movements' },
  { key: 'receipt', label: 'Goods received' },
  { key: 'issue', label: 'Issues' },
  { key: 'return', label: 'Returns' },
  { key: 'transfer', label: 'Transfers' },
  { key: 'other', label: 'Adjustments & disposal' },
] as const

type MovementTab = (typeof movementTabs)[number]['key']

function formatHistoryDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function movementRow(movement: StockMovement): InventoryHistoryRow {
  const quantityIn = Number(movement.quantity_in)
  const quantityOut = Number(movement.quantity_out)
  const amount = quantityIn > 0 ? quantityIn : -quantityOut
  const transactionLabel = movement.transaction_type.replaceAll('_', ' ')
  return {
    id: movement.id,
    date: movement.transaction_at,
    reference: movement.reference_number,
    description: movement.remarks || transactionLabel,
    quantity: `${amount > 0 ? '+' : ''}${amount.toLocaleString()}`,
    store: movement.store_code,
    actor: movement.responsible_user_id ?? '—',
    status: transactionLabel,
  }
}

function movementMatchesTab(
  movement: StockMovement,
  tab: MovementTab,
): boolean {
  if (tab === 'all') return true
  if (tab === 'other') {
    return movement.transaction_type === 'adjustment' ||
      movement.transaction_type === 'disposal'
  }
  return movement.transaction_type === tab
}

function movementTypeLabel(tab: MovementTab): string {
  return movementTabs.find((entry) => entry.key === tab)?.label.toLowerCase() ?? 'movements'
}

export function InventoryDetailPage() {
  const { itemId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can, hasPermission } = usePermissions()
  const canManageItems = can('inventory:manage')
  const canReadBalances = hasPermission('inventory:read')
  const canViewSuppliers = can('suppliers:view')
  const [activeTab, setActiveTab] = useState<MovementTab>('all')
  const [confirmDeactivate, setConfirmDeactivate] = useState(false)
  const [actionError, setActionError] = useState('')
  const [actionPending, setActionPending] = useState(false)
  const itemQuery = useQuery({
    queryKey: ['inventory', 'item', itemId],
    queryFn: ({ signal }) => getInventoryItem(itemId!, signal),
    enabled: Boolean(itemId),
  })
  const quantityQuery = useQuery({
    queryKey: ['inventory', 'item-quantity', itemId, itemQuery.data?.part_number],
    queryFn: async ({ signal }) => {
      const response = await getInventoryItems(
        {
          search: itemQuery.data?.part_number,
          includeInactive: canManageItems,
          offset: 0,
          limit: 200,
        },
        signal,
      )
      const itemEntry = response.items.find((entry) => entry.id === itemId)
      if (!itemEntry) {
        throw new Error('The item balance was not returned by the inventory API.')
      }
      return itemEntry
    },
    enabled: Boolean(itemQuery.data && itemId),
  })
  const categoriesQuery = useQuery({
    queryKey: ['inventory', 'categories', 'all'],
    queryFn: ({ signal }) => getInventoryCategories(true, signal),
  })
  const unitsQuery = useQuery({
    queryKey: ['inventory', 'units', 'all'],
    queryFn: ({ signal }) => getInventoryUnits(true, signal),
  })
  const storesQuery = useQuery({
    queryKey: ['inventory', 'stores', 'all'],
    queryFn: ({ signal }) => getInventoryStores(true, signal),
  })
  const suppliersQuery = useQuery({
    queryKey: ['inventory', 'suppliers', 'all'],
    queryFn: ({ signal }) => getInventorySuppliers(false, signal),
    enabled: canViewSuppliers && Boolean(itemQuery.data?.supplier_id),
  })
  const balancesQuery = useQuery({
    queryKey: ['inventory', 'item-balances', itemId],
    queryFn: ({ signal }) => getStockBalances(itemId!, signal),
    enabled: canReadBalances && Boolean(itemId),
  })
  const movementQuery = useInfiniteQuery({
    queryKey: ['inventory', 'item-movements', itemId],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      getItemMovements(itemId!, pageParam, 50, signal),
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === 50 ? pages.length * 50 : undefined,
    enabled: canReadBalances && Boolean(itemId),
  })

  const item = useMemo(() => {
    const record = itemQuery.data
    const listEntry = quantityQuery.data
    if (!record || !listEntry) return undefined
    return mapInventoryItemRecord(record, Number(listEntry.quantity_on_hand), {
      categories: categoriesQuery.data ?? [],
      units: unitsQuery.data ?? [],
      stores: storesQuery.data ?? [],
      suppliers: suppliersQuery.data,
      balances: canReadBalances ? balancesQuery.data : undefined,
    })
  }, [
    itemQuery.data,
    quantityQuery.data,
    categoriesQuery.data,
    unitsQuery.data,
    storesQuery.data,
    suppliersQuery.data,
    canReadBalances,
    balancesQuery.data,
  ])
  const movements = movementQuery.data?.pages.flat() ?? []
  const filteredMovements = movements.filter((movement) =>
    movementMatchesTab(movement, activeTab),
  )
  const historyRows = filteredMovements.map(movementRow)
  const successMessage =
    location.state &&
    typeof location.state === 'object' &&
    'successMessage' in location.state &&
    typeof location.state.successMessage === 'string'
      ? location.state.successMessage
      : ''
  const loadError =
    itemQuery.error ??
    quantityQuery.error ??
    categoriesQuery.error ??
    unitsQuery.error ??
    storesQuery.error ??
    (canViewSuppliers ? suppliersQuery.error : null) ??
    (canReadBalances ? balancesQuery.error : null) ??
    (canReadBalances ? movementQuery.error : null)

  const historyColumns: InventoryColumn<InventoryHistoryRow>[] = [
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
      label: 'TYPE',
      render: (row) => row.status,
    },
  ]

  const changeActivation = async (activate: boolean) => {
    if (!itemId) return
    setActionError('')
    setActionPending(true)
    try {
      if (activate) {
        await updateInventoryItem(itemId, { is_active: true })
      } else {
        await deactivateInventoryItem(itemId)
      }
      await queryClient.invalidateQueries({ queryKey: ['inventory'] })
      if (!activate) {
        navigate('/inventory', {
          state: { successMessage: 'Item deactivated successfully.' },
        })
      }
    } catch (error) {
      setActionError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'The item status could not be updated.',
      )
    } finally {
      setActionPending(false)
      setConfirmDeactivate(false)
    }
  }

  if (itemQuery.isPending || (itemQuery.data && quantityQuery.isPending)) {
    return <PageState kind="loading" title="Loading inventory item" />
  }
  if (loadError) {
    return (
      <PageState
        kind="error"
        title="Inventory details could not be loaded"
        description={
          loadError instanceof Error
            ? loadError.message
            : 'The inventory request failed.'
        }
      >
        <Link className="inventory-inline-link" to="/inventory">
          Return to inventory
        </Link>
      </PageState>
    )
  }
  if (!item) {
    return (
      <div className="page inventory-page">
        <PageState
          kind="error"
          title="Inventory item not found"
          description="The item may have been deactivated or the link is invalid."
        >
          <Link className="inventory-inline-link" to="/inventory">
            Return to inventory
          </Link>
        </PageState>
      </div>
    )
  }

  const balanceRows = balancesQuery.data ?? []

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
          {canManageItems && (
            <Link
              className="inventory-button inventory-button--secondary"
              to={`/inventory/${item.id}/edit`}
            >
              <Pencil size={15} /> Edit item
            </Link>
          )}
          {canManageItems && item.isActive && (
            <button
              className="inventory-button inventory-button--danger"
              type="button"
              disabled={actionPending}
              onClick={() => setConfirmDeactivate(true)}
            >
              <ArchiveX size={15} /> Deactivate
            </button>
          )}
          {canManageItems && !item.isActive && (
            <button
              className="inventory-button inventory-button--primary"
              type="button"
              disabled={actionPending}
              onClick={() => void changeActivation(true)}
            >
              <RotateCcw size={15} /> Reactivate
            </button>
          )}
        </div>
      </div>

      {successMessage && (
        <PageState kind="success" title="Changes saved" description={successMessage} />
      )}
      {actionError && <div className="workflow-error" role="alert">{actionError}</div>}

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
            <strong>
              {item.maximumLevel?.toLocaleString() ?? 'Not set'}
              {item.maximumLevel !== null && <small>{item.unit}</small>}
            </strong>
          </div>
          <div>
            <span>Stock status</span>
            <strong>{getInventoryStatus(item)}</strong>
          </div>
        </div>
      </section>

      <section className="inventory-item-information panel">
        <div className="inventory-section-heading">
          <div>
            <h2>Item information</h2>
            <p>Master record details and current storage locations.</p>
          </div>
        </div>
        <dl className="inventory-detail-grid">
          <div><dt>Part number</dt><dd>{item.partNumber}</dd></div>
          <div><dt>Category</dt><dd>{item.category}</dd></div>
          <div><dt>Unit of measurement</dt><dd>{item.unit}</dd></div>
          <div><dt>Supplier</dt><dd>{item.supplier ?? 'Not specified'}</dd></div>
          <div>
            <dt>Expiry date</dt>
            <dd>{item.expiryDate ? formatHistoryDate(item.expiryDate) : 'Not applicable'}</dd>
          </div>
          <div><dt>Item status</dt><dd>{item.isActive ? 'Active' : 'Inactive'}</dd></div>
        </dl>
        {canReadBalances ? (
          balanceRows.length > 0 ? (
            <div className="transaction-table-scroll">
              <table className="transaction-table">
                <thead>
                  <tr>
                    <th scope="col">STORE</th>
                    <th scope="col">BIN LOCATION</th>
                    <th scope="col">QUANTITY</th>
                    <th scope="col">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {balanceRows.map((balance) => {
                    const storeName =
                      storesQuery.data?.find((store) => store.id === balance.store_id)?.name ??
                      balance.store_code
                    return (
                      <tr key={`${balance.store_id}-${balance.bin_location_id ?? 'no-bin'}`}>
                        <td>{storeName}</td>
                        <td>{balance.bin_location_code ?? 'No bin assigned'}</td>
                        <td>{Number(balance.quantity_on_hand).toLocaleString()} {item.unit}</td>
                        <td>{balance.stock_status.replaceAll('_', ' ')}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <PageState
              kind="empty"
              title="No stock location balances"
              description="This item has not yet been received into a store."
            />
          )
        ) : (
          <p className="inventory-field__help">
            Store and bin balances are visible to users with inventory read permission.
          </p>
        )}
      </section>

      <section className="inventory-history panel">
        <div className="inventory-section-heading">
          <div>
            <h2>Stock movement history</h2>
            <p>Permanent ledger transactions recorded for this item.</p>
          </div>
        </div>
        {canReadBalances ? (
          <>
            <div className="inventory-history__tabs" role="tablist" aria-label="Movement type">
              {movementTabs.map((tab) => (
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
                  <span>{movements.filter((entry) => movementMatchesTab(entry, tab.key)).length}</span>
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
                columns={historyColumns}
                rows={historyRows}
                rowKey={(row) => row.id}
                caption={`Stock ${movementTypeLabel(activeTab)} for ${item.partNumber}`}
                emptyMessage={`No ${movementTypeLabel(activeTab)} have been recorded for this item.`}
              />
            </div>
            {movementQuery.hasNextPage && (
              <button
                className="inventory-button inventory-button--secondary"
                type="button"
                disabled={movementQuery.isFetchingNextPage}
                onClick={() => void movementQuery.fetchNextPage()}
              >
                {movementQuery.isFetchingNextPage ? 'Loading…' : 'Load more movements'}
              </button>
            )}
          </>
        ) : (
          <PageState
            kind="empty"
            title="Movement history restricted"
            description="Your account can search inventory but cannot read stock ledger balances."
          />
        )}
      </section>

      {confirmDeactivate && (
        <ConfirmationDialog
          title="Deactivate this item?"
          description="The item will be retained in the database and ledger history, but removed from active inventory lists."
          confirmLabel="Deactivate item"
          onConfirm={() => void changeActivation(false)}
          onCancel={() => setConfirmDeactivate(false)}
        />
      )}
    </div>
  )
}
