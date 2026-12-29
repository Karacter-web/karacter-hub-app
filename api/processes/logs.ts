import type { VercelRequest, VercelResponse } from '@vercel/node'
import type { CommandHandle, Sandbox } from 'e2b'
import { verifyRequest, sendError } from '../lib/auth'
import { getSandboxHandle } from '../lib/e2b'
import { getProcessRecord, subscribeToProcess } from '../lib/processes'
import type { ProcessEvent, ProcessRecord } from '../lib/processes'

export const config = {
  api: {
    responseLimit: false,
  },
}

function parsePid(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const pid = Number(value)
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null
}

function startStream(res: VercelResponse): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
}

function sender(res: VercelResponse): (event: string, data: unknown) => void {
  return (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Process log stream failed.'
}

function exitCodeFromError(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'exitCode' in error) {
    const code = (error as { exitCode?: unknown }).exitCode
    if (typeof code === 'number') return code
  }
  return null
}

function streamRegisteredProcess(res: VercelResponse, record: ProcessRecord): void {
  const send = sender(res)
  const pending: ProcessEvent[] = []
  let replaying = true
  let closed = false
  let unsubscribe = () => {}

  const cleanup = () => {
    if (closed) return
    closed = true
    unsubscribe()
    if (!res.writableEnded && !res.destroyed) res.end()
  }

  const sendEvent = (event: ProcessEvent) => {
    if (closed) return
    if (event.type === 'exit') {
      send('exit', { code: event.code, error: event.error })
      cleanup()
      return
    }
    send(event.type, { text: event.text })
  }

  unsubscribe = subscribeToProcess(record, (event) => {
    if (replaying) pending.push(event)
    else sendEvent(event)
  })
  res.on('close', cleanup)

  for (const entry of record.logs) {
    if (closed) return
    send(entry.stream, { text: entry.text })
  }

  replaying = false
  for (const event of pending.splice(0)) {
    if (closed) break
    sendEvent(event)
  }

  if (!closed && record.status !== 'running') {
    sendEvent({ type: 'exit', code: record.exitCode, error: record.error })
  }
}

async function streamRemoteProcess(
  res: VercelResponse,
  sandbox: Sandbox,
  pid: number,
): Promise<void> {
  const send = sender(res)
  let handle: CommandHandle<undefined> | undefined
  let closed = false

  const cleanup = () => {
    closed = true
    if (handle) void handle.disconnect().catch(() => undefined)
  }
  res.on('close', cleanup)

  try {
    const connected = await sandbox.commands.connect(pid, {
      retainOutput: false,
      onStdout: (data: string) => {
        if (!closed) send('stdout', { text: data })
      },
      onStderr: (data: string) => {
        if (!closed) send('stderr', { text: data })
      },
    })
    handle = connected

    const result = await connected.wait()
    if (!closed) send('exit', { code: result.exitCode })
  } catch (error) {
    if (closed || res.writableEnded || res.destroyed) return
    const exitCode = exitCodeFromError(error)
    if (exitCode === null) send('error', { message: errorMessage(error) })
    else send('exit', { code: exitCode, error: errorMessage(error) })
  } finally {
    if (handle) void handle.disconnect().catch(() => undefined)
    if (!closed && !res.writableEnded && !res.destroyed) res.end()
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET'])
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const supabaseUrl = process.env.SUPABASE_URL
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return res.status(500).json({ error: 'Server configuration error' })
  }

  try {
    const user = await verifyRequest(req, supabaseUrl, supabaseAnonKey)
    const projectId = req.query.project as string
    if (!projectId) {
      return res.status(400).json({ error: 'project query parameter is required' })
    }

    const pid = parsePid(req.query.pid)
    if (!pid) {
      return res.status(400).json({ error: 'A valid pid query parameter is required' })
    }

    const sandbox = await getSandboxHandle(user.id, projectId)
    const record = getProcessRecord(sandbox.sandboxId, pid)

    if (record) {
      startStream(res)
      streamRegisteredProcess(res, record)
      return
    }

    const running = await sandbox.commands.list()
    if (!running.some((process) => process.pid === pid)) {
      return res.status(404).json({ error: 'Process not found' })
    }

    startStream(res)
    await streamRemoteProcess(res, sandbox, pid)
  } catch (error) {
    if (!res.headersSent) sendError(res, error)
    else if (!res.writableEnded) res.end()
  }
}
