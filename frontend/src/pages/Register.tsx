import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, LockKeyhole, Mail, UserRound } from 'lucide-react'
import AuthLayout from '../layouts/AuthLayout'
import { Button } from '../components/ui/Button'
import { Field, Input } from '../components/ui/Input'
import { useAuth } from '../hooks/useAuth'
import { ApiError } from '../services/api'
import { cn } from '../utils/format'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rules = [
    { label: 'At least 10 characters', ok: password.length >= 10 },
    { label: 'Passwords match', ok: password.length > 0 && password === confirm },
  ]

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }
    setLoading(true)
    try {
      await register(email.trim(), password, fullName.trim())
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Registration failed. Try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout>
      <div className="relative rounded-2xl border border-white/10 bg-[#070b12]/85 p-7 shadow-[0_30px_100px_-30px_rgba(0,0,0,0.95)] backdrop-blur-2xl sm:p-8 animate-slide-up">
        {/* Ambient Top Glow Border */}
        <div className="pointer-events-none absolute -top-px left-12 right-12 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

        <div className="mb-6">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-slate-400">
            Node Onboarding
          </span>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white">Request access</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Accounts start with trial compute credits. Administrators adjust VRAM quotas.
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Full name">
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <Input
                required
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Ada Lovelace"
                className="pl-10"
              />
            </div>
          </Field>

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
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Minimum 10 characters"
                className="pl-10"
              />
            </div>
          </Field>

          <Field label="Confirm password">
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <Input
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="Re-enter password"
                className="pl-10"
              />
            </div>
          </Field>

          <div className="space-y-1 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-xs">
            {rules.map((rule) => (
              <div
                key={rule.label}
                className={cn(
                  'flex items-center gap-2 transition-colors',
                  rule.ok ? 'text-emerald-400' : 'text-slate-500'
                )}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{rule.label}</span>
              </div>
            ))}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <Button type="submit" loading={loading} className="w-full !bg-none bg-slate-100 text-slate-950 shadow-none hover:bg-white">
            Create account <ArrowRight className="h-4 w-4" />
          </Button>
        </form>

        <div className="my-5 divider" />

        <p className="text-center text-xs text-slate-400">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-white underline decoration-white/25 underline-offset-4 hover:decoration-white/60">
            Sign in
          </Link>
        </p>
      </div>
    </AuthLayout>
  )
}
