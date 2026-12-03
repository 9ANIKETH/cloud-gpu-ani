import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { authApi, getStoredUser, getToken, setStoredUser, setToken } from '../services/api'
import type { User } from '../types'

interface AuthContextValue {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, fullName: string) => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
  setUser: (user: User) => void
  isAdmin: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(() => getStoredUser<User>())
  const [loading, setLoading] = useState(true)

  const setUser = useCallback((next: User) => {
    setUserState(next)
    setStoredUser(next)
  }, [])

  const clearSession = useCallback(() => {
    setToken(null)
    setStoredUser(null)
    setUserState(null)
  }, [])

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUserState(null)
      return
    }
    const me = await authApi.me()
    setUser(me)
  }, [setUser])

  useEffect(() => {
    let active = true
    const bootstrap = async () => {
      try {
        if (getToken()) await refresh()
      } catch {
        if (active) clearSession()
      } finally {
        if (active) setLoading(false)
      }
    }
    void bootstrap()
    const onUnauthorized = () => clearSession()
    window.addEventListener('lgc:unauthorized', onUnauthorized)
    return () => {
      active = false
      window.removeEventListener('lgc:unauthorized', onUnauthorized)
    }
  }, [refresh, clearSession])

  const login = useCallback(
    async (email: string, password: string) => {
      const response = await authApi.login(email, password)
      setToken(response.access_token)
      setUser(response.user)
    },
    [setUser],
  )

  const register = useCallback(
    async (email: string, password: string, fullName: string) => {
      const response = await authApi.register(email, password, fullName)
      setToken(response.access_token)
      setUser(response.user)
    },
    [setUser],
  )

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } catch {
      // Stateless JWTs are discarded client-side regardless.
    }
    clearSession()
  }, [clearSession])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      login,
      register,
      logout,
      refresh,
      setUser,
      isAdmin: user?.role === 'admin',
    }),
    [user, loading, login, register, logout, refresh, setUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
