import { createContext } from 'react'
import type { CurrentUser } from '../services/api/currentUser'

export type AuthStatus = 'unauthenticated' | 'authenticating' | 'authenticated'

export interface AuthContextValue {
  user: CurrentUser | null
  status: AuthStatus
  sessionNotice: string | null
  login: (username: string, password: string) => Promise<void>
  refreshUser: () => Promise<void>
  logout: () => void
  clearSessionNotice: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
