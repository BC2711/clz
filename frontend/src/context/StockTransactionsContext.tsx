import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  initialGoodsReceipts,
  initialStockReturns,
  initialStockTransfers,
} from '../data/mockStockTransactions'
import {
  StockTransactionsContext,
  type NewGoodsReceipt,
  type NewStockReturn,
  type NewStockTransfer,
  type TransactionResult,
} from './StockTransactionsContextValue'

let nextTransactionNumber = 1

function nextReference(prefix: 'GRN' | 'RET' | 'TRF'): {
  id: string
  reference: string
} {
  const number = nextTransactionNumber++
  const suffix = String(number).padStart(3, '0')
  return {
    id: `demo-${prefix.toLowerCase()}-${number}`,
    reference: `${prefix}-DEMO-${suffix}`,
  }
}

export function StockTransactionsProvider({
  children,
}: {
  children: ReactNode
}) {
  const [goodsReceipts, setGoodsReceipts] = useState(initialGoodsReceipts)
  const [stockReturns, setStockReturns] = useState(initialStockReturns)
  const [stockTransfers, setStockTransfers] = useState(initialStockTransfers)

  const createGoodsReceipt = useCallback((receipt: NewGoodsReceipt) => {
    const identity = nextReference('GRN')
    const created: (typeof goodsReceipts)[number] = {
      ...receipt,
      ...identity,
      status: 'Pending confirmation',
      source: 'demo',
    }
    setGoodsReceipts((current) => [created, ...current])
    return created
  }, [])

  const createStockReturn = useCallback((stockReturn: NewStockReturn) => {
    const identity = nextReference('RET')
    const created: (typeof stockReturns)[number] = {
      ...stockReturn,
      ...identity,
      status: 'Pending confirmation',
      source: 'demo',
    }
    setStockReturns((current) => [created, ...current])
    return created
  }, [])

  const createStockTransfer = useCallback((transfer: NewStockTransfer) => {
    const identity = nextReference('TRF')
    const created: (typeof stockTransfers)[number] = {
      ...transfer,
      ...identity,
      status: 'Pending confirmation',
      source: 'demo',
    }
    setStockTransfers((current) => [created, ...current])
    return created
  }, [])

  const confirmStockReturn = useCallback(
    (id: string): TransactionResult => {
      const current = stockReturns.find((record) => record.id === id)
      if (!current) return { ok: false, error: 'Return record not found.' }
      if (current.status !== 'Pending confirmation') {
        return {
          ok: false,
          error: 'Only pending return records can be confirmed.',
        }
      }

      setStockReturns((records) =>
        records.map((record) =>
          record.id === id ? { ...record, status: 'Confirmed' } : record,
        ),
      )
      return { ok: true }
    },
    [stockReturns],
  )

  const confirmStockTransfer = useCallback(
    (id: string): TransactionResult => {
      const current = stockTransfers.find((record) => record.id === id)
      if (!current) return { ok: false, error: 'Transfer record not found.' }
      if (current.status !== 'Pending confirmation') {
        return {
          ok: false,
          error: 'Only pending transfer records can be confirmed.',
        }
      }

      setStockTransfers((records) =>
        records.map((record) =>
          record.id === id ? { ...record, status: 'Confirmed' } : record,
        ),
      )
      return { ok: true }
    },
    [stockTransfers],
  )

  const value = useMemo(
    () => ({
      goodsReceipts,
      stockReturns,
      stockTransfers,
      createGoodsReceipt,
      createStockReturn,
      createStockTransfer,
      confirmStockReturn,
      confirmStockTransfer,
    }),
    [
      goodsReceipts,
      stockReturns,
      stockTransfers,
      createGoodsReceipt,
      createStockReturn,
      createStockTransfer,
      confirmStockReturn,
      confirmStockTransfer,
    ],
  )

  return (
    <StockTransactionsContext.Provider value={value}>
      {children}
    </StockTransactionsContext.Provider>
  )
}
