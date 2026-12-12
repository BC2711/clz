import { useContext } from 'react'
import { QuarantineContext } from './QuarantineContextValue'

export function useQuarantine() {
  const context = useContext(QuarantineContext)
  if (!context) {
    throw new Error('useQuarantine must be used within QuarantineProvider')
  }
  return context
}
