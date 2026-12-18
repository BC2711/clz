import { apiClient, apiRequest } from './client'

export type FuelNumber = string | number
export type FuelRow = Record<string, string | number | boolean | null>

export interface FuelType {
  id: string
  code: string
  name: string
  is_active: boolean
  low_stock_threshold_litres: FuelNumber | null
}

export interface FuelDrum {
  id: string
  code: string
  fuel_type_id: string
  location: string
  capacity_litres: FuelNumber | null
  low_stock_threshold_litres: FuelNumber | null
  effective_low_stock_threshold_litres: FuelNumber | null
  balance_litres: FuelNumber
  ledger_entries_count: number
  is_active: boolean
  is_low_stock: boolean
}

export interface FuelPump {
  id: string
  code: string
  serial_number: string | null
  meter_type: 'unknown' | 'cumulative' | 'resettable'
  meter_version: number
  is_active: boolean
}

export interface FuelAssignment {
  id: string
  pump_id: string
  storage_unit_id: string
  starts_at: string
  ends_at: string | null
}

export interface FuelAsset {
  id: string
  code: string
  name: string
  asset_type: 'vehicle' | 'boat'
  department_id: string | null
  registration_number: string | null
  boat_identifier: string | null
  engine_identifier: string | null
  is_active: boolean
}

export interface FuelRequest {
  id: string
  reference: string
  department_id: string
  asset_id: string
  fuel_type_id: string
  requested_by_id: string
  litres_requested: FuelNumber
  destination: string
  purpose: string
  required_date: string
  submitted_at: string | null
  status: string
  decided_by_id: string | null
  decision_notes: string | null
}

export interface FuelReceipt {
  id: string
  reference: string
  supplier_id: string | null
  delivery_reference: string | null
  fuel_type_id: string | null
  litres_received: FuelNumber | null
  received_at: string
  status: string
  lines: { id: string; storage_unit_id: string; litres: FuelNumber }[]
}

export interface FuelIssue {
  id: string
  reference: string
  request_id: string
  driver_or_operator: string | null
  status: string
  issued_at: string | null
  issued_by_id: string | null
}

export interface FuelIssueLine {
  id: string
  storage_unit_id: string
  pump_assignment_id: string | null
  pump_id: string | null
  line_number: number
  litres: FuelNumber
  measurement_method: 'manual' | 'meter'
  meter_type_snapshot: FuelPump['meter_type'] | null
  readings: FuelReading[]
}

export interface FuelReading {
  id: string
  reading_type: string
  reading: FuelNumber
  delta_litres: FuelNumber | null
  read_at: string
}

export interface FuelIssueDetail extends FuelIssue {
  request: FuelRequest
  lines: FuelIssueLine[]
}

export interface FuelReconciliation {
  id: string
  reference: string
  storage_unit_id: string
  book_litres: FuelNumber
  measured_litres: FuelNumber
  variance_litres: FuelNumber
  ledger_entries_count: number | null
  counted_at: string
  counted_by_id: string
  notes: string | null
  submitted_for_investigation: boolean
}

export interface FuelCorrection {
  id: string
  reference?: string
  storage_unit_id?: string
  adjustment_type?: string
  litres_delta?: FuelNumber
  original_movement_id?: string
  reason: string
  status: string
  approved_by_id: string | null
}

export interface FuelMovement {
  id: string
  transaction_reference: string
  related_transaction_reference: string
  storage_unit_id: string
  movement_type: string
  litres_delta: FuelNumber
  previous_balance: FuelNumber
  new_balance: FuelNumber
  occurred_at: string
  created_by_id: string
}

export interface FuelDashboard {
  diesel_balance_litres: FuelNumber
  petrol_balance_litres: FuelNumber
  drums: FuelDrum[]
  active_drums: number
  active_pumps: number
  litres_received: FuelNumber
  litres_issued: FuelNumber
  net_litres_received: FuelNumber
  net_litres_issued: FuelNumber
  low_stock_alerts: FuelDrum[]
  pending_requests: number
  recent_transactions: FuelRow[]
}

export interface FuelReport {
  report: string
  columns: string[]
  rows: FuelRow[]
  offset: number
  limit: number
  total: number
}

export type FuelFilters = Record<string, string | number | undefined>

const list = <T>(path: string, params: FuelFilters = {}, signal?: AbortSignal) =>
  apiRequest<T[]>({ method: 'GET', url: `/fuel${path}`, params, signal })
const get = <T>(path: string, signal?: AbortSignal) =>
  apiRequest<T>({ method: 'GET', url: `/fuel${path}`, signal })

export const fuelApi = {
  dashboard: (signal?: AbortSignal) => get<FuelDashboard>('/dashboard', signal),
  types: (signal?: AbortSignal) => list<FuelType>('/types', {}, signal),
  suppliers: (params: FuelFilters = {}, signal?: AbortSignal) =>
    list<{ id: string; code: string; name: string }>('/supplier-options', params, signal),
  drums: (params: FuelFilters = {}, signal?: AbortSignal) => list<FuelDrum>('/storage-units', params, signal),
  drum: (id: string, signal?: AbortSignal) => get<FuelDrum>(`/storage-units/${encodeURIComponent(id)}`, signal),
  movements: (id: string, params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelMovement>(`/storage-units/${encodeURIComponent(id)}/movements`, params, signal),
  pumps: (params: FuelFilters = {}, signal?: AbortSignal) => list<FuelPump>('/pumps', params, signal),
  assignments: (id: string, params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelAssignment>(`/pumps/${encodeURIComponent(id)}/assignments`, params, signal),
  readings: (id: string, params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelReading>(`/pumps/${encodeURIComponent(id)}/readings`, params, signal),
  assets: (params: FuelFilters = {}, signal?: AbortSignal) => list<FuelAsset>('/assets', params, signal),
  assetIssues: (id: string, params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelRow>(`/assets/${encodeURIComponent(id)}/issues`, params, signal),
  consumption: (id: string, params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelRow>(`/assets/${encodeURIComponent(id)}/consumption`, params, signal),
  requests: (params: FuelFilters = {}, signal?: AbortSignal) => list<FuelRequest>('/requests', params, signal),
  receipts: (params: FuelFilters = {}, signal?: AbortSignal) => list<FuelReceipt>('/receipts', params, signal),
  issues: (params: FuelFilters = {}, signal?: AbortSignal) => list<FuelIssue>('/issues', params, signal),
  issue: (id: string, signal?: AbortSignal) => get<FuelIssueDetail>(`/issues/${encodeURIComponent(id)}`, signal),
  reconciliations: (params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelReconciliation>('/reconciliations', params, signal),
  adjustments: (params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelCorrection>('/adjustments', params, signal),
  reversals: (params: FuelFilters = {}, signal?: AbortSignal) =>
    list<FuelCorrection>('/reversals', params, signal),
  report: (name: string, params: FuelFilters, signal?: AbortSignal) =>
    apiRequest<FuelReport>({ method: 'GET', url: `/fuel/reports/${encodeURIComponent(name)}`, params, signal }),
  post: <T>(path: string, data?: Record<string, unknown>) =>
    apiRequest<T>({ method: 'POST', url: `/fuel${path}`, data }),
  patch: <T>(path: string, data: Record<string, unknown>) =>
    apiRequest<T>({ method: 'PATCH', url: `/fuel${path}`, data }),
}

export async function downloadFuelReport(
  name: string,
  params: FuelFilters,
  format: 'csv' | 'xlsx' | 'pdf',
): Promise<void> {
  const response = await apiClient.get<Blob>(`/fuel/reports/${encodeURIComponent(name)}`, {
    params: { ...params, format },
    responseType: 'blob',
    timeout: 120_000,
  })
  const url = URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = url
  link.download = `fuel-${name}.${format}`
  document.body.appendChild(link)
  link.click()
  window.setTimeout(() => {
    link.remove()
    URL.revokeObjectURL(url)
  }, 1000)
}
