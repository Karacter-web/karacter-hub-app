import type { VercelRequest, VercelResponse } from '@vercel/node'
import { verifyRequest, sendError } from '../lib/auth'
import { getSandboxHandle } from '../lib/e2b'
import { createClient } from '@supabase/supabase-js'
import { requireUsage } from '../lib/usage'
import { startBackgroundProcess } from '../lib/processes'

const COMMAND_TIMEOUT_MS = 30_000
const MAX_OUTPUT_BYTES = 64 * 1024

export const config = {
  api: {
    responseLimit: false,
  },
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST'])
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
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    })

    const projectId = req.query.project as string
    if (!projectId) {
      return res.status(400).json({ error: 'project query parameter is required' })
    }

    const { command, cwd, background } = req.body as {
      command: string
      cwd?: string
      background?: boolean
    }
    if (!command || typeof command !== 'string') {
      return res.status(400).json({ error: 'command is required' })
    }
    if (background !== undefined && typeof background !== 'boolean') {
      return res.status(400).json({ error: 'background must be a boolean' })
    }

    const sandbox = await getSandboxHandle(user.id, projectId)
    const workdir = cwd && cwd.startsWith('/') ? `/home/user/project${cwd}` : '/home/user/project'

    if (background) {
      const processRecord = await startBackgroundProcess(
        sandbox,
        command,
        workdir,
        () => requireUsage(supabase, user.id, 1, 0),
      )
      return res.status(202).json({ pid: processRecord.pid, status: processRecord.status })
    }

    await requireUsage(supabase, user.id, 1, 0)

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })

    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }

    let outputSize = 0
    let outputLimitReached = false
    const appendOutput = (stream: 'stdout' | 'stderr', text: string): void => {
      if (outputLimitReached) return
      outputSize += text.length
      if (outputSize > MAX_OUTPUT_BYTES) {
        outputLimitReached = true
        send('error', { message: 'Output size limit exceeded' })
        return
      }
      send(stream, { text })
    }

    try {
      const result = await sandbox.commands.run(command, {
        cwd: workdir,
        timeoutMs: COMMAND_TIMEOUT_MS,
        retainOutput: false,
        onStdout: (data: string) => appendOutput('stdout', data),
        onStderr: (data: string) => appendOutput('stderr', data),
      })

      if (!outputLimitReached) {
        send('exit', { code: result.exitCode })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Command failed'
      send('error', { message })
    } finally {
      res.end()
    }
  } catch (error) {
    if (!res.headersSent) {
      sendError(res, error)
    } else {
      const message = error instanceof Error ? error.message : 'Unknown error'
      res.write(`event: error\ndata: ${JSON.stringify({ message })}\n\n`)
      res.end()
    }
  }
}
