import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { PageLoader } from './ui/Spinner'
import { Card } from './ui/Card'
import { Button } from './ui/Button'
import { Link } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'

export function ProtectedRoute({
  children,
  adminOnly = false,
}: {
  children: ReactNode
  adminOnly?: boolean
}) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <PageLoader />
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  if (adminOnly && user.role !== 'admin') {
    return (
      <div className="mx-auto max-w-lg py-16">
        <Card className="text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-rose-300" />
          <h1 className="mt-3 text-lg font-semibold text-white">Administrator access required</h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Your account does not have permission to view the administration console.
          </p>
          <Link to="/" className="mt-5 inline-block">
            <Button variant="secondary" size="sm">
              Back to console
            </Button>
          </Link>
        </Card>
      </div>
    )
  }
  return <>{children}</>
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <PageLoader />
  if (user) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from || (user.role === 'admin' ? '/admin' : '/')} replace />
  }
  return <>{children}</>
}
