import { useContext } from 'react'
import { StockAdjustmentContext } from './StockAdjustmentContextValue'

export function useStockAdjustments() {
  const context = useContext(StockAdjustmentContext)
  if (!context) {
    throw new Error(
      'useStockAdjustments must be used within StockAdjustmentProvider',
    )
  }
  return context
}
