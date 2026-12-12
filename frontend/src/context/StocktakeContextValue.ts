import { createContext } from 'react'
import type {
  StocktakeLine,
  StocktakeSession,
} from '../data/mockStockControls'

export interface NewStocktake {
  store: string
  categories: string[]
  counters: string[]
  createdBy: string
  itemIds: string[]
}

export type StocktakeLineUpdate = Partial<
  Pick<
    StocktakeLine,
    | 'physicalCount'
    | 'counterName'
    | 'countedAt'
    | 'remarks'
    | 'systemQuantityAtVerification'
    | 'verificationCount'
    | 'verificationCounterName'
    | 'verifiedAt'
    | 'verificationRemarks'
  >
>

export type StocktakeResult =
  | { ok: true }
  | { ok: false; error: string }

export interface StocktakeContextValue {
  stocktakes: StocktakeSession[]
  createStocktake: (input: NewStocktake) => StocktakeSession
  updateBlindCount: (
    stocktakeId: string,
    lineId: string,
    update: StocktakeLineUpdate,
  ) => StocktakeResult
  submitBlindCount: (stocktakeId: string) => StocktakeResult
  updateVerificationCount: (
    stocktakeId: string,
    lineId: string,
    update: StocktakeLineUpdate,
  ) => StocktakeResult
  completeStocktake: (stocktakeId: string) => StocktakeResult
}

export const StocktakeContext =
  createContext<StocktakeContextValue | null>(null)
