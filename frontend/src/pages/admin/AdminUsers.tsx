import { useCallback, useEffect, useState } from 'react'
import {
  Ban,
  Coins,
  Search,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Card, CardHeader } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Field, Input, Select } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Spinner } from '../../components/ui/Spinner'
import { EmptyState } from '../../components/ui/EmptyState'
import { useToast } from '../../components/ui/Toast'
import { adminApi, ApiError } from '../../services/api'
import type { AdminUser } from '../../types'
import { formatDateTime, formatDuration, relativeTime } from '../../utils/format'

interface EditState {
  is_active: boolean
  role: 'admin' | 'client'
  creditDelta: string
  suspendedReason: string
}

export default function AdminUsers() {
  const { toast } = useToast()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<AdminUser | null>(null)
  const [form, setForm] = useState<EditState>({
    is_active: true,
    role: 'client',
    creditDelta: '',
    suspendedReason: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (query?: string) => {
      try {
        setUsers(await adminApi.users(query))
      } catch (err) {
        toast(err instanceof ApiError ? err.detail : 'Unable to load clients', 'error')
      } finally {
        setLoading(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    const timer = window.setTimeout(() => void load(search.trim() || undefined), 300)
    return () => window.clearTimeout(timer)
  }, [search, load])

  const open = (user: AdminUser) => {
    setEditing(user)
    setError(null)
    setForm({
      is_active: user.is_active,
      role: user.role,
      creditDelta: '',
      suspendedReason: '',
    })
  }

  const save = async () => {
    if (!editing) return
    setSaving(true)
    setError(null)
    try {
      const delta = form.creditDelta.trim() === '' ? undefined : Number(form.creditDelta)
      if (delta !== undefined && Number.isNaN(delta)) {
        setError('Credit adjustment must be a number.')
        return
      }
      await adminApi.updateUser(editing.id, {
        is_active: form.is_active,
        role: form.role,
        credit_delta: delta,
        suspended_reason: form.is_active
          ? null
          : form.suspendedReason.trim() || 'Suspended by administrator',
      })
      toast(`Updated ${editing.email}`, 'success')
      setEditing(null)
      await load(search.trim() || undefined)
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Update failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Clients"
        description="Suspend accounts, promote administrators and adjust credit balances. Changes are audited immediately."
      />

      <Card className="p-0">
        <div className="flex flex-col gap-3 border-b border-white/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search email or name"
              className="pl-10"
            />
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="slate">
              <Users className="h-3 w-3" /> {users.length} shown
            </Badge>
            <Badge tone="emerald">
              {users.filter((user) => user.is_active).length} active
            </Badge>
            <Badge tone="violet">
              {users.filter((user) => user.role === 'admin').length} admins
            </Badge>
          </div>
        </div>

        {loading ? (
          <Spinner />
        ) : users.length === 0 ? (
          <div className="p-5">
            <EmptyState title="No accounts" description="No user matches this search." icon={<Users className="h-6 w-6" />} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="px-5">Account</th>
                  <th>Role</th>
                  <th>State</th>
                  <th>Jobs</th>
                  <th>GPU time</th>
                  <th>Credits</th>
                  <th>Last login</th>
                  <th className="pr-5 text-right">Manage</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td className="px-5">
                      <p className="font-medium text-slate-200">{user.full_name || '—'}</p>
                      <p className="font-mono text-[10px] text-slate-500">{user.email}</p>
                    </td>
                    <td>
                      <Badge tone={user.role === 'admin' ? 'violet' : 'cyan'}>
                        {user.role === 'admin' && <ShieldCheck className="h-3 w-3" />}
                        {user.role}
                      </Badge>
                    </td>
                    <td>
                      {user.is_active ? (
                        <Badge tone="emerald">active</Badge>
                      ) : (
                        <Badge tone="rose">
                          <Ban className="h-3 w-3" /> suspended
                        </Badge>
                      )}
                    </td>
                    <td className="font-mono text-xs">
                      {user.job_count}
                      {user.active_job_count > 0 && (
                        <span className="ml-1 text-cyan-300">({user.active_job_count} live)</span>
                      )}
                    </td>
                    <td className="font-mono text-xs">{formatDuration(user.gpu_seconds)}</td>
                    <td className="font-mono text-xs text-amber-200">
                      {user.credit_balance.toFixed(2)}
                    </td>
                    <td className="text-xs text-slate-500">
                      {user.last_login_at ? relativeTime(user.last_login_at) : 'never'}
                    </td>
                    <td className="pr-5 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<UserCog className="h-3.5 w-3.5" />}
                        onClick={() => open(user)}
                      >
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Account policy" subtitle="Guard rails enforced by the backend" />
        <div className="grid gap-3 text-[11px] leading-relaxed text-slate-400 sm:grid-cols-3">
          <p>
            <span className="font-semibold text-slate-200">Self-protection.</span> You cannot suspend or
            demote your own administrator account, and the platform always keeps one active admin.
          </p>
          <p>
            <span className="font-semibold text-slate-200">Suspension.</span> Suspended clients keep their
            data and history but cannot authenticate or submit jobs.
          </p>
          <p>
            <span className="font-semibold text-slate-200">Credits.</span> Adjustments are deltas, not
            absolute values, so concurrent changes cannot silently overwrite a balance.
          </p>
        </div>
      </Card>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit account"
        description={editing?.email}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={saving} onClick={() => void save()}>
              Save changes
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role">
              <Select
                value={form.role}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, role: event.target.value as 'admin' | 'client' }))
                }
              >
                <option value="client">client</option>
                <option value="admin">admin</option>
              </Select>
            </Field>
            <Field label="Account state">
              <Select
                value={form.is_active ? 'active' : 'suspended'}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, is_active: event.target.value === 'active' }))
                }
              >
                <option value="active">active</option>
                <option value="suspended">suspended</option>
              </Select>
            </Field>
          </div>

          {!form.is_active && (
            <Field label="Suspension reason" hint="Stored on the account and audited">
              <Input
                value={form.suspendedReason}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, suspendedReason: event.target.value }))
                }
                placeholder="Suspended by administrator"
                maxLength={500}
              />
            </Field>
          )}

          <Field
            label="Credit adjustment"
            hint={`Current balance ${editing?.credit_balance.toFixed(2) ?? '—'}. Positive grants, negative deducts.`}
          >
            <div className="relative">
              <Coins className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <Input
                type="number"
                step="0.5"
                value={form.creditDelta}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, creditDelta: event.target.value }))
                }
                placeholder="e.g. 25 or -10"
                className="pl-10"
              />
            </div>
          </Field>

          {error && <p className="text-xs text-rose-300">{error}</p>}

          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] text-slate-500">
            <p>
              Created {formatDateTime(editing?.created_at)} · {editing?.job_count ?? 0} jobs ·{' '}
              {formatDuration(editing?.gpu_seconds ?? 0)} GPU time.
            </p>
          </div>
        </div>
      </Modal>
    </div>
  )
}
