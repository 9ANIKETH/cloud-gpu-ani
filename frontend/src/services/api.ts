const TOKEN_KEY = 'lgc_token'
const USER_KEY = 'lgc_user'

export class ApiError extends Error {
  status: number
  detail: string
  constructor(status: number, detail: string) {
    super(detail)
    this.status = status
    this.detail = detail
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export function getStoredUser<T>(): T | null {
  const raw = localStorage.getItem(USER_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function setStoredUser(user: unknown | null) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
  else localStorage.removeItem(USER_KEY)
}

function detailFromBody(body: unknown): string {
  if (!body) return 'Request failed'
  if (typeof body === 'string') return body
  if (typeof body === 'object' && body !== null && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) {
      return detail
        .map((item) =>
          typeof item === 'object' && item && 'msg' in item
            ? String((item as { msg: unknown }).msg)
            : String(item),
        )
        .join('; ')
    }
    return JSON.stringify(detail)
  }
  return 'Request failed'
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const headers = new Headers(options.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(path, { ...options, headers })
  } catch {
    throw new ApiError(0, 'Cannot reach the Lucas GPU Cloud API. Is the backend running?')
  }

  if (response.status === 401 && token) {
    window.dispatchEvent(new CustomEvent('lgc:unauthorized'))
  }

  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = text
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, detailFromBody(payload))
  }
  return payload as T
}

function qs(params: object): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  })
  const result = search.toString()
  return result ? `?${result}` : ''
}

import type {
  AdminOverview,
  AdminSettings,
  AdminUser,
  ApiKey,
  ApiKeyCreated,
  AuditEntry,
  AuthResponse,
  ClientConfig,
  GpuMetrics,
  GpuStatus,
  HealthResponse,
  Job,
  JobDetail,
  JobList,
  JobSubmitResponse,
  UsageSummary,
  User,
  WorkloadType,
} from '../types'

export const authApi = {
  login: (email: string, password: string) =>
    apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, password: string, full_name: string) =>
    apiRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, full_name }),
    }),
  me: () => apiRequest<User>('/api/auth/me'),
  updateProfile: (full_name: string) =>
    apiRequest<User>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ full_name }),
    }),
  changePassword: (current_password: string, new_password: string) =>
    apiRequest<{ message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password, new_password }),
    }),
  logout: () => apiRequest<{ message: string }>('/api/auth/logout', { method: 'POST' }),
}

export const systemApi = {
  health: () => apiRequest<HealthResponse>('/api/health'),
  config: () => apiRequest<ClientConfig>('/api/config'),
}

export const gpuApi = {
  status: () => apiRequest<GpuStatus>('/api/gpu/status'),
  metrics: (limit = 120) => apiRequest<GpuMetrics>(`/api/gpu/metrics?limit=${limit}`),
}

export interface JobQuery {
  status?: string
  search?: string
  page?: number
  page_size?: number
}

export const jobsApi = {
  list: (query: JobQuery = {}) => apiRequest<JobList>(`/api/jobs${qs(query)}`),
  get: (id: string) => apiRequest<JobDetail>(`/api/jobs/${id}`),
  submit: (form: FormData) =>
    apiRequest<JobSubmitResponse>('/api/jobs', { method: 'POST', body: form }),
  cancel: (id: string) =>
    apiRequest<{ job: Job; message: string }>(`/api/jobs/${id}/cancel`, { method: 'POST' }),
  logs: (id: string, maxBytes = 262144) =>
    apiRequest<{ job_id: string; logs: string; truncated: boolean; bytes: number }>(
      `/api/jobs/${id}/logs?max_bytes=${maxBytes}`,
    ),
  resultUrl: (id: string, path: string) =>
    `/api/jobs/${id}/results/${path.split('/').map(encodeURIComponent).join('/')}`,
  download: async (id: string, path: string): Promise<Blob> => {
    const token = getToken()
    const response = await fetch(jobsApi.resultUrl(id, path), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!response.ok) {
      throw new ApiError(response.status, 'Unable to download this result file')
    }
    return response.blob()
  },
}

export const usageApi = {
  summary: (days = 14) => apiRequest<UsageSummary>(`/api/usage?days=${days}`),
  history: (days = 90) => apiRequest<UsageSummary>(`/api/usage/history?days=${days}`),
}

export const keysApi = {
  list: () => apiRequest<ApiKey[]>('/api/api-keys'),
  create: (name: string) =>
    apiRequest<ApiKeyCreated>('/api/api-keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revoke: (id: string) =>
    apiRequest<ApiKey>(`/api/api-keys/${id}`, { method: 'DELETE' }),
}

export const adminApi = {
  overview: () => apiRequest<AdminOverview>('/api/admin/overview'),
  users: (search?: string) => apiRequest<AdminUser[]>(`/api/admin/users${qs({ search })}`),
  updateUser: (
    id: string,
    payload: {
      is_active?: boolean
      role?: string
      suspended_reason?: string | null
      credit_delta?: number
    },
  ) =>
    apiRequest<AdminUser>(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  jobs: (query: JobQuery & { user_id?: string } = {}) =>
    apiRequest<JobList>(`/api/admin/jobs${qs(query)}`),
  stopJob: (id: string) =>
    apiRequest<Job>(`/api/admin/jobs/${id}/stop`, { method: 'POST' }),
  settings: () => apiRequest<AdminSettings>('/api/admin/settings'),
  updateSettings: (payload: Partial<AdminSettings>) =>
    apiRequest<AdminSettings>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  logs: (lines = 300) =>
    apiRequest<{ lines: string[]; truncated: boolean; source: string }>(
      `/api/admin/logs?lines=${lines}`,
    ),
  audit: (limit = 100) => apiRequest<AuditEntry[]>(`/api/admin/audit?limit=${limit}`),
  probe: () => apiRequest<Record<string, unknown>>('/api/admin/sandbox/probe', { method: 'POST' }),
  scheduler: () => apiRequest<Record<string, unknown>>('/api/admin/scheduler'),
}

export type { WorkloadType }
