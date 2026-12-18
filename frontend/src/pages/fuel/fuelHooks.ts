import { useQuery } from '@tanstack/react-query'
import { fuelApi, type FuelFilters } from '../../services/api/fuel'

export async function allPages<T>(
  fetchPage: (params: FuelFilters, signal?: AbortSignal) => Promise<T[]>,
  signal?: AbortSignal,
): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const page = await fetchPage({ offset: rows.length, limit: 200 }, signal)
    rows.push(...page)
    if (page.length < 200) return rows
  }
}

export function useFuelCatalog(permissions: {
  types?: boolean
  drums?: boolean
  pumps?: boolean
  assets?: boolean
  requests?: boolean
}) {
  const types = useQuery({ queryKey: ['fuel', 'catalog', 'types'], queryFn: ({ signal }) => fuelApi.types(signal), enabled: !!permissions.types })
  const drums = useQuery({ queryKey: ['fuel', 'catalog', 'drums'], queryFn: ({ signal }) => allPages(fuelApi.drums, signal), enabled: !!permissions.drums })
  const pumps = useQuery({ queryKey: ['fuel', 'catalog', 'pumps'], queryFn: ({ signal }) => allPages(fuelApi.pumps, signal), enabled: !!permissions.pumps })
  const assets = useQuery({ queryKey: ['fuel', 'catalog', 'assets'], queryFn: ({ signal }) => allPages(fuelApi.assets, signal), enabled: !!permissions.assets })
  const requests = useQuery({ queryKey: ['fuel', 'catalog', 'requests'], queryFn: ({ signal }) => allPages(fuelApi.requests, signal), enabled: !!permissions.requests })
  const enabled = [
    permissions.types && types, permissions.drums && drums, permissions.pumps && pumps,
    permissions.assets && assets, permissions.requests && requests,
  ].filter((item) => item !== undefined && item !== false)
  return {
    types, drums, pumps, assets, requests,
    loading: enabled.some((query) => query.isPending),
    error: enabled.find((query) => query.error)?.error,
  }
}
