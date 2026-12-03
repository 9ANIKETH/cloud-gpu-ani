import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Check, Copy, KeyRound, Plus, ShieldOff } from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Field, Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Spinner } from '../components/ui/Spinner'
import { EmptyState } from '../components/ui/EmptyState'
import { useToast } from '../components/ui/Toast'
import { ApiError, keysApi } from '../services/api'
import type { ApiKey, ApiKeyCreated } from '../types'
import { formatDateTime, relativeTime } from '../utils/format'

export default function ApiKeys() {
  const { toast } = useToast()
  const [keys, setKeys] = useState<ApiKey[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<ApiKeyCreated | null>(null)
  const [copied, setCopied] = useState(false)
  const [revoking, setRevoking] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setKeys(await keysApi.list())
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Unable to load API keys', 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const create = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setCreating(true)
    try {
      const response = await keysApi.create(name.trim())
      setCreated(response)
      setName('')
      await load()
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Key creation failed', 'error')
    } finally {
      setCreating(false)
    }
  }

  const revoke = async (key: ApiKey) => {
    setRevoking(key.id)
    try {
      await keysApi.revoke(key.id)
      toast(`Key "${key.name}" revoked`, 'success')
      await load()
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Revocation failed', 'error')
    } finally {
      setRevoking(null)
    }
  }

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      toast('Clipboard access was blocked by the browser', 'error')
    }
  }

  const active = keys.filter((key) => !key.revoked_at)

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Credentials"
        title="API keys"
        description="Use a key instead of a password for automation. Keys inherit your account permissions and are stored only as hashes."
      />

      <div className="grid gap-4 xl:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader title="Create a key" subtitle="Shown exactly once, immediately after creation" />
          <form onSubmit={create} className="space-y-4">
            <Field label="Key label" hint="Something recognisable, e.g. ci-pipeline">
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="laptop-cli"
                maxLength={80}
              />
            </Field>
            <Button type="submit" loading={creating} icon={<Plus className="h-4 w-4" />} className="w-full">
              Generate key
            </Button>
          </form>
          <div className="mt-4 rounded-xl border border-amber-400/15 bg-amber-500/[0.05] p-3 text-[11px] leading-relaxed text-amber-200/80">
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Treat keys like passwords. Anyone holding one can submit jobs and spend your credits.
              Revoke immediately if it leaks.
            </p>
          </div>
        </Card>

        <Card className="p-0">
          <div className="px-5 pt-5">
            <CardHeader
              title="Your keys"
              subtitle={`${active.length} active · ${keys.length - active.length} revoked`}
              action={<Badge tone="slate">{keys.length} total</Badge>}
            />
          </div>
          {loading ? (
            <Spinner />
          ) : keys.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No API keys"
                description="Generate a key to submit jobs from scripts or CI without storing your password."
                icon={<KeyRound className="h-6 w-6" />}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="px-5">Label</th>
                    <th>Prefix</th>
                    <th>Created</th>
                    <th>Last used</th>
                    <th>State</th>
                    <th className="pr-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {keys.map((key) => (
                    <tr key={key.id}>
                      <td className="px-5">
                        <p className="font-medium text-slate-200">{key.name}</p>
                        <p className="font-mono text-[10px] text-slate-600">{key.id.slice(0, 8)}</p>
                      </td>
                      <td className="font-mono text-xs text-slate-400">{key.prefix}…</td>
                      <td className="text-xs text-slate-500">{formatDateTime(key.created_at)}</td>
                      <td className="text-xs text-slate-500">
                        {key.last_used_at ? relativeTime(key.last_used_at) : 'never'}
                      </td>
                      <td>
                        {key.revoked_at ? (
                          <Badge tone="rose">revoked</Badge>
                        ) : (
                          <Badge tone="emerald">active</Badge>
                        )}
                      </td>
                      <td className="pr-5 text-right">
                        {!key.revoked_at && (
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={revoking === key.id}
                            onClick={() => void revoke(key)}
                            icon={<ShieldOff className="h-3.5 w-3.5" />}
                            className="text-rose-300/80 hover:text-rose-200"
                          >
                            Revoke
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Using a key" subtitle="Pass it as a bearer token" />
        <pre className="terminal overflow-x-auto p-4">
{`curl http://127.0.0.1:8000/api/gpu/status \\
  -H "Authorization: Bearer lgc_live_xxxxxxxxxxxxxxxxxxxx"

# Submit a job with a key
curl -X POST http://127.0.0.1:8000/api/jobs \\
  -H "Authorization: Bearer lgc_live_xxxxxxxxxxxxxxxxxxxx" \\
  -F name="nightly benchmark" \\
  -F workload_type=pytorch \\
  -F entrypoint=main.py \\
  -F file=@main.py`}
        </pre>
      </Card>

      <Modal
        open={Boolean(created)}
        onClose={() => setCreated(null)}
        title="Copy your new key"
        description="This is the only time the plaintext key is available."
        footer={
          <Button onClick={() => setCreated(null)} size="sm">
            I stored it
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-500/[0.06] p-3">
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-cyan-100">
              {created?.plaintext}
            </code>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => created && void copy(created.plaintext)}
              icon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="text-xs text-slate-500">{created?.warning}</p>
        </div>
      </Modal>
    </div>
  )
}
