import type { VercelRequest, VercelResponse } from '@vercel/node'
import { verifyRequest, sendError } from '../lib/auth'
import { createSandbox, getSandboxStatus, killSandbox } from '../lib/e2b'
import { createClient } from '@supabase/supabase-js'
import { checkDailyLimits } from '../lib/usage'

export default async function handler(req: VercelRequest, res: VercelResponse) {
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

    if (req.method === 'POST') {
      const limits = await checkDailyLimits(supabase, user.id)
      if (!limits.allowed) {
        return res.status(429).json({ error: limits.reason })
      }

      const sandbox = await createSandbox(user.id, projectId)
      return res.status(200).json({
        sandboxId: sandbox.sandboxId,
        status: sandbox.status,
        createdAt: sandbox.createdAt,
      })
    }

    if (req.method === 'GET') {
      const status = getSandboxStatus(user.id, projectId)
      if (!status) {
        return res.status(200).json({ status: 'stopped' })
      }
      return res.status(200).json({
        sandboxId: status.sandboxId,
        status: status.status,
        createdAt: status.createdAt,
        lastAccessedAt: status.lastAccessedAt,
      })
    }

    if (req.method === 'DELETE') {
      await killSandbox(user.id, projectId)
      return res.status(200).json({ status: 'stopped' })
    }

    res.setHeader('Allow', ['POST', 'GET', 'DELETE'])
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    sendError(res, error)
  }
}
