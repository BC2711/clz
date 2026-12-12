import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  initialStocktakes,
  type StocktakeLine,
  type StocktakeSession,
} from '../data/mockStockControls'
import { useInventory } from './useInventory'
import {
  StocktakeContext,
  type NewStocktake,
  type StocktakeLineUpdate,
  type StocktakeResult,
} from './StocktakeContextValue'

let nextStocktakeNumber = 15

function today(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function StocktakeProvider({ children }: { children: ReactNode }) {
  const [stocktakes, setStocktakes] =
    useState<StocktakeSession[]>(initialStocktakes)
  const { items } = useInventory()

  const createStocktake = useCallback((input: NewStocktake) => {
    const number = nextStocktakeNumber++
    const now = new Date()
    const date = today()
    const session: StocktakeSession = {
      id: `stocktake-demo-${number}`,
      reference: `STK-${now.getFullYear()}-${String(number).padStart(3, '0')}`,
      store: input.store,
      categories: input.categories,
      counters: input.counters,
      createdBy: input.createdBy,
      createdAt: now.toISOString(),
      status: 'Counting',
      lines: input.itemIds.map((itemId, index) => ({
        id: `stocktake-demo-${number}-line-${index + 1}`,
        itemId,
        physicalCount: null,
        counterName: input.counters[index % input.counters.length],
        countedAt: date,
        remarks: '',
        systemQuantityAtVerification: null,
        verificationCount: null,
        verificationCounterName: input.counters[index % input.counters.length],
        verifiedAt: date,
        verificationRemarks: '',
      })),
    }
    setStocktakes((current) => [session, ...current])
    return session
  }, [])

  const updateLine = useCallback(
    (
      stocktakeId: string,
      lineId: string,
      update: StocktakeLineUpdate,
      expectedStatus: StocktakeSession['status'],
    ): StocktakeResult => {
      const session = stocktakes.find((record) => record.id === stocktakeId)
      if (!session) return { ok: false, error: 'Stocktake session not found.' }
      if (session.status !== expectedStatus) {
        return {
          ok: false,
          error: `This session is not open for ${expectedStatus.toLocaleLowerCase()}.`,
        }
      }
      if (!session.lines.some((line) => line.id === lineId)) {
        return { ok: false, error: 'Stocktake line not found.' }
      }

      setStocktakes((current) =>
        current.map((record) =>
          record.id === stocktakeId
            ? {
                ...record,
                lines: record.lines.map((line) =>
                  line.id === lineId ? { ...line, ...update } : line,
                ),
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [stocktakes],
  )

  const updateBlindCount = useCallback(
    (stocktakeId: string, lineId: string, update: StocktakeLineUpdate) =>
      updateLine(stocktakeId, lineId, update, 'Counting'),
    [updateLine],
  )

  const submitBlindCount = useCallback(
    (stocktakeId: string): StocktakeResult => {
      const session = stocktakes.find((record) => record.id === stocktakeId)
      if (!session) return { ok: false, error: 'Stocktake session not found.' }
      if (session.status !== 'Counting') {
        return { ok: false, error: 'Only open blind counts can be submitted.' }
      }
      const incomplete = session.lines.find(
        (line) =>
          !Number.isSafeInteger(line.physicalCount) ||
          (line.physicalCount ?? -1) < 0 ||
          !line.counterName.trim() ||
          !line.countedAt,
      )
      if (incomplete) {
        return {
          ok: false,
          error: 'Complete every physical count, counter name, and date before submitting.',
        }
      }
      const missingItems = session.lines.filter(
        (line) => !items.some((item) => item.id === line.itemId),
      )
      if (missingItems.length > 0) {
        return {
          ok: false,
          error: 'An inventory item in this stocktake could not be found.',
        }
      }

      setStocktakes((current) =>
        current.map((record) =>
          record.id === stocktakeId
            ? {
                ...record,
                status: 'Verification',
                lines: record.lines.map((line) => ({
                  ...line,
                  systemQuantityAtVerification:
                    items.find((item) => item.id === line.itemId)?.currentQuantity ?? null,
                })),
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [items, stocktakes],
  )

  const updateVerificationCount = useCallback(
    (stocktakeId: string, lineId: string, update: StocktakeLineUpdate) =>
      updateLine(stocktakeId, lineId, update, 'Verification'),
    [updateLine],
  )

  const completeStocktake = useCallback(
    (stocktakeId: string): StocktakeResult => {
      const session = stocktakes.find((record) => record.id === stocktakeId)
      if (!session) return { ok: false, error: 'Stocktake session not found.' }
      if (session.status !== 'Verification') {
        return {
          ok: false,
          error: 'Only verified stocktakes can be completed.',
        }
      }
      const incomplete = session.lines.find(
        (line: StocktakeLine) =>
          !Number.isSafeInteger(line.verificationCount) ||
          (line.verificationCount ?? -1) < 0 ||
          !Number.isSafeInteger(line.systemQuantityAtVerification) ||
          (line.systemQuantityAtVerification ?? -1) < 0 ||
          !line.verificationCounterName.trim() ||
          !line.verifiedAt,
      )
      if (incomplete) {
        return {
          ok: false,
          error: 'Complete every system balance snapshot, second count, verifier name, and date before closing the session.',
        }
      }

      setStocktakes((current) =>
        current.map((record) =>
          record.id === stocktakeId
            ? {
                ...record,
                status: 'Completed',
                completedAt: new Date().toISOString(),
              }
            : record,
        ),
      )
      return { ok: true }
    },
    [stocktakes],
  )

  const value = useMemo(
    () => ({
      stocktakes,
      createStocktake,
      updateBlindCount,
      submitBlindCount,
      updateVerificationCount,
      completeStocktake,
    }),
    [
      stocktakes,
      createStocktake,
      updateBlindCount,
      submitBlindCount,
      updateVerificationCount,
      completeStocktake,
    ],
  )

  return (
    <StocktakeContext.Provider value={value}>
      {children}
    </StocktakeContext.Provider>
  )
}
