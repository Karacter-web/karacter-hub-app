import type { Sandbox } from 'e2b'

type E2BModule = typeof import('e2b')

let e2bModulePromise: Promise<E2BModule> | undefined

async function getE2B(): Promise<E2BModule> {
  e2bModulePromise ??= import('e2b') as Promise<E2BModule>
  return e2bModulePromise
}

export type SandboxInfo = {
  sandboxId: string
  userId: string
  projectId: string
  createdAt: number
  lastAccessedAt: number
  status: 'running' | 'stopped'
}

const sandboxRegistry = new Map<string, SandboxInfo>()

const IDLE_TIMEOUT_MS = 10 * 60 * 1000
const MAX_LIFETIME_MS = 60 * 60 * 1000

export async function createSandbox(
  userId: string,
  projectId: string,
): Promise<SandboxInfo> {
  const apiKey = process.env.E2B_API_KEY
  if (!apiKey) {
    throw new Error('E2B_API_KEY is not configured')
  }

  const registryKey = `${userId}:${projectId}`
  const existing = sandboxRegistry.get(registryKey)
  if (existing && existing.status === 'running') {
    const age = Date.now() - existing.lastAccessedAt
    if (age < IDLE_TIMEOUT_MS) {
      existing.lastAccessedAt = Date.now()
      return existing
    }
  }

  const { Sandbox: E2BSandbox } = await getE2B()
  const sandbox = await E2BSandbox.create({
    apiKey,
    timeoutMs: MAX_LIFETIME_MS,
  })

  const info: SandboxInfo = {
    sandboxId: sandbox.sandboxId,
    userId,
    projectId,
    createdAt: Date.now(),
    lastAccessedAt: Date.now(),
    status: 'running',
  }
  sandboxRegistry.set(registryKey, info)
  return info
}

export async function getSandbox(
  userId: string,
  projectId: string,
): Promise<SandboxInfo | null> {
  const registryKey = `${userId}:${projectId}`
  const info = sandboxRegistry.get(registryKey)
  if (!info) return null

  const idleAge = Date.now() - info.lastAccessedAt
  const lifetime = Date.now() - info.createdAt
  if (idleAge >= IDLE_TIMEOUT_MS || lifetime >= MAX_LIFETIME_MS) {
    await killSandbox(userId, projectId)
    return null
  }

  info.lastAccessedAt = Date.now()
  return info
}

export async function killSandbox(
  userId: string,
  projectId: string,
): Promise<void> {
  const registryKey = `${userId}:${projectId}`
  const info = sandboxRegistry.get(registryKey)
  if (!info) return

  const apiKey = process.env.E2B_API_KEY
  if (apiKey) {
    try {
      const { Sandbox: E2BSandbox } = await getE2B()
      const sandbox = await E2BSandbox.connect(info.sandboxId, { apiKey })
      await sandbox.kill()
    } catch {
      // Sandbox may already be dead
    }
  }
  sandboxRegistry.delete(registryKey)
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

export function getSandboxStatus(
  userId: string,
  projectId: string,
): SandboxInfo | null {
  const registryKey = `${userId}:${projectId}`
  const info = sandboxRegistry.get(registryKey)
  if (!info) return null

  const idleAge = Date.now() - info.lastAccessedAt
  const lifetime = Date.now() - info.createdAt
  if (idleAge >= IDLE_TIMEOUT_MS || lifetime >= MAX_LIFETIME_MS) {
    void killSandbox(userId, projectId)
    return null
  }

  return info
}
