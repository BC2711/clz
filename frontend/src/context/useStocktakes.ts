import { useContext } from 'react'
import { StocktakeContext } from './StocktakeContextValue'

export function useStocktakes() {
  const context = useContext(StocktakeContext)
  if (!context) {
    throw new Error('useStocktakes must be used within StocktakeProvider')
  }
  return context
}
