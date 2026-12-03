export type Role = 'admin' | 'client'
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timeout'
export type WorkloadType = 'python' | 'pytorch' | 'cuda' | 'python_cpu'
export type ExecutionTarget = 'gpu' | 'cpu'

export interface User {
  id: string
  email: string
  full_name: string
  role: Role
  is_active: boolean
  credit_balance: number
  created_at: string
  last_login_at: string | null
}

export interface AuthResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: User
}

export interface GpuProcess {
  pid: number
  name: string
  used_memory_mb: number | null
  process_type: string | null
}

export interface GpuInfo {
  index: number
  name: string
  uuid: string
  driver_version: string
  total_memory_mb: number
  used_memory_mb: number
  free_memory_mb: number
  memory_utilization_percent: number
  utilization_percent: number
  temperature_c: number | null
  power_draw_w: number | null
  power_limit_w: number | null
  compute_mode: string
  mig_mode: string
  processes: GpuProcess[]
  sampled_at: string
}

export interface SystemInfo {
  cpu_percent: number
  memory_total_mb: number
  memory_used_mb: number
  memory_percent: number
  load_average: number[]
  process_count: number
}

export interface AdmissionInfo {
  allowed: boolean
  reason: string
  required_mb: number
  reserved_mb: number
  available_mb: number
  total_mb: number
}

export interface GpuSafety {
  safety_margin_mb: number
  min_free_memory_mb: number
  default_job_memory_mb: number
  max_job_memory_mb: number
  max_concurrent_gpu_jobs: number
  max_concurrent_cpu_jobs: number
  max_job_duration_seconds: number
}

export interface GpuStatus {
  available: boolean
  gpu_present: boolean
  error: string | null
  provider: string | null
  availability_reason: string
  gpu: GpuInfo | null
  admission: AdmissionInfo
  safety: GpuSafety
  system: SystemInfo
  sampled_at: string
}

export interface MetricPoint {
  t: string
  utilization: number
  memory_used_mb: number
  memory_total_mb: number
  temperature_c: number | null
  power_w: number | null
}

export interface GpuMetrics {
  status: GpuStatus
  history: MetricPoint[]
}

export interface Job {
  id: string
  name: string
  user_id: string
  user_email: string | null
  workload_type: WorkloadType
  execution_target: ExecutionTarget
  status: JobStatus
  priority: number
  entrypoint: string
  cpu_cores: number
  memory_mb: number
  gpu_memory_mb: number
  timeout_seconds: number
  exit_code: number | null
  error_message: string | null
  retry_count: number
  max_retries: number
  gpu_seconds: number
  cpu_seconds: number
  peak_gpu_memory_mb: number | null
  queued_at: string
  started_at: string | null
  finished_at: string | null
  created_at: string
  duration_seconds: number | null
  queue_position: number | null
  progress: string | null
}

export interface JobEvent {
  id: string
  level: string
  event: string
  message: string
  created_at: string
}

export interface JobDetail {
  job: Job
  events: JobEvent[]
  logs: string
  log_truncated: boolean
  results: { name: string; size_bytes: number; modified_at: number }[]
}

export interface JobList {
  items: Job[]
  total: number
  page: number
  page_size: number
  counts: Record<string, number>
}

export interface JobSubmitResponse {
  job: Job
  queue_position: number | null
  admission: AdmissionInfo | null
  message: string
}

export interface UsageTotals {
  gpu_seconds: number
  cpu_seconds: number
  credits: number
  jobs: number
}

export interface DailyUsage {
  date: string
  gpu_seconds: number
  cpu_seconds: number
  credits: number
  jobs: number
}

export interface UsageRecord {
  job_id: string
  job_name: string | null
  execution_target: ExecutionTarget
  gpu_seconds: number
  cpu_seconds: number
  credits: number
  created_at: string
}

export interface UsageSummary {
  totals: UsageTotals
  daily: DailyUsage[]
  recent: UsageRecord[]
  credit_balance: number
  pricing: Record<string, number | string>
}

export interface ApiKey {
  id: string
  name: string
  prefix: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

export interface ApiKeyCreated {
  key: ApiKey
  plaintext: string
  warning: string
}

export interface ClientConfig {
  app_name: string
  limits: {
    max_concurrent_gpu_jobs: number
    max_concurrent_cpu_jobs: number
    max_job_duration_seconds: number
    max_job_timeout_limit_seconds: number
    gpu_max_job_memory_mb: number
    gpu_default_job_memory_mb: number
    gpu_memory_safety_margin_mb: number
    max_upload_mb: number
    max_active_jobs_per_user: number
    max_queued_jobs_per_user: number
  }
  pricing: { gpu_credits_per_second: number; cpu_credits_per_second: number }
  workloads: Record<string, { target: ExecutionTarget; entrypoint_ext: string[] }>
  execution: {
    mode: string
    sandbox_ready: boolean
    reason: string
    gpu_container_support: boolean
  }
  queue_strategy: string
}

export interface AdminUser {
  id: string
  email: string
  full_name: string
  role: Role
  is_active: boolean
  credit_balance: number
  created_at: string
  last_login_at: string | null
  job_count: number
  active_job_count: number
  gpu_seconds: number
}

export interface AdminOverview {
  users_total: number
  users_active: number
  jobs_total: number
  jobs_running: number
  jobs_queued: number
  jobs_failed: number
  gpu_seconds_total: number
  credits_total: number
  gpu: GpuStatus
}

export interface AdminSettings {
  max_concurrent_gpu_jobs: number
  max_concurrent_cpu_jobs: number
  max_job_duration_seconds: number
  max_job_timeout_limit_seconds: number
  gpu_memory_safety_margin_mb: number
  gpu_min_free_memory_mb: number
  gpu_default_job_memory_mb: number
  gpu_max_job_memory_mb: number
  max_active_jobs_per_user: number
  max_queued_jobs_per_user: number
  job_retry_limit: number
  queue_strategy: string
  gpu_credits_per_second: number
  cpu_credits_per_second: number
  execution_mode: string
  sandbox_ready: boolean
}

export interface AuditEntry {
  id: string
  actor_id: string | null
  actor_email?: string | null
  action: string
  resource: string
  resource_id: string | null
  detail: string | null
  ip_address: string | null
  created_at: string
}

export interface HealthResponse {
  status: string
  version: string
  database: boolean
  redis: boolean
  gpu: boolean
  execution_mode: string
  sandbox_ready: boolean
  details: Record<string, unknown>
}

export interface WsMessage {
  type: string
  user_id?: string
  status?: string
  data?: any
}
