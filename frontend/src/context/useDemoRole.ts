import { useContext } from 'react'
import { DemoRoleContext } from './DemoRoleContextValue'

export function useDemoRole() {
  const context = useContext(DemoRoleContext)
  if (!context) {
    throw new Error('useDemoRole must be used within DemoRoleProvider')
  }
  return context
}
