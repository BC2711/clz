import axios, { type AxiosRequestConfig } from 'axios'

export type ApiErrorKind = 'http' | 'network' | 'timeout' | 'cancelled' | 'unknown'

interface ApiErrorEnvelope {
  error?: {
    code?: string
    message?: string
    details?: unknown
  }
}

export class ApiError extends Error {
  readonly code: string
  readonly status: number | undefined
  readonly kind: ApiErrorKind
  readonly details?: unknown

  constructor(
    message: string,
    code: string,
    status: number | undefined,
    kind: ApiErrorKind,
    details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.kind = kind
    this.details = details
  }
}

const baseURL = (import.meta.env.VITE_API_BASE_URL?.trim() || '/api/v1').replace(/\/+$/, '')
let accessToken: string | null = null
let unauthorizedHandler: (() => void) | undefined

export const apiClient = axios.create({
  baseURL,
  timeout: 10_000,
  headers: {
    Accept: 'application/json',
  },
})

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function registerUnauthorizedHandler(handler: () => void): () => void {
  unauthorizedHandler = handler
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = undefined
    }
  }
}

function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error
  }

  if (axios.isCancel(error)) {
    return new ApiError('The API request was cancelled.', 'REQUEST_CANCELLED', undefined, 'cancelled')
  }

  if (!axios.isAxiosError<ApiErrorEnvelope>(error)) {
    return new ApiError(
      error instanceof Error ? error.message : 'An unexpected API error occurred.',
      'UNKNOWN_ERROR',
      undefined,
      'unknown',
    )
  }

  const status = error.response?.status
  if (status !== undefined) {
    const apiError = error.response?.data?.error
    return new ApiError(
      apiError?.message || `The API request failed with status ${status}.`,
      apiError?.code || 'HTTP_ERROR',
      status,
      'http',
      apiError?.details,
    )
  }

  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return new ApiError('The API request timed out.', 'REQUEST_TIMEOUT', undefined, 'timeout')
  }

  return new ApiError('Unable to reach the CLZ API.', 'NETWORK_ERROR', undefined, 'network')
}

apiClient.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`
  }
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
      const body = await error.response.data.text()
      try {
        error.response.data = JSON.parse(body)
      } catch (parseError) {
        if (!(parseError instanceof SyntaxError)) throw parseError
      }
    }
    const apiError = normalizeApiError(error)
    if (
      apiError.status === 401 &&
      axios.isAxiosError(error) &&
      !error.config?.url?.replace(/\/+$/, '').endsWith('/auth/login')
    ) {
      unauthorizedHandler?.()
    }
    return Promise.reject(apiError)
  },
)

export async function apiRequest<T>(config: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.request<T>(config)
  return response.data
}
