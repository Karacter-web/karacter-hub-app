import type { VercelRequest, VercelResponse } from '@vercel/node'
import { verifyRequest, sendError } from '../lib/auth'
import { getSandboxHandle } from '../lib/e2b'

const PROJECT_ROOT = '/home/user/project'

function resolveSandboxPath(projectPath: string): string {
  const normalized = projectPath.replaceAll('\\', '/')
  const segments = normalized.split('/').filter(Boolean)
  if (segments.some((s) => s === '..' || s === '.')) {
    throw new Error('Path contains invalid segments')
  }
  return `${PROJECT_ROOT}/${segments.join('/')}`
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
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

    if (req.method === 'POST') {
      const { files } = req.body as { files: Array<{ path: string; contents: string }> }
      if (!Array.isArray(files)) {
        return res.status(400).json({ error: 'files array is required' })
      }

      for (const file of files) {
        const sandboxPath = resolveSandboxPath(file.path)
        await sandbox.files.write(sandboxPath, file.contents)
      }

      return res.status(200).json({ synced: files.length })
    }

    if (req.method === 'GET') {
      const path = (req.query.path as string) || ''
      const sandboxPath = resolveSandboxPath(path)
      const contents = await sandbox.files.read(sandboxPath)
      return res.status(200).json({ path, contents })
    }

    res.setHeader('Allow', ['GET', 'POST'])
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    sendError(res, error)
  }
}
