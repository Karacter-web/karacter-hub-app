import type { VercelRequest, VercelResponse } from '@vercel/node'
import { verifyRequest, sendError } from '../lib/auth'
import { getSandboxHandle } from '../lib/e2b'
import { killProcess, listProcesses } from '../lib/processes'

function parsePid(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const pid = Number(value)
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'DELETE') {
    res.setHeader('Allow', ['GET', 'DELETE'])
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

    const sandbox = await getSandboxHandle(user.id, projectId)

    if (req.method === 'GET') {
      const processes = await listProcesses(sandbox, sandbox.sandboxId)
      return res.status(200).json({ processes })
    }

    const pid = parsePid(req.query.pid)
    if (!pid) {
      return res.status(400).json({ error: 'A valid pid query parameter is required' })
    }

    const killed = await killProcess(sandbox, sandbox.sandboxId, pid)
    if (!killed) {
      return res.status(404).json({ error: 'Process not found' })
    }
    return res.status(200).json({ pid, killed: true })
  } catch (error) {
    sendError(res, error)
  }
}
