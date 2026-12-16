import { apiRequest } from './client'

export interface DepartmentRecord {
  id: string
  code: string
  name: string
}

export function getDepartment(
  departmentId: string,
  signal?: AbortSignal,
): Promise<DepartmentRecord> {
  return apiRequest<DepartmentRecord>({
    method: 'GET',
    url: `/departments/${encodeURIComponent(departmentId)}`,
    signal,
  })
}
