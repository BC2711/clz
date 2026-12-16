import { useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addPurchaseOrderItems as addPurchaseOrderItemsRequest,
  createPurchaseOrder as createPurchaseOrderRequest,
  createPurchaseRequest as createPurchaseRequestRequest,
  createSupplier as createSupplierRequest,
  createSupplierQuotation,
  decideExpenditureRequest,
  deactivateSupplier as deactivateSupplierRequest,
  getAllPurchaseOrders,
  getAllPurchaseRequests,
  getAllSuppliers,
  getAllOutstandingPurchaseOrders,
  placePurchaseOrder as placePurchaseOrderRequest,
  submitPurchaseRequest as submitPurchaseRequestRequest,
  updateSupplier as updateSupplierRequest,
} from '../services/api/procurement'
import { usePermissions } from './usePermissions'
import { ProcurementContext } from './ProcurementContextValue'

export function ProcurementProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const { hasAnyPermission } = usePermissions()
  const canReadSuppliers = hasAnyPermission(['suppliers:read', 'suppliers:manage'])
  const canReadRequests = hasAnyPermission([
    'purchase_requests:manage',
    'expenditure_requests:read',
    'expenditure_requests:review',
  ])
  const canReadAllOrders = hasAnyPermission([
    'purchase_orders:read',
    'purchase_orders:manage',
  ])
  const canReadOutstandingOrders =
    canReadAllOrders || hasAnyPermission(['purchase_orders:read_outstanding'])
  const suppliersQuery = useQuery({
    queryKey: ['procurement', 'suppliers'],
    queryFn: ({ signal }) => getAllSuppliers(signal),
    enabled: canReadSuppliers,
  })
  const requestsQuery = useQuery({
    queryKey: ['procurement', 'purchase-requests'],
    queryFn: ({ signal }) => getAllPurchaseRequests(signal),
    enabled: canReadRequests,
  })
  const ordersQuery = useQuery({
    queryKey: [
      'procurement',
      'purchase-orders',
      canReadAllOrders ? 'all' : 'outstanding',
    ],
    queryFn: ({ signal }) =>
      canReadAllOrders
        ? getAllPurchaseOrders(signal)
        : getAllOutstandingPurchaseOrders(signal),
    enabled: canReadOutstandingOrders,
  })

  const refreshProcurement = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['procurement'] }),
      queryClient.invalidateQueries({ queryKey: ['inventory', 'low-stock'] }),
    ])
  }, [queryClient])

  const createSupplier = useCallback(
    async (payload: Parameters<typeof createSupplierRequest>[0]) => {
      const record = await createSupplierRequest(payload)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )
  const updateSupplier = useCallback(
    async (id: string, payload: Parameters<typeof updateSupplierRequest>[1]) => {
      const record = await updateSupplierRequest(id, payload)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )
  const deactivateSupplier = useCallback(
    async (id: string) => {
      const record = await deactivateSupplierRequest(id)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )
  const createPurchaseRequest = useCallback(
    async (payload: Parameters<typeof createPurchaseRequestRequest>[0]) => {
      const record = await createPurchaseRequestRequest(payload)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )
  const submitPurchaseRequest = useCallback(
    async (id: string) => {
      const record = await submitPurchaseRequestRequest(id)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )
  const decideExpenditure = useCallback(
    async (
      id: string,
      decision: 'Approved' | 'Rejected',
      comments: string | null,
    ) => {
      const record = await decideExpenditureRequest(id, decision, comments)
      await refreshProcurement()
      await queryClient.invalidateQueries({
        queryKey: ['procurement', 'purchase-requests', id],
      })
      return record
    },
    [queryClient, refreshProcurement],
  )
  const createQuotation = useCallback(
    async (
      requestId: string,
      payload: Parameters<typeof createSupplierQuotation>[1],
    ) => {
      await createSupplierQuotation(requestId, payload)
      await refreshProcurement()
      await queryClient.invalidateQueries({
        queryKey: ['procurement', 'purchase-requests', requestId, 'quotations'],
      })
    },
    [queryClient, refreshProcurement],
  )
  const createPurchaseOrder = useCallback(
    async (payload: Parameters<typeof createPurchaseOrderRequest>[0]) => {
      const record = await createPurchaseOrderRequest(payload)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )
  const addPurchaseOrderItems = useCallback(
    async (
      id: string,
      items: Parameters<typeof addPurchaseOrderItemsRequest>[1],
    ) => {
      const record = await addPurchaseOrderItemsRequest(id, items)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )
  const placePurchaseOrder = useCallback(
    async (id: string) => {
      const record = await placePurchaseOrderRequest(id)
      await refreshProcurement()
      return record
    },
    [refreshProcurement],
  )

  const value = useMemo(
    () => ({
      suppliers: suppliersQuery.data ?? [],
      purchaseRequests: requestsQuery.data ?? [],
      purchaseOrders: ordersQuery.data ?? [],
      suppliersLoading: canReadSuppliers && suppliersQuery.isPending,
      suppliersError: suppliersQuery.error ?? null,
      requestsLoading: canReadRequests && requestsQuery.isPending,
      requestsError: requestsQuery.error ?? null,
      purchaseOrdersLoading: canReadOutstandingOrders && ordersQuery.isPending,
      purchaseOrdersError: ordersQuery.error ?? null,
      createSupplier,
      updateSupplier,
      deactivateSupplier,
      createPurchaseRequest,
      submitPurchaseRequest,
      decideExpenditure,
      createQuotation,
      createPurchaseOrder,
      addPurchaseOrderItems,
      placePurchaseOrder,
      refreshProcurement,
    }),
    [
      suppliersQuery.data,
      requestsQuery.data,
      ordersQuery.data,
      canReadSuppliers,
      canReadRequests,
      canReadOutstandingOrders,
      suppliersQuery.isPending,
      requestsQuery.isPending,
      ordersQuery.isPending,
      suppliersQuery.error,
      requestsQuery.error,
      ordersQuery.error,
      createSupplier,
      updateSupplier,
      deactivateSupplier,
      createPurchaseRequest,
      submitPurchaseRequest,
      decideExpenditure,
      createQuotation,
      createPurchaseOrder,
      addPurchaseOrderItems,
      placePurchaseOrder,
      refreshProcurement,
    ],
  )

  return (
    <ProcurementContext.Provider value={value}>
      {children}
    </ProcurementContext.Provider>
  )
}
