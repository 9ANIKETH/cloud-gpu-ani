import { useEffect, useState } from 'react'
import { KeyRound, Lock, Mail, ShieldCheck, UserRound } from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Field, Input } from '../components/ui/Input'
import { useToast } from '../components/ui/Toast'
import { useAuth } from '../hooks/useAuth'
import { ApiError, authApi } from '../services/api'
import { formatDateTime } from '../utils/format'

export default function Settings() {
  const { user, setUser, logout } = useAuth()
  const { toast } = useToast()
  const [fullName, setFullName] = useState(user?.full_name ?? '')
  const [savingProfile, setSavingProfile] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  useEffect(() => {
    setFullName(user?.full_name ?? '')
  }, [user?.full_name])

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!fullName.trim()) {
      toast('Display name cannot be empty', 'error')
      return
    }
    setSavingProfile(true)
    try {
      const updated = await authApi.updateProfile(fullName.trim())
      setUser(updated)
      toast('Profile updated', 'success')
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Update failed', 'error')
    } finally {
      setSavingProfile(false)
    }
  }

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault()
    setPasswordError(null)
    if (newPassword.length < 10) {
      setPasswordError('New password must be at least 10 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.')
      return
    }
    setSavingPassword(true)
    try {
      const response = await authApi.changePassword(currentPassword, newPassword)
      toast(response.message, 'success')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (error) {
      setPasswordError(error instanceof ApiError ? error.detail : 'Password change failed')
    } finally {
      setSavingPassword(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage your display name, password and session. Administrators control limits and credit balances."
      />

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Profile" subtitle="Shown to administrators and in audit logs" />
            <form onSubmit={saveProfile} className="space-y-4">
              <Field label="Email address" hint="Email changes require an administrator">
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-600" />
                  <Input value={user?.email ?? ''} readOnly className="cursor-not-allowed pl-10 opacity-70" />
                </div>
              </Field>
              <Field label="Display name">
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                  <Input
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    maxLength={120}
                    className="pl-10"
                  />
                </div>
              </Field>
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={savingProfile}>
                  Save profile
                </Button>
              </div>
            </form>
          </Card>

          <Card>
            <CardHeader
              title="Password"
              subtitle="Existing sessions stay valid until their tokens expire"
            />
            <form onSubmit={savePassword} className="space-y-4">
              <Field label="Current password">
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                  <Input
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    required
                    className="pl-10"
                  />
                </div>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="New password" hint="Minimum 10 characters">
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    required
                  />
                </Field>
                <Field label="Confirm new password">
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    required
                  />
                </Field>
              </div>
              {passwordError && <p className="text-xs text-rose-300">{passwordError}</p>}
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={savingPassword} icon={<KeyRound className="h-3.5 w-3.5" />}>
                  Update password
                </Button>
              </div>
            </form>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Account" subtitle="Read-only metadata" />
            <dl className="space-y-3 text-xs">
              {[
                ['Role', user?.role ?? '—'],
                ['Status', user?.is_active ? 'active' : 'suspended'],
                ['Credits', (user?.credit_balance ?? 0).toFixed(2)],
                ['Created', formatDateTime(user?.created_at)],
                ['Last login', user?.last_login_at ? formatDateTime(user.last_login_at) : '—'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="font-mono capitalize text-slate-300">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex items-center gap-2">
              <Badge tone={user?.role === 'admin' ? 'violet' : 'cyan'}>
                <ShieldCheck className="h-3 w-3" /> {user?.role}
              </Badge>
              <Badge tone={user?.is_active ? 'emerald' : 'rose'}>
                {user?.is_active ? 'active' : 'suspended'}
              </Badge>
            </div>
          </Card>

          <Card>
            <CardHeader title="Session" subtitle="Sign out of this browser" />
            <p className="text-[11px] leading-relaxed text-slate-500">
              Access tokens are stateless JWTs. Signing out discards the token locally; to invalidate
              all outstanding tokens for an account, an administrator must rotate the signing secret.
            </p>
            <Button variant="danger" size="sm" className="mt-4 w-full" onClick={() => void logout()}>
              Sign out
            </Button>
          </Card>
        </div>
      </div>
    </div>
  )
}
