import { useContext } from 'react'
import { RequisitionContext } from './RequisitionContextValue'

export function useRequisitions() {
  const context = useContext(RequisitionContext)
  if (!context) {
    throw new Error('useRequisitions must be used within RequisitionProvider')
  }
  return context
}
