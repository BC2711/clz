import { useQuery } from '@tanstack/react-query'
import { ApiError } from '../../services/api/client'
import { getApiHealth } from '../../services/api/health'

export function ApiConnectionStatus() {
  const query = useQuery({
    queryKey: ['api', 'health'],
    queryFn: ({ signal }) => getApiHealth(signal),
    refetchInterval: 30_000,
    retry: 1,
  })

  const status = query.isPending ? 'checking' : query.isError ? 'offline' : 'online'
  const label =
    status === 'checking'
      ? 'Checking API'
      : status === 'offline'
        ? 'API unavailable'
        : 'API connected'
  const errorMessage =
    query.error instanceof ApiError ? query.error.message : 'Unable to check the API connection.'

  return (
    <div
      className={`api-connection api-connection--${status}`}
      role="status"
      aria-live="polite"
      title={query.isError ? errorMessage : undefined}
    >
      <span className="api-connection__dot" aria-hidden="true" />
      <span className="api-connection__label">{label}</span>
      {query.isError && (
        <button
          className="api-connection__retry"
          type="button"
          onClick={() => void query.refetch()}
          aria-label="Retry API connection"
        >
          Retry
        </button>
      )}
    </div>
  )
}
