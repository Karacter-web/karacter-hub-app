import type { AuthSession } from '../auth'

export type SandboxStatus = {
  sandboxId?: string
  status: 'running' | 'stopped'
  createdAt?: number
  lastAccessedAt?: number
}

export type ExecEvent =
  | { type: 'stdout'; text: string }
  | { type: 'stderr'; text: string }
  | { type: 'exit'; code: number }
  | { type: 'error'; message: string }

function getAccessToken(session: AuthSession | null): string | null {
  return session?.access_token ?? null
}

async function apiFetch(
  session: AuthSession | null,
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const token = getAccessToken(session)
  if (!token) {
    throw new Error('Not signed in. Cloud execution requires authentication.')
  }

  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${token}`)
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  return fetch(url, { ...options, headers })
}

export async function createOrResumeSandbox(
  session: AuthSession | null,
  project: string,
): Promise<SandboxStatus> {
  const res = await apiFetch(session, `/api/sandbox?project=${encodeURIComponent(project)}`, {
    method: 'POST',
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? 'Failed to create sandbox')
  }
  return res.json()
}

export async function getSandboxStatus(
  session: AuthSession | null,
  project: string,
): Promise<SandboxStatus> {
  const res = await apiFetch(session, `/api/sandbox?project=${encodeURIComponent(project)}`, {
    method: 'GET',
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? 'Failed to get sandbox status')
  }
  return res.json()
}

export async function killSandbox(
  session: AuthSession | null,
  project: string,
): Promise<void> {
  const res = await apiFetch(session, `/api/sandbox?project=${encodeURIComponent(project)}`, {
    method: 'DELETE',
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? 'Failed to kill sandbox')
  }
}

export async function* streamExec(
  session: AuthSession | null,
  project: string,
  command: string,
  cwd: string,
): AsyncGenerator<ExecEvent> {
  const res = await apiFetch(session, `/api/exec?project=${encodeURIComponent(project)}`, {
    method: 'POST',
    body: JSON.stringify({ command, cwd }),
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? 'Execution failed')
  }

  if (!res.body) {
    throw new Error('No response body')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let currentEvent = 'message'

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (line.startsWith('event: ')) {
        currentEvent = line.slice(7).trim()
      } else if (line.startsWith('data: ')) {
        const data = JSON.parse(line.slice(6))
        if (currentEvent === 'stdout') {
          yield { type: 'stdout', text: data.text }
        } else if (currentEvent === 'stderr') {
          yield { type: 'stderr', text: data.text }
        } else if (currentEvent === 'exit') {
          yield { type: 'exit', code: data.code }
        } else if (currentEvent === 'error') {
          yield { type: 'error', message: data.message }
        }
        currentEvent = 'message'
      }
    }
  }
}

export async function pushFiles(
  session: AuthSession | null,
  project: string,
  files: Array<{ path: string; contents: string }>,
): Promise<void> {
  const res = await apiFetch(session, `/api/files?project=${encodeURIComponent(project)}`, {
    method: 'POST',
    body: JSON.stringify({ files }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? 'Failed to sync files')
  }
}

export async function pullFile(
  session: AuthSession | null,
  project: string,
  path: string,
): Promise<string> {
  const res = await apiFetch(
    session,
    `/api/files?project=${encodeURIComponent(project)}&path=${encodeURIComponent(path)}`,
    { method: 'GET' },
  )
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? 'Failed to pull file')
  }
  const body = await res.json()
  return body.contents
}
