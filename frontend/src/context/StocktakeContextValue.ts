import { createContext } from 'react'
import type {
  StocktakeCreatePayload,
  StocktakeRecord,
} from '../services/api/stockControl'

export interface StocktakeContextValue {
  stocktakes: StocktakeRecord[]
  isLoading: boolean
  error: Error | null
  createStocktake: (input: StocktakeCreatePayload) => Promise<StocktakeRecord>
  startStocktake: (stocktakeId: string) => Promise<void>
  recordPhysicalCount: (
    stocktakeId: string,
    countId: string,
    physicalQuantity: number,
    remarks: string,
  ) => Promise<void>
  submitBlindCount: (stocktakeId: string) => Promise<void>
  recordVerificationCount: (
    stocktakeId: string,
    countId: string,
    physicalQuantity: number,
    remarks: string,
  ) => Promise<void>
  completeStocktake: (stocktakeId: string) => Promise<void>
}

export const StocktakeContext =
  createContext<StocktakeContextValue | null>(null)
