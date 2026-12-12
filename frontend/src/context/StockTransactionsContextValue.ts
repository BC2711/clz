import { createContext } from 'react'
import type {
  GoodsReceipt,
  StockReturn,
  StockTransfer,
} from '../data/mockStockTransactions'

export type NewGoodsReceipt = Omit<
  GoodsReceipt,
  'id' | 'reference' | 'status' | 'source'
>
export type NewStockReturn = Omit<
  StockReturn,
  'id' | 'reference' | 'status' | 'source'
>
export type NewStockTransfer = Omit<
  StockTransfer,
  'id' | 'reference' | 'status' | 'source'
>

export type TransactionResult =
  | { ok: true }
  | { ok: false; error: string }

export interface StockTransactionsContextValue {
  goodsReceipts: GoodsReceipt[]
  stockReturns: StockReturn[]
  stockTransfers: StockTransfer[]
  createGoodsReceipt: (receipt: NewGoodsReceipt) => GoodsReceipt
  createStockReturn: (stockReturn: NewStockReturn) => StockReturn
  createStockTransfer: (transfer: NewStockTransfer) => StockTransfer
  confirmStockReturn: (id: string) => TransactionResult
  confirmStockTransfer: (id: string) => TransactionResult
}

export const StockTransactionsContext =
  createContext<StockTransactionsContextValue | null>(null)
