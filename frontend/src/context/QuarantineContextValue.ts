import { createContext } from 'react'
import type {
  QuarantineCondition,
  QuarantineRecord,
} from '../data/mockQuarantine'

export interface NewQuarantineRecord {
  itemId: string
  quantity: number
  condition: QuarantineCondition
  reason: string
  identifiedBy: string
  quarantineLocation: string
}

export type QuarantineResult =
  | { ok: true }
  | { ok: false; error: string }

export type CreateQuarantineResult =
  | { ok: true; id: string }
  | { ok: false; error: string }

export interface QuarantineContextValue {
  records: QuarantineRecord[]
  createRecord: (input: NewQuarantineRecord) => CreateQuarantineResult
  transferToQuarantine: (id: string) => QuarantineResult
  recordInspection: (
    id: string,
    findings: string,
    recommendation: string,
    inspector: string,
  ) => QuarantineResult
  submitForDisposalApproval: (id: string) => QuarantineResult
  approveDisposal: (id: string, approver: string) => QuarantineResult
  finalizeDisposal: (
    id: string,
    disposalDate: string,
    responsibleOfficer: string,
  ) => QuarantineResult
}

export const QuarantineContext =
  createContext<QuarantineContextValue | null>(null)
