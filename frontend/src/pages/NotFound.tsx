import { Link } from 'react-router-dom'
import { Compass, Home } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { LogoMark } from '../components/ui/Logo'

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <Card className="w-full max-w-md text-center" glow="cyan">
        <LogoMark className="mx-auto" />
        <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.3em] text-slate-500">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">Route not found</h1>
        <p className="mt-2 text-sm text-slate-400">
          This page does not exist. It may have been moved, or the link may be malformed.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Link to="/">
            <Button size="sm" icon={<Home className="h-4 w-4" />}>
              Console
            </Button>
          </Link>
          <Link to="/jobs">
            <Button variant="secondary" size="sm" icon={<Compass className="h-4 w-4" />}>
              Browse jobs
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  )
}
