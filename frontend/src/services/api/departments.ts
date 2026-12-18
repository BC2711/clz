import { apiRequest } from './client'

export interface DepartmentRecord {
  id: string
  code: string
  name: string
}

export interface DepartmentCatalogRecord extends DepartmentRecord {
  is_active: boolean
}

export async function getAllDepartments(signal?: AbortSignal, includeInactive = false): Promise<DepartmentCatalogRecord[]> {
  const departments: DepartmentCatalogRecord[] = []
  for (;;) {
    const page = await apiRequest<DepartmentCatalogRecord[]>({
      method: 'GET',
      url: '/departments',
      params: { offset: departments.length, limit: 200, include_inactive: includeInactive },
      signal,
    })
    departments.push(...page)
    if (page.length < 200) return departments
  }
}

export function saveDepartment(
  payload: { code: string; name: string; is_active: boolean },
  id?: string,
): Promise<DepartmentCatalogRecord> {
  return apiRequest<DepartmentCatalogRecord>({
    method: id ? 'PUT' : 'POST',
    url: id ? `/departments/${encodeURIComponent(id)}` : '/departments',
    data: id ? payload : { code: payload.code, name: payload.name },
  })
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
