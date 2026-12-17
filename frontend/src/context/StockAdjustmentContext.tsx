import { useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  approveStockAdjustment,
  createStockAdjustment,
  getAllStockAdjustments,
  postStockAdjustment,
} from '../services/api/stockControl'
import { usePermissions } from './usePermissions'
import { StockAdjustmentContext } from './StockAdjustmentContextValue'

export function StockAdjustmentProvider({
  children,
}: {
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const { hasPermission } = usePermissions()
  const canReadAdjustments =
    hasPermission('stock_adjustments:manage') ||
    hasPermission('stock_adjustments:approve')
  const adjustmentsQuery = useQuery({
    queryKey: ['stock-adjustments'],
    queryFn: ({ signal }) => getAllStockAdjustments(signal),
    enabled: canReadAdjustments,
  })

  const refreshAdjustments = useCallback(
    async (refreshInventory = false) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['stock-adjustments'] }),
        queryClient.invalidateQueries({
          queryKey: ['stock-adjustments', 'pending-approval'],
        }),
      ])
      if (refreshInventory) {
        await queryClient.invalidateQueries({ queryKey: ['inventory'] })
      }
    },
    [queryClient],
  )

  const createRequest = useCallback(
    async (payload: Parameters<typeof createStockAdjustment>[0]) => {
      const adjustment = await createStockAdjustment(payload)
      await refreshAdjustments()
      return adjustment
    },
    [refreshAdjustments],
  )

  const approveRequest = useCallback(
    async (id: string, comments: string) => {
      const adjustment = await approveStockAdjustment(id, comments.trim() || null)
      await refreshAdjustments()
      return adjustment
    },
    [refreshAdjustments],
  )

  const postRequest = useCallback(
    async (id: string) => {
      const adjustment = await postStockAdjustment(id)
      await refreshAdjustments(true)
      return adjustment
    },
    [refreshAdjustments],
  )

  const value = useMemo(
    () => ({
      adjustments: adjustmentsQuery.data ?? [],
      isLoading: canReadAdjustments && adjustmentsQuery.isPending,
      error: adjustmentsQuery.error,
      createAdjustment: createRequest,
      approveAdjustment: approveRequest,
      postAdjustment: postRequest,
    }),
    [
      adjustmentsQuery.data,
      adjustmentsQuery.isPending,
      adjustmentsQuery.error,
      canReadAdjustments,
      createRequest,
      approveRequest,
      postRequest,
    ],
  )

  return (
    <StockAdjustmentContext.Provider value={value}>
      {children}
    </StockAdjustmentContext.Provider>
  )
}
