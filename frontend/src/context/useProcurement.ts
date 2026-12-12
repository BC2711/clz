import { useContext } from 'react'
import { ProcurementContext } from './ProcurementContextValue'

export function useProcurement() {
  const context = useContext(ProcurementContext)
  if (!context) {
    throw new Error('useProcurement must be used within ProcurementProvider')
  }
  return context
}
