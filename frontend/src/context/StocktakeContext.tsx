import { useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  assignStocktakeCounters,
  closeStocktake as closeStocktakeRequest,
  createStocktake as createStocktakeRequest,
  getAllStocktakeBlindCounts,
  getAllStocktakeVerificationCounts,
  getAllStocktakes,
  recordPhysicalCount as recordPhysicalCountRequest,
  recordVerificationCount as recordVerificationCountRequest,
  startStocktake as startStocktakeRequest,
} from '../services/api/stockControl'
import { usePermissions } from './usePermissions'
import { StocktakeContext } from './StocktakeContextValue'

const assignmentBatchSize = 200

export function StocktakeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const { hasPermission } = usePermissions()
  const canReadStocktakes =
    hasPermission('stocktakes:manage') || hasPermission('stocktakes:verify')
  const stocktakesQuery = useQuery({
    queryKey: ['stocktakes'],
    queryFn: ({ signal }) => getAllStocktakes(signal),
    enabled: canReadStocktakes,
  })

  const refreshStocktakes = useCallback(
    async (stocktakeId?: string) => {
      await queryClient.invalidateQueries({ queryKey: ['stocktakes'] })
      if (stocktakeId) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ['stocktakes', stocktakeId, 'blind-counts'],
          }),
          queryClient.invalidateQueries({
            queryKey: ['stocktakes', stocktakeId, 'verification-counts'],
          }),
          queryClient.invalidateQueries({
            queryKey: ['stocktakes', stocktakeId, 'history'],
          }),
        ])
      }
    },
    [queryClient],
  )

  const createStocktake = useCallback(
    async (input: Parameters<typeof createStocktakeRequest>[0]) => {
      const stocktake = await createStocktakeRequest(input)
      await refreshStocktakes()
      return stocktake
    },
    [refreshStocktakes],
  )

  const startStocktake = useCallback(
    async (stocktakeId: string) => {
      const session = stocktakesQuery.data?.find(
        (record) => record.id === stocktakeId,
      )
      if (!session) throw new Error('Stocktake session was not found.')
      if (session.status === 'Draft') {
        await startStocktakeRequest(stocktakeId)
      } else if (session.status !== 'In Progress') {
        throw new Error('Only a draft stocktake can be started.')
      }
      const counts = await getAllStocktakeBlindCounts(stocktakeId)
      const unassignedCounts = counts.filter(
        (count) =>
          count.physical_quantity === null && count.counter_id === null,
      )
      if (unassignedCounts.length && !session.counter_ids.length) {
        throw new Error('Assign at least one counter before starting this stocktake.')
      }
      for (let offset = 0; offset < unassignedCounts.length; offset += assignmentBatchSize) {
        const batch = unassignedCounts.slice(offset, offset + assignmentBatchSize)
        await assignStocktakeCounters(
          stocktakeId,
          batch.map((count, index) => ({
            count_id: count.count_id,
            counter_id:
              session.counter_ids[(offset + index) % session.counter_ids.length],
          })),
        )
      }
      await refreshStocktakes(stocktakeId)
    },
    [refreshStocktakes, stocktakesQuery.data],
  )

  const recordPhysicalCount = useCallback(
    async (
      stocktakeId: string,
      countId: string,
      physicalQuantity: number,
      remarks: string,
    ) => {
      await recordPhysicalCountRequest(stocktakeId, countId, {
        physical_quantity: physicalQuantity,
        remarks: remarks.trim() || null,
      })
      await refreshStocktakes(stocktakeId)
    },
    [refreshStocktakes],
  )

  const submitBlindCount = useCallback(
    async (stocktakeId: string) => {
      const [counts, stocktakes] = await Promise.all([
        getAllStocktakeBlindCounts(stocktakeId),
        getAllStocktakes(),
      ])
      const session = stocktakes.find((record) => record.id === stocktakeId)
      if (!session) throw new Error('Stocktake session was not found.')
      if (
        counts.length !== session.count_total ||
        counts.some((count) => count.physical_quantity === null)
      ) {
        throw new Error('Record every physical count before opening verification.')
      }
      await refreshStocktakes(stocktakeId)
    },
    [refreshStocktakes],
  )

  const recordVerificationCount = useCallback(
    async (
      stocktakeId: string,
      countId: string,
      physicalQuantity: number,
      remarks: string,
    ) => {
      await recordVerificationCountRequest(stocktakeId, countId, {
        physical_quantity: physicalQuantity,
        remarks: remarks.trim() || null,
      })
      await refreshStocktakes(stocktakeId)
    },
    [refreshStocktakes],
  )

  const completeStocktake = useCallback(
    async (stocktakeId: string) => {
      const [counts, stocktakes] = await Promise.all([
        getAllStocktakeVerificationCounts(stocktakeId),
        getAllStocktakes(),
      ])
      const session = stocktakes.find((record) => record.id === stocktakeId)
      if (!session) throw new Error('Stocktake session was not found.')
      if (
        counts.length !== session.count_total ||
        counts.some((count) => count.physical_quantity === null)
      ) {
        throw new Error('Record every verification count before completing the stocktake.')
      }
      await closeStocktakeRequest(stocktakeId)
      await refreshStocktakes(stocktakeId)
    },
    [refreshStocktakes],
  )

  const value = useMemo(
    () => ({
      stocktakes: stocktakesQuery.data ?? [],
      isLoading: canReadStocktakes && stocktakesQuery.isPending,
      error: stocktakesQuery.error,
      createStocktake,
      startStocktake,
      recordPhysicalCount,
      submitBlindCount,
      recordVerificationCount,
      completeStocktake,
    }),
    [
      stocktakesQuery.data,
      stocktakesQuery.isPending,
      stocktakesQuery.error,
      canReadStocktakes,
      createStocktake,
      startStocktake,
      recordPhysicalCount,
      submitBlindCount,
      recordVerificationCount,
      completeStocktake,
    ],
  )

  return (
    <StocktakeContext.Provider value={value}>
      {children}
    </StocktakeContext.Provider>
  )
}
