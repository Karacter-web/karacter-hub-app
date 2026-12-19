import type { VercelRequest, VercelResponse } from '@vercel/node'

export type AuthenticatedUser = {
  id: string
  email?: string
}

export class AuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthError'
  }
}

export async function verifyRequest(
  req: VercelRequest,
  supabaseUrl: string,
  supabaseAnonKey: string,
): Promise<AuthenticatedUser> {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    throw new AuthError('Missing or invalid Authorization header')
  }

  const token = authHeader.slice('Bearer '.length)

  const { createClient } = await import('@supabase/supabase-js')
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  })

  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data.user) {
    throw new AuthError('Invalid or expired token')
  }

  return {
    id: data.user.id,
    email: data.user.email,
  }
}

export function sendError(res: VercelResponse, error: unknown, status = 500) {
  const message = error instanceof Error ? error.message : 'Internal server error'
  const isAuthError = error instanceof AuthError
  res.status(isAuthError ? 401 : status).json({ error: message })
}
