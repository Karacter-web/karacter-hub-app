import type { ReactNode } from 'react'
import AuthScreen from '@/components/AuthScreen'
import { useAuth } from './use-auth'

export default function RequireAuth({
  children,
  fallback = <AuthScreen />,
}: {
  children: ReactNode
  fallback?: ReactNode
}) {
  const { session, loading } = useAuth()
  if (loading) return <main className="startup-loading" aria-label="Checking session" />
  return session ? children : fallback
}
