import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { systemApi } from '../services/api'
import type { ClientConfig } from '../types'

const ConfigContext = createContext<{
  config: ClientConfig | null
  loading: boolean
  reload: () => Promise<void>
} | null>(null)

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ClientConfig | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    try {
      setConfig(await systemApi.config())
    } catch {
      // The error state is recoverable; pages show server-derived defaults.
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const value = useMemo(() => ({ config, loading, reload }), [config, loading, reload])
  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>
}

export function useConfig() {
  const context = useContext(ConfigContext)
  if (!context) throw new Error('useConfig must be used inside ConfigProvider')
  return context
}
