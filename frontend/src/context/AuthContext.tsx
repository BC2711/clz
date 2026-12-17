import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthContext, type AuthStatus } from './AuthContextValue'
import { ApiError, registerUnauthorizedHandler, setAccessToken } from '../services/api/client'
import { getCurrentUser, type CurrentUser } from '../services/api/currentUser'
import { login } from '../services/api/login'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [status, setStatus] = useState<AuthStatus>('unauthenticated')
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)

  const endSession = useCallback(
    (notice: string | null) => {
      setAccessToken(null)
      setUser(null)
      setExpiresAt(null)
      setStatus('unauthenticated')
      setSessionNotice(notice)
      queryClient.clear()
    },
    [queryClient],
  )

  const logout = useCallback(() => {
    endSession(null)
  }, [endSession])

  const invalidateSession = useCallback(() => {
    endSession('Your session has expired or is no longer valid. Please sign in again.')
  }, [endSession])

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null)
  }, [])

  const refreshUser = useCallback(async () => {
    if (!user) {
      return
    }
    setUser(await getCurrentUser())
  }, [user])

  useEffect(() => registerUnauthorizedHandler(invalidateSession), [invalidateSession])

  useEffect(() => {
    if (expiresAt === null) {
      return
    }
    const timeout = window.setTimeout(
      invalidateSession,
      Math.max(0, expiresAt - Date.now()),
    )
    return () => window.clearTimeout(timeout)
  }, [expiresAt, invalidateSession])

  const authenticate = useCallback(
    async (username: string, password: string) => {
      setStatus('authenticating')
      setSessionNotice(null)
      try {
        const tokenResponse = await login(username, password)
        const tokenExpiry = Date.parse(tokenResponse.expires_at)
        if (
          tokenResponse.token_type.toLowerCase() !== 'bearer' ||
          !Number.isFinite(tokenExpiry) ||
          tokenExpiry <= Date.now()
        ) {
          throw new ApiError(
            'The server returned an invalid or expired login session.',
            'INVALID_SESSION_RESPONSE',
            undefined,
            'unknown',
          )
        }

        setAccessToken(tokenResponse.access_token)
        const authenticatedUser = await getCurrentUser()
        setUser(authenticatedUser)
        setExpiresAt(tokenExpiry)
        setStatus('authenticated')
      } catch (error) {
        setAccessToken(null)
        setUser(null)
        setExpiresAt(null)
        setStatus('unauthenticated')
        throw error
      }
    },
    [],
  )

  const value = useMemo(
    () => ({
      user,
      status,
      sessionNotice,
      login: authenticate,
      refreshUser,
      logout,
      clearSessionNotice,
    }),
    [user, status, sessionNotice, authenticate, refreshUser, logout, clearSessionNotice],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
