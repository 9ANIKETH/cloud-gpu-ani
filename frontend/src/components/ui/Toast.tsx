import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '../../utils/format'

type ToastTone = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

interface ToastContextValue {
  toast: (message: string, tone?: ToastTone) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const counter = useRef(0)

  const toast = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = ++counter.current
    setItems((previous) => [...previous, { id, message, tone }])
    window.setTimeout(() => {
      setItems((previous) => previous.filter((item) => item.id !== id))
    }, 5000)
  }, [])

  const value = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-full max-w-sm flex-col gap-2">
        {items.map((item) => {
          const Icon = item.tone === 'success' ? CheckCircle2 : item.tone === 'error' ? AlertTriangle : Info
          return (
            <div
              key={item.id}
              className={cn(
                'glass-strong pointer-events-auto flex items-start gap-3 animate-slide-up px-4 py-3 text-sm shadow-panel',
                item.tone === 'success' && 'border-emerald-400/20',
                item.tone === 'error' && 'border-rose-400/20',
                item.tone === 'info' && 'border-cyan-400/20',
              )}
            >
              <Icon
                className={cn(
                  'mt-0.5 h-4 w-4 shrink-0',
                  item.tone === 'success' && 'text-emerald-300',
                  item.tone === 'error' && 'text-rose-300',
                  item.tone === 'info' && 'text-cyan-300',
                )}
              />
              <p className="flex-1 text-slate-200">{item.message}</p>
              <button
                className="text-slate-500 hover:text-slate-200"
                onClick={() => setItems((previous) => previous.filter((entry) => entry.id !== item.id))}
                aria-label="Dismiss"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used within ToastProvider')
  return context
}
