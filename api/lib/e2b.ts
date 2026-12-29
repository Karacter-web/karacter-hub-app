import type { Sandbox } from 'e2b'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requireUsage } from './usage'

type E2BModule = typeof import('e2b')

let e2bModulePromise: Promise<E2BModule> | undefined
let supabasePromise: Promise<SupabaseClient> | undefined

async function getE2B(): Promise<E2BModule> {
  e2bModulePromise ??= import('e2b') as Promise<E2BModule>
  return e2bModulePromise
}

async function getSupabase(): Promise<SupabaseClient> {
  supabasePromise ??= (async () => {
    const url = process.env.SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !serviceKey) {
      throw new Error('Supabase service configuration is missing')
    }
    return createClient(url, serviceKey, { auth: { persistSession: false } })
  })()
  return supabasePromise
}

export type SandboxInfo = {
  sandboxId: string
  userId: string
  projectId: string
  createdAt: number
  lastAccessedAt: number
  meteredAt: number
  status: 'running' | 'stopped'
}

const sandboxRegistry = new Map<string, SandboxInfo>()

const IDLE_TIMEOUT_MS = 10 * 60 * 1000
const MAX_LIFETIME_MS = 60 * 60 * 1000

function registryKey(userId: string, projectId: string): string {
  return `${userId}:${projectId}`
}

function expirationTime(info: SandboxInfo): number {
  return Math.min(
    info.createdAt + MAX_LIFETIME_MS,
    info.lastAccessedAt + IDLE_TIMEOUT_MS,
  )
}

async function meterSandbox(
  info: SandboxInfo,
  endAt: number,
  final: boolean,
): Promise<void> {
  const end = Math.min(endAt, info.createdAt + MAX_LIFETIME_MS)
  const elapsedMs = end - info.meteredAt
  if (elapsedMs <= 0) return

  const seconds = final ? Math.ceil(elapsedMs / 1000) : Math.floor(elapsedMs / 1000)
  if (seconds === 0) return

  await requireUsage(await getSupabase(), info.userId, 0, seconds)
  info.meteredAt = final ? end : info.meteredAt + seconds * 1000
}

async function destroySandbox(info: SandboxInfo): Promise<void> {
  const apiKey = process.env.E2B_API_KEY
  if (apiKey) {
    try {
      const { Sandbox: E2BSandbox } = await getE2B()
      const sandbox = await E2BSandbox.connect(info.sandboxId, { apiKey })
      await sandbox.kill()
    } catch (error) {
      void error
    }
  }
  sandboxRegistry.delete(registryKey(info.userId, info.projectId))
}

export async function createSandbox(
  userId: string,
  projectId: string,
): Promise<SandboxInfo> {
  const existing = await getSandbox(userId, projectId)
  if (existing) return existing

  const apiKey = process.env.E2B_API_KEY
  if (!apiKey) {
    throw new Error('E2B_API_KEY is not configured')
  }

  const { Sandbox: E2BSandbox } = await getE2B()
  const sandbox = await E2BSandbox.create({
    apiKey,
    timeoutMs: MAX_LIFETIME_MS,
  })
  const createdAt = Date.now()

  try {
    await requireUsage(await getSupabase(), userId, 0, 1)
  } catch (error) {
    try {
      await sandbox.kill()
    } catch (error) {
      void error
    }
    throw error
  }

  const info: SandboxInfo = {
    sandboxId: sandbox.sandboxId,
    userId,
    projectId,
    createdAt,
    lastAccessedAt: createdAt,
    meteredAt: createdAt + 1000,
    status: 'running',
  }
  sandboxRegistry.set(registryKey(userId, projectId), info)
  return info
}

export async function getSandbox(
  userId: string,
  projectId: string,
  touch = true,
): Promise<SandboxInfo | null> {
  const key = registryKey(userId, projectId)
  const info = sandboxRegistry.get(key)
  if (!info) return null

  const now = Date.now()
  const expiresAt = expirationTime(info)
  const expired = now >= expiresAt

  try {
    await meterSandbox(info, expired ? expiresAt : now, expired)
  } catch (error) {
    await destroySandbox(info)
    throw error
  }

  if (expired) {
    await destroySandbox(info)
    return null
  }

  if (touch) info.lastAccessedAt = now
  return info
}

export async function killSandbox(
  userId: string,
  projectId: string,
  options: { meter?: boolean } = {},
): Promise<void> {
  const info = sandboxRegistry.get(registryKey(userId, projectId))
  if (!info) return

  let meteringError: unknown
  if (options.meter !== false) {
    try {
      await meterSandbox(info, Date.now(), true)
    } catch (error) {
      meteringError = error
    }
  }

  await destroySandbox(info)
  if (meteringError) throw meteringError
}

export async function getSandboxHandle(
  userId: string,
  projectId: string,
): Promise<Sandbox> {
  const info = await getSandbox(userId, projectId)
  if (!info) {
    throw new Error('Sandbox not found or expired')
  }

  const apiKey = process.env.E2B_API_KEY
  if (!apiKey) {
    throw new Error('E2B_API_KEY is not configured')
  }

  const { Sandbox: E2BSandbox } = await getE2B()
  return E2BSandbox.connect(info.sandboxId, { apiKey })
}

export async function getSandboxStatus(
  userId: string,
  projectId: string,
): Promise<SandboxInfo | null> {
  return getSandbox(userId, projectId, false)
}
