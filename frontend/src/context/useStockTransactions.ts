import { useContext } from 'react'
import { StockTransactionsContext } from './StockTransactionsContextValue'

export function useStockTransactions() {
  const context = useContext(StockTransactionsContext)
  if (!context) {
    throw new Error(
      'useStockTransactions must be used within StockTransactionsProvider',
    )
  }
  return context
}
