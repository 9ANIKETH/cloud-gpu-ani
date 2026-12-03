import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Cpu, Eye, EyeOff, LockKeyhole, Mail, UserCheck } from 'lucide-react'
import AuthLayout from '../layouts/AuthLayout'
import { Button } from '../components/ui/Button'
import { Field, Input } from '../components/ui/Input'
import { useAuth } from '../hooks/useAuth'
import { ApiError } from '../services/api'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const from = (location.state as { from?: string } | null)?.from || '/'

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await login(email.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Sign in failed. Check your credentials.')
    } finally {
      setLoading(false)
    }
  }

  const fillCredentials = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail)
    setPassword(demoPass)
    setError(null)
  }

  return (
    <AuthLayout>
      <div className="relative rounded-2xl border border-white/10 bg-[#070b12]/85 p-7 shadow-[0_30px_100px_-30px_rgba(0,0,0,0.95)] backdrop-blur-2xl sm:p-8 animate-slide-up">
        {/* Ambient Top Glow Border */}
        <div className="pointer-events-none absolute -top-px left-12 right-12 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        <div className="mb-6">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-slate-400">
              Access Node
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/15 bg-emerald-500/[0.07] px-2.5 py-0.5 text-[10px] font-mono text-emerald-300/90">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Online
            </span>
          </div>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white">Sign in</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Enter your credentials to manage workloads and monitor the GPU cluster.
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Email address">
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <Input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="developer@lucas.cloud"
                className="pl-10"
              />
            </div>
          </Field>

          <Field label="Password">
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <Input
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••••••"
                className="pl-10 pr-10"
              />
              <button
                type="button"
                onClick={() => setShow((value) => !value)}
                className="absolute right-3 top-2.5 rounded p-1 text-slate-500 hover:text-slate-300 transition"
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>

          {error && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 animate-fade-in">
              {error}
            </div>
          )}

          <Button
            type="submit"
            loading={loading}
            className="w-full !bg-none bg-slate-100 text-slate-950 shadow-none hover:bg-white"
          >
            Sign in to cluster <ArrowRight className="h-4 w-4" />
          </Button>
        </form>

        {/* Demo Quick-Fill Shortcuts */}
        <div className="mt-5 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-xs">
          <p className="mb-2 text-[10px] uppercase tracking-wider font-semibold text-slate-500">
            Demo accounts
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => fillCredentials('client@lucas.internal', 'ClientPass123!')}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
            >
              <UserCheck className="h-3 w-3 text-slate-400" /> Client demo
            </button>
            <button
              type="button"
              onClick={() => fillCredentials('admin@lucas.internal', 'AdminPass123!')}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
            >
              <Cpu className="h-3 w-3 text-slate-400" /> Admin demo
            </button>
          </div>
        </div>

        <div className="my-5 divider" />

        <p className="text-center text-xs text-slate-400">
          Need access to compute?{' '}
          <Link to="/register" className="font-semibold text-white underline decoration-white/25 underline-offset-4 hover:decoration-white/60">
            Request an account
          </Link>
        </p>
      </div>
    </AuthLayout>
  )
}
