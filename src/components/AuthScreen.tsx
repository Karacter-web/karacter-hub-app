import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useAuth } from '../lib/auth'
import { readableAuthError } from '../lib/auth/provider'

type AuthMode = 'sign-in' | 'sign-up'

export default function AuthScreen() {
  const { isConfigured, initializationError, signInWithPassword, signUpWithPassword, signInWithOAuth } = useAuth()
  const [mode, setMode] = useState<AuthMode>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = mode === 'sign-in'
        ? await signInWithPassword(email, password)
        : await signUpWithPassword(email, password)
      if (result.error) {
        setError(result.error.message)
      } else if (mode === 'sign-up' && !result.session) {
        setNotice('Check your email for a confirmation link to finish creating your account.')
      }
    } catch (actionError) {
      setError(readableAuthError(actionError).message)
    } finally {
      setBusy(false)
    }
  }

  async function continueWithGitHub() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await signInWithOAuth('github')
      if (result.error) setError(result.error.message)
    } catch (actionError) {
      setError(readableAuthError(actionError).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-screen-card" aria-labelledby="auth-screen-title">
        <div className="auth-screen-brand">
          <img className="brand-mark brand-logo" src="/favicon.png" alt="" aria-hidden="true" />
          <span>karacter<span className="wordmark-muted">hub</span></span>
        </div>
        <h1 id="auth-screen-title">{mode === 'sign-in' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="auth-screen-description">
          Sign in to open your projects, editor, and terminal. Your files stay on this device.
        </p>

        {!isConfigured && (
          <p className="auth-not-configured" role="status">
            Authentication is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sign-in.
          </p>
        )}
        {initializationError && <p className="auth-error" role="alert">{initializationError}</p>}

        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <label className="project-dialog-label" htmlFor="auth-screen-email">Email</label>
          <input
            autoComplete="email"
            className="project-dialog-input"
            disabled={!isConfigured || busy}
            id="auth-screen-email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
          <label className="project-dialog-label" htmlFor="auth-screen-password">Password</label>
          <input
            autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            className="project-dialog-input"
            disabled={!isConfigured || busy}
            id="auth-screen-password"
            minLength={6}
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
          {error && <p className="auth-error" role="alert">{error}</p>}
          {notice && <p className="auth-notice" role="status">{notice}</p>}
          <Button className="auth-submit" disabled={!isConfigured || busy} type="submit">
            {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        <Button
          className="auth-github"
          disabled={!isConfigured || busy}
          onClick={() => void continueWithGitHub()}
          type="button"
          variant="secondary"
        >
          <svg
            aria-hidden="true"
            className="github-mark"
            fill="currentColor"
            viewBox="0 0 24 24"
          >
            <path d="M12 .7A11.3 11.3 0 0 0 8.43 22.72c.57.1.78-.24.78-.54v-2.09c-3.18.69-3.85-1.35-3.85-1.35-.52-1.32-1.27-1.67-1.27-1.67-1.04-.71.08-.7.08-.7 1.15.08 1.75 1.18 1.75 1.18 1.02 1.74 2.67 1.24 3.32.95.1-.74.4-1.24.72-1.52-2.54-.29-5.21-1.27-5.21-5.65 0-1.25.44-2.27 1.18-3.07-.12-.29-.51-1.45.11-3.03 0 0 .96-.31 3.14 1.17A10.9 10.9 0 0 1 12 6.04c.97 0 1.94.13 2.84.38 2.18-1.48 3.14-1.17 3.14-1.17.63 1.58.23 2.74.12 3.03.73.8 1.17 1.82 1.17 3.07 0 4.39-2.68 5.36-5.23 5.65.41.35.78 1.05.78 2.12v3.06c0 .3.21.65.79.54A11.3 11.3 0 0 0 12 .7Z" />
          </svg>
          <span>{busy ? 'Connecting…' : 'Continue with GitHub'}</span>
        </Button>
        <p className="auth-mode-switch">
          {mode === 'sign-in' ? 'New to Karacter Hub?' : 'Already have an account?'}{' '}
          <button
            disabled={!isConfigured || busy}
            onClick={() => {
              setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in')
              setError('')
              setNotice('')
            }}
            type="button"
          >
            {mode === 'sign-in' ? 'Sign up' : 'Sign in'}
          </button>
        </p>
        <p className="auth-screen-offline">A cached session keeps working offline.</p>
      </section>
    </main>
  )
}
