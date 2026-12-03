import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { gpuApi, getToken } from '../services/api'
import type { GpuStatus, Job, MetricPoint, WsMessage } from '../types'
import { useAuth } from './useAuth'

interface LiveContextValue {
  gpu: GpuStatus | null
  history: MetricPoint[]
  connected: boolean
  lastJobEvent: Job | null
  jobVersion: number
  refreshGpu: () => Promise<void>
}

const LiveContext = createContext<LiveContextValue | null>(null)

function wsUrl(): string {
  const explicit = import.meta.env.VITE_WS_URL as string | undefined
  if (explicit) return explicit
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws/monitoring`
}

function normalizePoint(gpu: GpuStatus): MetricPoint | null {
  if (!gpu.gpu) return null
  return {
    t: gpu.sampled_at,
    utilization: gpu.gpu.utilization_percent,
    memory_used_mb: gpu.gpu.used_memory_mb,
    memory_total_mb: gpu.gpu.total_memory_mb,
    temperature_c: gpu.gpu.temperature_c,
    power_w: gpu.gpu.power_draw_w,
  }
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [gpu, setGpu] = useState<GpuStatus | null>(null)
  const [history, setHistory] = useState<MetricPoint[]>([])
  const [connected, setConnected] = useState(false)
  const [lastJobEvent, setLastJobEvent] = useState<Job | null>(null)
  const [jobVersion, setJobVersion] = useState(0)
  const socketRef = useRef<WebSocket | null>(null)
  const retryRef = useRef(0)
  const aliveRef = useRef(true)

  const refreshGpu = useCallback(async () => {
    try {
      const metrics = await gpuApi.metrics(180)
      setGpu(metrics.status)
      setHistory(metrics.history)
    } catch {
      // Keep the last good telemetry; the next poll/WS update will retry.
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true

    // The provider outlives the auth session, so it must react to sign-in and
    // sign-out rather than only mounting once. Without this, a user who logs in
    // without refreshing keeps an empty telemetry state and a dead socket.
    if (!user) {
      setGpu(null)
      setHistory([])
      setConnected(false)
      return
    }

    void refreshGpu()

    const token = getToken()
    if (!token) return

    let reconnectTimer: number | undefined
    let pingTimer: number | undefined

    const connect = () => {
      if (!aliveRef.current) return
      const socket = new WebSocket(`${wsUrl()}?token=${encodeURIComponent(token)}`)
      socketRef.current = socket

      socket.onopen = () => {
        retryRef.current = 0
        setConnected(true)
        pingTimer = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send('ping')
        }, 25_000)
      }

      socket.onmessage = (event) => {
        let message: WsMessage
        try {
          message = JSON.parse(event.data as string)
        } catch {
          return
        }
        if (message.type === 'gpu.metrics' && message.data) {
          const status = message.data as GpuStatus
          setGpu(status)
          const point = normalizePoint(status)
          if (point) {
            setHistory((previous) => {
              const next = [...previous, point]
              return next.length > 180 ? next.slice(next.length - 180) : next
            })
          }
        } else if (message.type === 'job.updated' && message.data) {
          setLastJobEvent(message.data as Job)
          setJobVersion((value) => value + 1)
        }
      }

      socket.onclose = () => {
        setConnected(false)
        if (pingTimer) window.clearInterval(pingTimer)
        if (!aliveRef.current) return
        retryRef.current = Math.min(retryRef.current + 1, 6)
        const delay = Math.min(1000 * 2 ** retryRef.current, 20_000)
        reconnectTimer = window.setTimeout(connect, delay)
      }

      socket.onerror = () => socket.close()
    }

    connect()

    // REST fallback when the socket is unavailable or quiet.
    const poll = window.setInterval(() => {
      if (!socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) {
        void refreshGpu()
      }
    }, 12_000)

    return () => {
      aliveRef.current = false
      setConnected(false)
      window.clearInterval(poll)
      if (pingTimer) window.clearInterval(pingTimer)
      if (reconnectTimer) window.clearTimeout(reconnectTimer)
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [refreshGpu, user])

  const value = useMemo<LiveContextValue>(
    () => ({ gpu, history, connected, lastJobEvent, jobVersion, refreshGpu }),
    [gpu, history, connected, lastJobEvent, jobVersion, refreshGpu],
  )

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>
}

export function useLive(): LiveContextValue {
  const context = useContext(LiveContext)
  if (!context) throw new Error('useLive must be used inside LiveProvider')
  return context
}
