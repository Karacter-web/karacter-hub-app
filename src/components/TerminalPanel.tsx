import { useEffect, useRef, useState } from 'react'
import type { Terminal as XTerm } from '@xterm/xterm'
import { commandRegistry, createShellFileSystem, executeCommand, resolvePath } from '../lib/shell'
import type { ShellContext } from '../lib/shell'
import { useAuth } from '../lib/auth'
import {
  createOrResumeSandbox,
  getSandboxStatus,
  killSandbox,
  streamExec,
  pushFiles,
} from '../lib/cloud'
import type { SandboxStatus } from '../lib/cloud'
import { listDir, readFile } from '../lib/fs'

type TerminalPanelProps = {
  project: string
}

type ExecutionMode = 'local' | 'cloud'

function normalizeTerminalOutput(text: string): string {
  return text.replace(/\r?\n/g, '\r\n')
}

async function collectProjectFiles(project: string): Promise<Array<{ path: string; contents: string }>> {
  const files: Array<{ path: string; contents: string }> = []

  async function walk(dir: string, prefix: string) {
    const entries = await listDir(dir)
    for (const entry of entries) {
      const entryPath = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.kind === 'directory') {
        await walk(entry.path, entryPath)
      } else {
        const contents = await readFile(entry.path)
        files.push({ path: entryPath, contents })
      }
    }
  }

  await walk(project, '')
  return files
}

export default function TerminalPanel({ project }: TerminalPanelProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XTerm | null>(null)
  const contextRef = useRef<ShellContext | null>(null)
  const inputRef = useRef('')
  const inputCursorRef = useRef(0)
  const historyRef = useRef<string[]>([])
  const historyIndexRef = useRef(0)
  const processingRef = useRef(false)
  const inputHandlerRef = useRef<(data: string) => void>(() => {})
  const modeRef = useRef<ExecutionMode>('local')
  const sandboxStatusRef = useRef<SandboxStatus | null>(null)
  const [ctrlActive, setCtrlActive] = useState(false)
  const [mode, setMode] = useState<ExecutionMode>('local')
  const [sandboxStatus, setSandboxStatus] = useState<SandboxStatus | null>(null)
  const [cloudError, setCloudError] = useState('')
  const { session, user, isConfigured } = useAuth()

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    sandboxStatusRef.current = sandboxStatus
  }, [sandboxStatus])

  useEffect(() => {
    let cancelled = false
    let terminal: XTerm | undefined
    let resizeObserver: ResizeObserver | undefined
    let dataSubscription: { dispose(): void } | undefined

    async function initialize() {
      try {
        const [{ Terminal }, { FitAddon }] = await Promise.all([
          import('@xterm/xterm'),
          import('@xterm/addon-fit'),
          import('@xterm/xterm/css/xterm.css'),
        ])
        if (cancelled || !hostRef.current) return

        terminal = new Terminal({
          convertEol: false,
          cursorBlink: true,
          fontFamily: '"Geist Mono", "SFMono-Regular", Consolas, monospace',
          fontSize: 12,
          scrollback: 3000,
          theme: {
            background: '#111215',
            foreground: '#c4c6cf',
            cursor: '#aea4d0',
            selectionBackground: '#554477',
            black: '#151619',
            red: '#f87171',
            green: '#79bf97',
            yellow: '#e8c66d',
            blue: '#72b7e5',
            magenta: '#a78bfa',
            cyan: '#6cc8c2',
            white: '#e8e9ed',
          },
        })
        const fitAddon = new FitAddon()
        terminal.loadAddon(fitAddon)
        terminal.open(hostRef.current)
        fitAddon.fit()
        terminalRef.current = terminal

        const print = (text: string) => terminal?.write(normalizeTerminalOutput(text))
        const context: ShellContext = {
          cwd: '/',
          fs: createShellFileSystem(project),
          stdout: print,
          stderr: (text) => {
            terminal?.write(`\x1b[31m${normalizeTerminalOutput(text)}\x1b[0m`)
          },
          reportConsole: (level, message) => {
            console[level](message)
          },
          history: historyRef.current,
        }
        contextRef.current = context

        const writePrompt = () => {
          const current = contextRef.current
          if (!current) return
          const modeIndicator = modeRef.current === 'cloud' ? '\x1b[38;5;214m[cloud]\x1b[0m ' : ''
          terminal?.write(`${modeIndicator}\x1b[38;5;141m${current.cwd}\x1b[0m \x1b[38;5;114m$\x1b[0m `)
        }

        const redrawInput = () => {
          terminal?.write('\r\x1b[2K')
          writePrompt()
          terminal?.write(inputRef.current)
          const charactersAfterCursor = inputRef.current.length - inputCursorRef.current
          if (charactersAfterCursor > 0) terminal?.write(`\x1b[${charactersAfterCursor}D`)
        }

        async function completeInput() {
          const current = contextRef.current
          if (!current || !terminal) return
          if (modeRef.current === 'cloud') {
            terminal.write('\x07')
            return
          }
          const input = inputRef.current
          const tokenStart = Math.max(input.lastIndexOf(' '), input.lastIndexOf('\t')) + 1
          const token = input.slice(tokenStart)
          if (!input.slice(0, tokenStart).trim()) {
            const matches = [...commandRegistry.keys()].filter((name) => name.startsWith(token))
            if (matches.length === 1) {
              inputRef.current = `${matches[0]} `
              inputCursorRef.current = inputRef.current.length
              redrawInput()
            } else if (matches.length > 1) {
              print(`${matches.join('  ')}\n`)
              writePrompt()
              terminal.write(inputRef.current)
            }
            return
          }

          const slash = token.lastIndexOf('/')
          const directoryText = slash >= 0 ? token.slice(0, slash + 1) : ''
          const leaf = token.slice(slash + 1)
          try {
            const directory = resolvePath(current.cwd, directoryText || '.')
            const entries = await current.fs.listDir(directory)
            const matches = entries.filter((entry) => entry.name.startsWith(leaf))
            if (matches.length === 1) {
              const match = matches[0]
              inputRef.current = `${input.slice(0, tokenStart)}${directoryText}${match.name}${match.kind === 'directory' ? '/' : ' '}`
              inputCursorRef.current = inputRef.current.length
              redrawInput()
            } else if (matches.length > 1) {
              print(`${matches.map((entry) => `${entry.name}${entry.kind === 'directory' ? '/' : ''}`).join('  ')}\n`)
              writePrompt()
              terminal.write(inputRef.current)
            }
          } catch {
            terminal.write('\x07')
          }
        }

        async function submitLocalCommand() {
          const line = inputRef.current
          inputRef.current = ''
          inputCursorRef.current = 0
          terminal?.write('\r\n')
          if (line.trim()) {
            historyRef.current.push(line)
            historyIndexRef.current = historyRef.current.length
            processingRef.current = true
            await executeCommand(line, context)
            processingRef.current = false
          }
          writePrompt()
        }

        async function submitCloudCommand() {
          const line = inputRef.current
          inputRef.current = ''
          inputCursorRef.current = 0
          terminal?.write('\r\n')
          if (!line.trim()) {
            writePrompt()
            return
          }

          if (!user || !session) {
            terminal?.write('\x1b[31mCloud mode requires sign-in.\x1b[0m\r\n')
            writePrompt()
            return
          }

          historyRef.current.push(line)
          historyIndexRef.current = historyRef.current.length
          processingRef.current = true

          try {
            let status = sandboxStatusRef.current
            if (!status || status.status !== 'running') {
              terminal?.write('\x1b[38;5;214mStarting cloud sandbox...\x1b[0m\r\n')
              status = await createOrResumeSandbox(session, project)
              setSandboxStatus(status)
              sandboxStatusRef.current = status

              terminal?.write('\x1b[38;5;214mSyncing project files...\x1b[0m\r\n')
              const files = await collectProjectFiles(project)
              await pushFiles(session, project, files)
            }

            const current = contextRef.current
            const cwd = current?.cwd ?? '/'

            for await (const event of streamExec(session, project, line, cwd)) {
              if (event.type === 'stdout') {
                terminal?.write(normalizeTerminalOutput(event.text))
              } else if (event.type === 'stderr') {
                terminal?.write(`\x1b[31m${normalizeTerminalOutput(event.text)}\x1b[0m`)
              } else if (event.type === 'error') {
                terminal?.write(`\x1b[31mError: ${event.message}\x1b[0m\r\n`)
              } else if (event.type === 'exit') {
                if (event.code !== 0) {
                  terminal?.write(`\x1b[38;5;214m[exit code: ${event.code}]\x1b[0m\r\n`)
                }
              }
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Cloud execution failed'
            terminal?.write(`\x1b[31m${message}\x1b[0m\r\n`)
            setCloudError(message)
          } finally {
            processingRef.current = false
            writePrompt()
          }
        }

        async function submitCommand() {
          if (modeRef.current === 'cloud') {
            await submitCloudCommand()
          } else {
            await submitLocalCommand()
          }
        }

        inputHandlerRef.current = (data) => {
          if (!terminal || processingRef.current) return
          if (data === '\x03') {
            inputRef.current = ''
            inputCursorRef.current = 0
            terminal.write('^C\r\n')
            writePrompt()
          } else if (data === '\r') {
            void submitCommand()
          } else if (data === '\x7f') {
            if (inputCursorRef.current > 0) {
              const cursor = inputCursorRef.current
              inputRef.current = `${inputRef.current.slice(0, cursor - 1)}${inputRef.current.slice(cursor)}`
              inputCursorRef.current -= 1
              redrawInput()
            }
          } else if (data === '\t') {
            void completeInput()
          } else if (data === '\x1b[A' || data === '\x1b[B') {
            const history = historyRef.current
            if (data === '\x1b[A') {
              historyIndexRef.current = Math.max(0, historyIndexRef.current - 1)
            } else {
              historyIndexRef.current = Math.min(history.length, historyIndexRef.current + 1)
            }
            inputRef.current = history[historyIndexRef.current] ?? ''
            inputCursorRef.current = inputRef.current.length
            redrawInput()
          } else if (data === '\x1b[C') {
            if (inputCursorRef.current < inputRef.current.length) {
              inputCursorRef.current += 1
              terminal.write(data)
            }
          } else if (data === '\x1b[D') {
            if (inputCursorRef.current > 0) {
              inputCursorRef.current -= 1
              terminal.write(data)
            }
          } else if (data >= ' ' && !data.startsWith('\x1b')) {
            const cursor = inputCursorRef.current
            inputRef.current = `${inputRef.current.slice(0, cursor)}${data}${inputRef.current.slice(cursor)}`
            inputCursorRef.current += data.length
            redrawInput()
          }
        }

        dataSubscription = terminal.onData((data) => inputHandlerRef.current(data))
        resizeObserver = new ResizeObserver(() => fitAddon.fit())
        resizeObserver.observe(hostRef.current)
        terminal.write('Karacter Hub shell\r\n')
        writePrompt()
      } catch (error) {
        if (!cancelled && hostRef.current) {
          const message = error instanceof Error ? error.message : 'Could not load the terminal.'
          hostRef.current.textContent = message
          hostRef.current.classList.add('terminal-load-error')
        }
      }
    }

    void initialize()
    return () => {
      cancelled = true
      dataSubscription?.dispose()
      resizeObserver?.disconnect()
      terminal?.dispose()
      terminalRef.current = null
      contextRef.current = null
    }
  }, [project, user, session])

  async function handleModeToggle(newMode: ExecutionMode) {
    if (newMode === 'cloud') {
      if (!isConfigured) {
        setCloudError('Authentication is not configured. Add Supabase environment variables.')
        return
      }
      if (!user || !session) {
        setCloudError('Sign in to use cloud execution.')
        return
      }
      if (!navigator.onLine) {
        setCloudError('Cloud mode requires an internet connection.')
        return
      }
      setCloudError('')

      try {
        const status = await getSandboxStatus(session, project)
        setSandboxStatus(status)
        sandboxStatusRef.current = status
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to get sandbox status'
        setCloudError(message)
      }
    } else {
      setCloudError('')
    }
    setMode(newMode)
    modeRef.current = newMode

    if (terminalRef.current && contextRef.current) {
      const terminal = terminalRef.current
      terminal.write('\r\n')
      const modeIndicator = newMode === 'cloud' ? '\x1b[38;5;214m[cloud]\x1b[0m ' : ''
      terminal.write(`${modeIndicator}\x1b[38;5;141m${contextRef.current.cwd}\x1b[0m \x1b[38;5;114m$\x1b[0m `)
      terminal.write(inputRef.current)
    }
  }

  async function handleStopSandbox() {
    if (!session) return
    try {
      await killSandbox(session, project)
      setSandboxStatus({ status: 'stopped' })
      sandboxStatusRef.current = { status: 'stopped' }
      if (terminalRef.current) {
        terminalRef.current.write('\r\n\x1b[38;5;214mSandbox stopped.\x1b[0m\r\n')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to stop sandbox'
      setCloudError(message)
    }
  }

  function focusTerminal() {
    terminalRef.current?.focus()
  }

  function pressQuickKey(key: string) {
    if (key === 'Ctrl') {
      setCtrlActive((active) => !active)
      focusTerminal()
      return
    }

    if (key === '↑') inputHandlerRef.current('\x1b[A')
    else if (key === '↓') inputHandlerRef.current('\x1b[B')
    else if (key === '←') inputHandlerRef.current('\x1b[D')
    else if (key === '→') inputHandlerRef.current('\x1b[C')
    else if (ctrlActive && /^[a-z]$/i.test(key)) {
      const character = key.toLowerCase().charCodeAt(0)
      inputHandlerRef.current(String.fromCharCode(character - 96))
      setCtrlActive(false)
    } else {
      inputHandlerRef.current(key === 'Tab' ? '\t' : key)
      if (ctrlActive) setCtrlActive(false)
    }
    focusTerminal()
  }

  return (
    <div className="terminal-main">
      <div className="terminal-mode-bar">
        <div className="terminal-mode-toggle" role="tablist" aria-label="Execution mode">
          <button
            className={`terminal-mode-button${mode === 'local' ? ' is-active' : ''}`}
            onClick={() => void handleModeToggle('local')}
            role="tab"
            aria-selected={mode === 'local'}
            type="button"
          >
            Local
          </button>
          <button
            className={`terminal-mode-button${mode === 'cloud' ? ' is-active' : ''}`}
            onClick={() => void handleModeToggle('cloud')}
            role="tab"
            aria-selected={mode === 'cloud'}
            type="button"
          >
            Cloud
          </button>
        </div>
        {mode === 'cloud' && (
          <div className="terminal-cloud-status">
            {sandboxStatus?.status === 'running' ? (
              <>
                <span className="terminal-status-dot is-running" />
                <span>Sandbox running</span>
                <button
                  className="terminal-stop-button"
                  onClick={() => void handleStopSandbox()}
                  type="button"
                >
                  Stop
                </button>
              </>
            ) : (
              <span className="terminal-status-offline">Sandbox stopped</span>
            )}
          </div>
        )}
      </div>
      {cloudError && <div className="terminal-cloud-error" role="alert">{cloudError}</div>}
      <div
        aria-label="Terminal input"
        className="terminal-xterm"
        onClick={focusTerminal}
        ref={hostRef}
      />
      <div aria-label="Terminal quick keys" className="terminal-quick-keys">
        {['Tab', 'Ctrl', '↑', '↓', '←', '→', '/', '-', '.'].map((key) => (
          <button
            aria-pressed={key === 'Ctrl' ? ctrlActive : undefined}
            className={key === 'Ctrl' && ctrlActive ? 'is-active' : ''}
            key={key}
            onClick={() => pressQuickKey(key)}
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  )
}
