import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { z } from 'zod'
import { ApiError } from '../services/api/client'
import { useAuth } from '../context/useAuth'
import type { Location as RouterLocation } from 'react-router-dom'

const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Enter your username or email address.')
    .max(320, 'Username or email address is too long.')
    .refine(
      (identifier) =>
        identifier.includes('@')
          ? z.email().safeParse(identifier).success
          : identifier.length <= 100,
      'Enter a valid email address or a username of up to 100 characters.',
    ),
  password: z
    .string()
    .min(1, 'Enter your password.')
    .max(256, 'Password must be 256 characters or fewer.'),
})

type LoginField = 'identifier' | 'password'
type LoginErrors = Partial<Record<LoginField, string>>

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_CREDENTIALS') {
      return 'The username/email or password is incorrect.'
    }
    if (error.kind === 'network') {
      return 'Unable to reach the server. Check your connection and try again.'
    }
    if (error.kind === 'timeout') {
      return 'The sign-in request timed out. Please try again.'
    }
    return error.message
  }
  return 'Sign-in failed unexpectedly. Please try again.'
}

export function LoginPage() {
  const { login, status, sessionNotice, clearSessionNotice } = useAuth()
  const location = useLocation()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<LoginErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const isSubmitting = status === 'authenticating'
  const from = (location.state as { from?: RouterLocation } | null)?.from

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setServerError(null)
    clearSessionNotice()
    const result = loginSchema.safeParse({ identifier, password })
    if (!result.success) {
      const fieldErrors = result.error.flatten().fieldErrors
      setErrors({
        identifier: fieldErrors.identifier?.[0],
        password: fieldErrors.password?.[0],
      })
      return
    }

    setErrors({})
    try {
      await login(result.data.identifier, result.data.password)
      setPassword('')
    } catch (error) {
      setServerError(getErrorMessage(error))
    }
  }

  if (status === 'authenticated') {
    return (
      <Navigate
        to={
          from
            ? { pathname: from.pathname, search: from.search, hash: from.hash }
            : '/'
        }
        replace
      />
    )
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="login-title">
        <div className="auth-card__brand" aria-hidden="true">CLZ</div>
        <p className="auth-card__eyebrow">Integrated Stores Management</p>
        <h1 id="login-title">Sign in</h1>
        <p className="auth-card__description">
          Use your CLZ account to access the stores workspace.
        </p>

        <form className="auth-form" onSubmit={submit} noValidate>
          <label htmlFor="login-identifier">Username or email</label>
          <input
            id="login-identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            maxLength={320}
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value)
              setErrors((current) => ({ ...current, identifier: undefined }))
              setServerError(null)
              clearSessionNotice()
            }}
            aria-invalid={Boolean(errors.identifier)}
            aria-describedby={errors.identifier ? 'login-identifier-error' : undefined}
            disabled={isSubmitting}
          />
          {errors.identifier && (
            <p className="auth-form__field-error" id="login-identifier-error">
              {errors.identifier}
            </p>
          )}

          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            maxLength={256}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              setErrors((current) => ({ ...current, password: undefined }))
              setServerError(null)
              clearSessionNotice()
            }}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'login-password-error' : undefined}
            disabled={isSubmitting}
          />
          {errors.password && (
            <p className="auth-form__field-error" id="login-password-error">
              {errors.password}
            </p>
          )}

          {serverError && (
            <p className="auth-form__error" role="alert">
              {serverError}
            </p>
          )}
          {sessionNotice && (
            <p className="auth-form__notice" role="status">
              {sessionNotice}
            </p>
          )}

          <button className="auth-form__submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="auth-card__security-note">
          Your session ends when it expires or you sign out.
        </p>
      </section>
    </main>
  )
}
