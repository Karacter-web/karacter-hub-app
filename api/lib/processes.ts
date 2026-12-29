import type { CommandHandle, Sandbox } from 'e2b'
import { ProcessLimitError } from './errors'

export const MAX_RUNNING_PROCESSES = 3

const MAX_LOG_CHARACTERS = 64 * 1024

export type ProcessStatus = 'running' | 'exited' | 'killed' | 'error'

export type ProcessLogEntry = {
  stream: 'stdout' | 'stderr'
  text: string
}

export type ProcessEvent =
  | { type: 'stdout' | 'stderr'; text: string }
  | { type: 'exit'; code: number | null; error?: string }

export type ProcessRecord = {
  pid: number
  command: string
  cwd: string
  createdAt: number
  status: ProcessStatus
  exitCode: number | null
  error?: string
  logs: ProcessLogEntry[]
  logCharacters: number
  listeners: Set<(event: ProcessEvent) => void>
  handle?: CommandHandle<undefined>
}

export type ProcessDescriptor = {
  pid: number
  command: string
  cwd?: string
  createdAt?: number
  status: ProcessStatus
  exitCode: number | null
  error?: string
}

const registries = new Map<string, Map<number, ProcessRecord>>()
const startQueues = new Map<string, Promise<void>>()

function getRegistry(sandboxId: string, create = false): Map<number, ProcessRecord> | undefined {
  let registry = registries.get(sandboxId)
  if (!registry && create) {
    registry = new Map<number, ProcessRecord>()
    registries.set(sandboxId, registry)
  }
  return registry
}

export function getProcessRecord(sandboxId: string, pid: number): ProcessRecord | undefined {
  return getRegistry(sandboxId)?.get(pid)
}

export function subscribeToProcess(
  record: ProcessRecord,
  listener: (event: ProcessEvent) => void,
): () => void {
  record.listeners.add(listener)
  return () => {
    record.listeners.delete(listener)
  }
}

function appendProcessLog(
  record: ProcessRecord,
  stream: 'stdout' | 'stderr',
  text: string,
): void {
  if (record.status !== 'running' || !text) return

  const entry: ProcessLogEntry = { stream, text }
  record.logs.push(entry)
  record.logCharacters += text.length

  while (record.logCharacters > MAX_LOG_CHARACTERS && record.logs.length > 1) {
    const removed = record.logs.shift()
    if (removed) record.logCharacters -= removed.text.length
  }

  if (record.logCharacters > MAX_LOG_CHARACTERS && record.logs.length === 1) {
    const only = record.logs[0]
    if (only) {
      record.logs[0] = { stream, text: only.text.slice(only.text.length - MAX_LOG_CHARACTERS) }
      record.logCharacters = MAX_LOG_CHARACTERS
    }
  }

  for (const listener of [...record.listeners]) {
    listener({ type: stream, text })
  }
}

function finishProcess(
  record: ProcessRecord,
  status: Exclude<ProcessStatus, 'running'>,
  exitCode: number | null,
  error?: string,
): void {
  if (record.status !== 'running') return
  record.status = status
  record.exitCode = exitCode
  record.error = error

  for (const listener of [...record.listeners]) {
    listener({ type: 'exit', code: exitCode, error })
  }
}

function descriptor(record: ProcessRecord): ProcessDescriptor {
  return {
    pid: record.pid,
    command: record.command,
    cwd: record.cwd,
    createdAt: record.createdAt,
    status: record.status,
    exitCode: record.exitCode,
    error: record.error,
  }
}

export async function listProcesses(
  sandbox: Sandbox,
  sandboxId: string,
): Promise<ProcessDescriptor[]> {
  const registered = getRegistry(sandboxId)
  const remote = await sandbox.commands.list()
  const descriptors = registered ? [...registered.values()].map(descriptor) : []
  const known = new Set(descriptors.map((process) => process.pid))

  for (const process of remote) {
    if (known.has(process.pid)) continue
    descriptors.push({
      pid: process.pid,
      command: process.cmd,
      cwd: process.cwd,
      status: 'running',
      exitCode: null,
    })
  }

  return descriptors.sort((a, b) => a.pid - b.pid)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Process failed.'
}

function exitCodeFromError(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'exitCode' in error) {
    const code = (error as { exitCode?: unknown }).exitCode
    if (typeof code === 'number') return code
  }
  return null
}

async function withStartLock<T>(
  sandboxId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = startQueues.get(sandboxId) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = previous.then(() => current)
  startQueues.set(sandboxId, tail)
  await previous

  try {
    return await operation()
  } finally {
    release()
    if (startQueues.get(sandboxId) === tail) startQueues.delete(sandboxId)
  }
}

export async function startBackgroundProcess(
  sandbox: Sandbox,
  command: string,
  cwd: string,
  beforeStart?: () => void | Promise<void>,
): Promise<ProcessRecord> {
  return withStartLock(sandbox.sandboxId, async () => {
    const running = await sandbox.commands.list()
    if (running.length >= MAX_RUNNING_PROCESSES) {
      throw new ProcessLimitError(`A sandbox can run at most ${MAX_RUNNING_PROCESSES} processes.`)
    }

    await beforeStart?.()

    const record: ProcessRecord = {
      pid: 0,
      command,
      cwd,
      createdAt: Date.now(),
      status: 'running',
      exitCode: null,
      logs: [],
      logCharacters: 0,
      listeners: new Set(),
    }

    const handle = await sandbox.commands.run(command, {
      background: true,
      cwd,
      retainOutput: false,
      onStdout: (data: string) => appendProcessLog(record, 'stdout', data),
      onStderr: (data: string) => appendProcessLog(record, 'stderr', data),
    })

    record.pid = handle.pid
    record.handle = handle
    getRegistry(sandbox.sandboxId, true)?.set(handle.pid, record)

    void handle.wait().then(
      (result) => finishProcess(record, 'exited', result.exitCode),
      (error: unknown) => {
        finishProcess(record, 'error', exitCodeFromError(error), errorMessage(error))
      },
    )

    return record
  })
}

export async function killProcess(
  sandbox: Sandbox,
  sandboxId: string,
  pid: number,
): Promise<boolean> {
  const record = getProcessRecord(sandboxId, pid)
  let known = record?.status === 'running'

  if (!known) {
    const running = await sandbox.commands.list()
    known = running.some((process) => process.pid === pid)
  }
  if (!known) return false

  const killed = await sandbox.commands.kill(pid)
  if (killed && record) finishProcess(record, 'killed', null)
  return killed
}
