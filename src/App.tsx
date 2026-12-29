import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, TouchEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson2,
  FilePlus2,
  FileText,
  Folder,
  PanelLeft,
  Pencil,
  Plus,
  Terminal,
  AlertCircle,
  Trash2,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import AccountButton from './components/AccountButton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { createFile, createFolder, listDir, readFile, remove, rename, writeFile } from './lib/fs'
import { onFileSystemChange } from './lib/fs'
import type { FileSystemChange, FileSystemEntry } from './lib/fs'
import ConsolePanel from './components/ConsolePanel'
import type { ConsoleEntry, ConsoleLevel } from './components/ConsolePanel'
import TerminalPanel from './components/TerminalPanel'
import { getProjectTemplate, projectTemplates } from './lib/templates'
import type { TemplateId } from './lib/templates'
import './App.css'

const lastProjectKey = 'karacter-hub.last-project'
const CodeEditor = lazy(() => import('./components/CodeEditor'))

function formatConsoleValue(value: unknown): string {
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`
  if (typeof value === 'string') return value
  try {
    const serialized = JSON.stringify(value)
    return serialized === undefined ? String(value) : serialized
  } catch {
    return String(value)
  }
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function iconForFile(name: string): LucideIcon {
  if (name.endsWith('.json')) return FileJson2
  if (/\.(tsx?|jsx?)$/i.test(name)) return FileCode2
  return FileText
}

function languageForFile(name: string): string {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (['ts', 'tsx'].includes(extension)) return 'TypeScript'
  if (['js', 'jsx', 'mjs', 'cjs'].includes(extension)) return 'JavaScript'
  if (['html', 'htm'].includes(extension)) return 'HTML'
  if (extension === 'css') return 'CSS'
  if (extension === 'json') return 'JSON'
  if (['md', 'markdown'].includes(extension)) return 'Markdown'
  if (extension === 'py') return 'Python'
  return 'Plain Text'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected file system error occurred.'
}

function validName(name: string): boolean {
  return name.length > 0 && name !== '.' && name !== '..' && !/[\\/]/.test(name)
}

type TreeEntryProps = {
  entry: FileSystemEntry
  depth: number
  isExpanded: boolean
  treeEntries: Record<string, FileSystemEntry[]>
  expandedFolders: Set<string>
  activeFile: string
  onOpenFile: (path: string) => void
  onToggleFolder: (path: string) => void
  onContextMenu: (entry: FileSystemEntry, x: number, y: number) => void
}

function TreeEntry({
  entry,
  depth,
  isExpanded,
  treeEntries,
  expandedFolders,
  activeFile,
  onOpenFile,
  onToggleFolder,
  onContextMenu,
}: TreeEntryProps) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressTriggered = useRef(false)

  function clearTimer() {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }

  function startLongPress(event: TouchEvent<HTMLButtonElement>) {
    const touch = event.touches.item(0)
    if (!touch) return
    clearTimer()
    longPressTriggered.current = false
    const { clientX, clientY } = touch
    timer.current = setTimeout(() => {
      longPressTriggered.current = true
      onContextMenu(entry, clientX, clientY)
    }, 500)
  }

  function endLongPress(event: TouchEvent<HTMLButtonElement>) {
    clearTimer()
    if (longPressTriggered.current) {
      event.preventDefault()
      longPressTriggered.current = false
    }
  }

  function handleContextMenu(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    onContextMenu(entry, event.clientX, event.clientY)
  }

  function handleContextKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const bounds = event.currentTarget.getBoundingClientRect()
      onContextMenu(entry, bounds.left, bounds.bottom)
    }
  }

  function activate(action: () => void) {
    if (longPressTriggered.current) {
      longPressTriggered.current = false
      return
    }
    action()
  }

  if (entry.kind === 'directory') {
    return (
      <div>
        <button
          aria-expanded={isExpanded}
          className="tree-folder tree-entry-button"
          onClick={() => activate(() => onToggleFolder(entry.path))}
          onContextMenu={handleContextMenu}
          onKeyDown={handleContextKey}
          onTouchEnd={endLongPress}
          onTouchMove={clearTimer}
          onTouchStart={startLongPress}
          style={{ paddingLeft: `${8 + depth * 16}px` }}
          type="button"
        >
          {isExpanded
            ? <ChevronDown aria-hidden="true" />
            : <ChevronRight aria-hidden="true" />}
          <Folder aria-hidden="true" />
          <span>{entry.name}</span>
        </button>
        {isExpanded && (treeEntries[entry.path] ?? []).map((child) => (
          <TreeEntry
            depth={depth + 1}
            entry={child}
            isExpanded={expandedFolders.has(child.path)}
            treeEntries={treeEntries}
            expandedFolders={expandedFolders}
            activeFile={activeFile}
            key={child.path}
            onContextMenu={onContextMenu}
            onOpenFile={onOpenFile}
            onToggleFolder={onToggleFolder}
          />
        ))}
      </div>
    )
  }

  return (
    <button
      className={`tree-file${activeFile === entry.path ? ' is-selected' : ''}`}
      onClick={() => activate(() => onOpenFile(entry.path))}
      onContextMenu={handleContextMenu}
      onKeyDown={handleContextKey}
      onTouchEnd={endLongPress}
      onTouchMove={clearTimer}
      onTouchStart={startLongPress}
      style={{ paddingLeft: `${44 + depth * 16}px` }}
      type="button"
    >
      {entry.name.endsWith('.json')
        ? <FileJson2 aria-hidden="true" />
        : /\.(tsx?|jsx?)$/i.test(entry.name)
          ? <FileCode2 aria-hidden="true" />
          : <FileText aria-hidden="true" />}
      <span>{entry.name}</span>
    </button>
  )
}

function App() {
  const [projects, setProjects] = useState<FileSystemEntry[]>([])
  const [activeProject, setActiveProject] = useState('')
  const [isInitializing, setIsInitializing] = useState(true)
  const [activeFile, setActiveFile] = useState('')
  const [openFiles, setOpenFiles] = useState<string[]>([])
  const [savingFiles, setSavingFiles] = useState<Set<string>>(new Set())
  const [fileContents, setFileContents] = useState<Record<string, string>>({})
  const [externalChanges, setExternalChanges] = useState<Set<string>>(new Set())
  const [cursorPosition, setCursorPosition] = useState({ line: 1, column: 1 })
  const [treeEntries, setTreeEntries] = useState<Record<string, FileSystemEntry[]>>({})
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set())
  const [terminalOpen, setTerminalOpen] = useState(true)
  const [bottomTab, setBottomTab] = useState<'terminal' | 'console'>('terminal')
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [fileError, setFileError] = useState('')
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [dialogMode, setDialogMode] = useState<
    'new-project' | 'open-project' | 'new-file' | 'rename-entry' | 'delete-entry' | 'delete-project' | null
  >(null)
  const [projectName, setProjectName] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateId>('vite-react')
  const [newFileName, setNewFileName] = useState('')
  const [renameName, setRenameName] = useState('')
  const [targetEntry, setTargetEntry] = useState<FileSystemEntry | null>(null)
  const [targetProject, setTargetProject] = useState<FileSystemEntry | null>(null)
  const [contextMenu, setContextMenu] = useState<{ entry: FileSystemEntry; x: number; y: number } | null>(null)
  const [dialogError, setDialogError] = useState('')
  const pendingWrites = useRef<Promise<void>>(Promise.resolve())
  const saveVersions = useRef(new Map<string, number>())
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const pendingSaveContents = useRef(new Map<string, { contents: string; version: number }>())
  const fileContentsRef = useRef(fileContents)
  const savingFilesRef = useRef(savingFiles)
  const externalChangesRef = useRef(externalChanges)
  const activeFileRef = useRef(activeFile)
  const openRequest = useRef(0)
  const openFilesRef = useRef(openFiles)
  const expandedFoldersRef = useRef(expandedFolders)
  const consoleEntryId = useRef(0)

  function updateFileContent(path: string, contents: string) {
    const next = { ...fileContentsRef.current, [path]: contents }
    fileContentsRef.current = next
    setFileContents(next)
  }

  function setFileSaving(path: string, saving: boolean) {
    const next = new Set(savingFilesRef.current)
    if (saving) next.add(path)
    else next.delete(path)
    savingFilesRef.current = next
    setSavingFiles(next)
  }

  function setFileExternalChange(path: string, changed: boolean) {
    const next = new Set(externalChangesRef.current)
    if (changed) next.add(path)
    else next.delete(path)
    externalChangesRef.current = next
    setExternalChanges(next)
  }

  const enqueueSave = useCallback((path: string, contents: string, version: number) => {
    pendingWrites.current = pendingWrites.current
      .then(() => writeFile(path, contents, 'editor'))
      .then(() => {
        if (saveVersions.current.get(path) !== version) return
        saveVersions.current.delete(path)
        setFileSaving(path, false)
        setFileExternalChange(path, false)
        if (activeFileRef.current === path) {
          setSaveStatus('saved')
          setFileError('')
        }
      })
      .catch((error: unknown) => {
        if (saveVersions.current.get(path) !== version) return
        saveVersions.current.delete(path)
        setFileSaving(path, false)
        setFileError(errorMessage(error))
        if (activeFileRef.current === path) setSaveStatus('error')
      })
  }, [])

  function scheduleSave(path: string, contents: string) {
    updateFileContent(path, contents)
    const version = (saveVersions.current.get(path) ?? 0) + 1
    saveVersions.current.set(path, version)
    pendingSaveContents.current.set(path, { contents, version })
    setFileSaving(path, true)
    if (activeFileRef.current === path) setSaveStatus('saving')

    const currentTimer = saveTimers.current.get(path)
    if (currentTimer) clearTimeout(currentTimer)
    saveTimers.current.set(path, setTimeout(() => {
      saveTimers.current.delete(path)
      const pending = pendingSaveContents.current.get(path)
      if (!pending || pending.version !== version) return
      pendingSaveContents.current.delete(path)
      enqueueSave(path, pending.contents, pending.version)
    }, 350))
  }

  async function flushPendingSaves() {
    for (const [path, pending] of pendingSaveContents.current) {
      const timer = saveTimers.current.get(path)
      if (timer) clearTimeout(timer)
      saveTimers.current.delete(path)
      pendingSaveContents.current.delete(path)
      enqueueSave(path, pending.contents, pending.version)
    }

    let writes: Promise<void>
    do {
      writes = pendingWrites.current
      await writes
    } while (writes !== pendingWrites.current)
  }

  useEffect(() => {
    const append = (level: ConsoleLevel, message: string) => {
      const entry: ConsoleEntry = {
        id: consoleEntryId.current++,
        timestamp: new Date().toLocaleTimeString(),
        level,
        message,
      }
      setConsoleEntries((current) => [...current.slice(-499), entry])
    }

    const originals = {
      log: console.log,
      info: console.info,
      warn: console.warn,
      error: console.error,
    }
    console.log = (...args) => {
      originals.log.apply(console, args)
      append('log', args.map(formatConsoleValue).join(' '))
    }
    console.info = (...args) => {
      originals.info.apply(console, args)
      append('info', args.map(formatConsoleValue).join(' '))
    }
    console.warn = (...args) => {
      originals.warn.apply(console, args)
      append('warn', args.map(formatConsoleValue).join(' '))
    }
    console.error = (...args) => {
      originals.error.apply(console, args)
      append('error', args.map(formatConsoleValue).join(' '))
    }

    const onError = (event: ErrorEvent) => {
      append('error', event.error instanceof Error
        ? event.error.stack ?? event.message
        : event.message)
    }
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      append('error', `Unhandled rejection: ${formatConsoleValue(event.reason)}`)
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onUnhandledRejection)

    return () => {
      console.log = originals.log
      console.info = originals.info
      console.warn = originals.warn
      console.error = originals.error
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onUnhandledRejection)
    }
  }, [])

  useEffect(() => {
    openFilesRef.current = openFiles
  }, [openFiles])

  useEffect(() => {
    expandedFoldersRef.current = expandedFolders
  }, [expandedFolders])

  useEffect(() => {
    let cancelled = false
    async function initialize() {
      try {
        const entries = await listDir()
        const savedProjects = entries.filter((entry) => entry.kind === 'directory')
        if (cancelled) return
        setProjects(savedProjects)

        const lastProject = localStorage.getItem(lastProjectKey)
        const lastProjectExists = savedProjects.some((entry) => entry.name === lastProject)
        if (lastProject && lastProjectExists) {
          const contents = await listDir(lastProject)
          if (cancelled) return
          setActiveProject(lastProject)
          setTreeEntries({ [lastProject]: contents })
          setDrawerOpen(true)
        } else if (lastProject) {
          localStorage.removeItem(lastProjectKey)
        }
      } catch (error) {
        if (!cancelled) setFileError(errorMessage(error))
      } finally {
        if (!cancelled) setIsInitializing(false)
      }
    }
    void initialize()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!activeProject) return
    const projectPrefix = `${activeProject}/`
    const belongsToProject = (path: string) => path === activeProject || path.startsWith(projectPrefix)
    let refreshTimer: ReturnType<typeof setTimeout> | undefined

    const unsubscribe = onFileSystemChange((change: FileSystemChange) => {
      const previousPath = change.previousPath
      if (!belongsToProject(change.path) && !(previousPath && belongsToProject(previousPath))) return

      const isWithinChangedPath = (path: string, root: string) =>
        path === root || path.startsWith(`${root}/`)
      let nextExpanded = expandedFoldersRef.current

      if (change.type === 'rename' && previousPath) {
        const remap = (path: string) => isWithinChangedPath(path, previousPath)
          ? `${change.path}${path.slice(previousPath.length)}`
          : path
        const nextOpenFiles = openFilesRef.current.map(remap)
        openFilesRef.current = nextOpenFiles
        setOpenFiles(nextOpenFiles)
        const nextContents = Object.fromEntries(
          Object.entries(fileContentsRef.current).map(([path, contents]) => [remap(path), contents]),
        )
        fileContentsRef.current = nextContents
        setFileContents(nextContents)
        const nextSavingFiles = new Set([...savingFilesRef.current].map(remap))
        savingFilesRef.current = nextSavingFiles
        setSavingFiles(nextSavingFiles)
        const nextExternalChanges = new Set([...externalChangesRef.current].map(remap))
        externalChangesRef.current = nextExternalChanges
        setExternalChanges(nextExternalChanges)
        for (const [path, pending] of [...pendingSaveContents.current]) {
          if (!isWithinChangedPath(path, previousPath)) continue
          const nextPath = remap(path)
          const timer = saveTimers.current.get(path)
          if (timer) clearTimeout(timer)
          saveTimers.current.delete(path)
          pendingSaveContents.current.delete(path)
          pendingSaveContents.current.set(nextPath, pending)
          saveTimers.current.set(nextPath, setTimeout(() => {
            saveTimers.current.delete(nextPath)
            const current = pendingSaveContents.current.get(nextPath)
            if (!current || current.version !== pending.version) return
            pendingSaveContents.current.delete(nextPath)
            enqueueSave(nextPath, current.contents, current.version)
          }, 350))
          const version = saveVersions.current.get(path)
          saveVersions.current.delete(path)
          if (version !== undefined) saveVersions.current.set(nextPath, version)
        }
        if (isWithinChangedPath(activeFileRef.current, previousPath)) {
          const nextActiveFile = remap(activeFileRef.current)
          activeFileRef.current = nextActiveFile
          setActiveFile(nextActiveFile)
        }
        nextExpanded = new Set([...expandedFoldersRef.current].map(remap))
        expandedFoldersRef.current = nextExpanded
        setExpandedFolders(nextExpanded)
      } else if (change.type === 'remove') {
        const remainingFiles = openFilesRef.current.filter(
          (path) => !isWithinChangedPath(path, change.path),
        )
        const removedFiles = Object.keys(fileContentsRef.current)
          .filter((path) => isWithinChangedPath(path, change.path))
        for (const path of removedFiles) {
          const timer = saveTimers.current.get(path)
          if (timer) clearTimeout(timer)
          saveTimers.current.delete(path)
          pendingSaveContents.current.delete(path)
          saveVersions.current.delete(path)
        }
        const nextContents = Object.fromEntries(
          Object.entries(fileContentsRef.current)
            .filter(([path]) => !isWithinChangedPath(path, change.path)),
        )
        fileContentsRef.current = nextContents
        setFileContents(nextContents)
        for (const path of removedFiles) {
          setFileSaving(path, false)
          setFileExternalChange(path, false)
        }
        openFilesRef.current = remainingFiles
        setOpenFiles(remainingFiles)
        if (isWithinChangedPath(activeFileRef.current, change.path)) {
          openRequest.current += 1
          const nextActiveFile = remainingFiles.at(-1) ?? ''
          activeFileRef.current = nextActiveFile
          setActiveFile(nextActiveFile)
          if (nextActiveFile) {
            const cachedContents = fileContentsRef.current[nextActiveFile]
            if (cachedContents !== undefined) {
              setSaveStatus(savingFilesRef.current.has(nextActiveFile) ? 'saving' : 'saved')
            } else {
              void readFile(nextActiveFile)
                .then((contents) => {
                  if (activeFileRef.current !== nextActiveFile) return
                  updateFileContent(nextActiveFile, contents)
                })
                .catch((error: unknown) => {
                  if (activeFileRef.current === nextActiveFile) setFileError(errorMessage(error))
                })
            }
          } else {
            setSaveStatus('saved')
          }
        }
        nextExpanded = new Set(
          [...expandedFoldersRef.current].filter((path) => !isWithinChangedPath(path, change.path)),
        )
        expandedFoldersRef.current = nextExpanded
        setExpandedFolders(nextExpanded)
      }

      if (
        change.type === 'write' &&
        change.origin === 'shell' &&
        openFilesRef.current.includes(change.path)
      ) {
        if (savingFilesRef.current.has(change.path)) {
          setFileExternalChange(change.path, true)
        } else {
          void readFile(change.path)
            .then((contents) => {
              if (!openFilesRef.current.includes(change.path)) return
              if (savingFilesRef.current.has(change.path)) {
                setFileExternalChange(change.path, true)
                return
              }
              updateFileContent(change.path, contents)
              setFileExternalChange(change.path, false)
            })
            .catch((error: unknown) => setFileError(errorMessage(error)))
        }
      }

      if (refreshTimer) clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => {
        const expandedPaths = [...nextExpanded].filter(belongsToProject)
        void Promise.all([
          listDir(activeProject),
          ...expandedPaths.map((path) => listDir(path)),
        ])
          .then(([rootEntries, ...folderEntries]) => {
            const refreshed: Record<string, FileSystemEntry[]> = { [activeProject]: rootEntries }
            expandedPaths.forEach((path, index) => {
              refreshed[path] = folderEntries[index]
            })
            setTreeEntries(refreshed)
            setFileError('')
          })
          .catch((error: unknown) => setFileError(errorMessage(error)))
      }, change.type === 'write' ? 100 : 0)
    })
    return () => {
      unsubscribe()
      if (refreshTimer) clearTimeout(refreshTimer)
    }
  }, [activeProject, enqueueSave])

  async function openProject(name: string) {
    try {
      const entries = await listDir(name)
      openRequest.current += 1
      localStorage.setItem(lastProjectKey, name)
      setProjects((current) => current.some((project) => project.name === name)
        ? current
        : [...current, { name, path: name, kind: 'directory' as const }]
          .sort((a, b) => a.name.localeCompare(b.name)))
      setActiveProject(name)
      setTreeEntries({ [name]: entries })
      setExpandedFolders(new Set())
      openFilesRef.current = []
      setOpenFiles([])
      fileContentsRef.current = {}
      setFileContents({})
      savingFilesRef.current = new Set()
      setSavingFiles(savingFilesRef.current)
      externalChangesRef.current = new Set()
      setExternalChanges(externalChangesRef.current)
      setActiveFile('')
      activeFileRef.current = ''
      setCursorPosition({ line: 1, column: 1 })
      setSaveStatus('saved')
      setFileError('')
      setDialogMode(null)
      setDrawerOpen(true)
    } catch (error) {
      setDialogError(errorMessage(error))
    }
  }

  async function refreshProjects() {
    const entries = await listDir()
    setProjects(entries.filter((entry) => entry.kind === 'directory'))
  }

  async function waitForPendingWrites() {
    await flushPendingSaves()
  }

  async function refreshProjectTree() {
    const entries = await listDir(activeProject)
    setTreeEntries({ [activeProject]: entries })
    setExpandedFolders(new Set())
  }

  function showEntryMenu(entry: FileSystemEntry, x: number, y: number) {
    setContextMenu({
      entry,
      x: Math.max(8, Math.min(x, window.innerWidth - 168)),
      y: Math.max(8, Math.min(y, window.innerHeight - 96)),
    })
  }

  function openEntryAction(entry: FileSystemEntry, mode: 'rename-entry' | 'delete-entry') {
    setContextMenu(null)
    setTargetEntry(entry)
    setRenameName(entry.name)
    setDialogError('')
    setDialogMode(mode)
  }

  async function renameEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!targetEntry) return
    const name = renameName.trim()
    if (!validName(name)) {
      setDialogError('Enter a name without slashes.')
      return
    }
    const parent = targetEntry.path.slice(0, targetEntry.path.lastIndexOf('/'))
    const destination = parent ? `${parent}/${name}` : name
    try {
      await waitForPendingWrites()
      await rename(targetEntry.path, destination)
      const updatePath = (path: string) => path === targetEntry.path || path.startsWith(`${targetEntry.path}/`)
        ? `${destination}${path.slice(targetEntry.path.length)}`
        : path
      const nextOpenFiles = openFiles.map(updatePath)
      const nextActiveFile = updatePath(activeFile)
      setOpenFiles(nextOpenFiles)
      setActiveFile(nextActiveFile)
      activeFileRef.current = nextActiveFile
      await refreshProjectTree()
      setTargetEntry(null)
      setDialogMode(null)
      setDialogError('')
    } catch (error) {
      setDialogError(errorMessage(error))
    }
  }

  async function deleteEntry() {
    if (!targetEntry) return
    try {
      await waitForPendingWrites()
      await remove(targetEntry.path)
      await refreshProjectTree()
      setTargetEntry(null)
      setDialogMode(null)
      setDialogError('')
      setFileError('')
    } catch (error) {
      setDialogError(errorMessage(error))
    }
  }

  async function deleteProject() {
    if (!targetProject) return
    try {
      await remove(targetProject.path)
      if (localStorage.getItem(lastProjectKey) === targetProject.name) {
        localStorage.removeItem(lastProjectKey)
      }
      await refreshProjects()
      setTargetProject(null)
      setDialogMode('open-project')
      setDialogError('')
    } catch (error) {
      setDialogError(errorMessage(error))
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = projectName.trim()
    if (!validName(name)) {
      setDialogError('Enter a project name without slashes.')
      return
    }
    const template = getProjectTemplate(selectedTemplate)
    try {
      await createFolder(name)
      for (const file of template.files) {
        await createFile(`${name}/${file.path}`, file.contents)
      }
      await refreshProjects()
      setProjectName('')
      await openProject(name)
    } catch (error) {
      setDialogError(errorMessage(error))
    }
  }

  async function createProjectFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newFileName.trim()
    if (!activeProject) return
    if (!validName(name)) {
      setDialogError('Enter a file name without slashes.')
      return
    }
    const path = `${activeProject}/${name}`
    try {
      await createFile(path)
      const entries = await listDir(activeProject)
      setTreeEntries((current) => ({ ...current, [activeProject]: entries }))
      setNewFileName('')
      setDialogMode(null)
      await openFile(path)
    } catch (error) {
      setDialogError(errorMessage(error))
    }
  }

  async function closeProject() {
    await flushPendingSaves()
    openRequest.current += 1
    localStorage.removeItem(lastProjectKey)
    setActiveProject('')
    openFilesRef.current = []
    setOpenFiles([])
    fileContentsRef.current = {}
    setFileContents({})
    savingFilesRef.current = new Set()
    setSavingFiles(savingFilesRef.current)
    externalChangesRef.current = new Set()
    setExternalChanges(externalChangesRef.current)
    setActiveFile('')
    activeFileRef.current = ''
    setCursorPosition({ line: 1, column: 1 })
    setTreeEntries({})
    setExpandedFolders(new Set())
    setDrawerOpen(false)
    setFileError('')
    setSaveStatus('saved')
  }

  async function openFile(path: string) {
    const request = ++openRequest.current
    try {
      const cachedContents = fileContentsRef.current[path]
      const contents = cachedContents ?? await readFile(path)
      if (request !== openRequest.current) return
      if (cachedContents === undefined) updateFileContent(path, contents)
      activeFileRef.current = path
      const nextOpenFiles = openFilesRef.current.includes(path)
        ? openFilesRef.current
        : [...openFilesRef.current, path]
      openFilesRef.current = nextOpenFiles
      setOpenFiles(nextOpenFiles)
      setActiveFile(path)
      setSaveStatus(savingFilesRef.current.has(path) ? 'saving' : 'saved')
      setCursorPosition({ line: 1, column: 1 })
      setFileError('')
      setDrawerOpen(false)
    } catch (error) {
      setFileError(errorMessage(error))
    }
  }

  async function toggleFolder(path: string) {
    const isExpanded = expandedFolders.has(path)
    if (!isExpanded && !treeEntries[path]) {
      try {
        const entries = await listDir(path)
        setTreeEntries((current) => ({ ...current, [path]: entries }))
      } catch (error) {
        setFileError(errorMessage(error))
        return
      }
    }
    setExpandedFolders((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  function closeFile(path: string) {
    const currentFiles = openFilesRef.current
    const index = currentFiles.indexOf(path)
    if (index < 0) return
    const nextFiles = currentFiles.filter((file) => file !== path)
    openFilesRef.current = nextFiles
    setOpenFiles(nextFiles)
    if (activeFileRef.current !== path) return

    openRequest.current += 1
    const nextActiveFile = nextFiles[Math.max(0, index - 1)] ?? ''
    activeFileRef.current = nextActiveFile
    setActiveFile(nextActiveFile)
    setCursorPosition({ line: 1, column: 1 })
    setSaveStatus(nextActiveFile && savingFilesRef.current.has(nextActiveFile) ? 'saving' : 'saved')
  }

  const currentFileName = activeFile ? fileName(activeFile) : ''
  const activeFileContents = fileContents[activeFile] ?? ''
  const currentDirectory = activeFile.includes('/')
    ? activeFile.slice(0, activeFile.lastIndexOf('/')).split('/').slice(1)
    : []

  if (isInitializing) {
    return <main className="startup-loading" aria-label="Loading projects" />
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-leading">
          {activeProject && (
            <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
              <SheetTrigger asChild>
                <Button
                  aria-label="Open file explorer"
                  className="icon-button explorer-trigger"
                  size="icon-lg"
                  variant="ghost"
                >
                  <PanelLeft aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent
                className="file-drawer"
                side="left"
                showCloseButton
              >
                <SheetHeader className="drawer-heading">
                  <div className="drawer-title-row">
                    <img className="brand-mark brand-logo" src="/favicon.png" alt="" aria-hidden="true" />
                    <div>
                      <SheetTitle>Explorer</SheetTitle>
                      <SheetDescription>Project files</SheetDescription>
                    </div>
                  </div>
                </SheetHeader>
                <div className="tree-root">
                  <div className="tree-project">
                    <ChevronDown aria-hidden="true" />
                    <span>{activeProject.toUpperCase()}</span>
                    <Button
                      aria-label="Create file"
                      className="tree-action"
                      onClick={() => {
                        setNewFileName('')
                        setDialogError('')
                        setDialogMode('new-file')
                      }}
                      size="icon"
                      variant="ghost"
                    >
                      <FilePlus2 aria-hidden="true" />
                    </Button>
                  </div>
                  {(treeEntries[activeProject] ?? []).map((entry) => (
                    <TreeEntry
                      activeFile={activeFile}
                      depth={0}
                      entry={entry}
                      expandedFolders={expandedFolders}
                      isExpanded={expandedFolders.has(entry.path)}
                      key={entry.path}
                      onContextMenu={showEntryMenu}
                      onOpenFile={openFile}
                      onToggleFolder={toggleFolder}
                      treeEntries={treeEntries}
                    />
                  ))}
                  {fileError && <p className="file-error" role="alert">{fileError}</p>}
                </div>
              </SheetContent>
            </Sheet>
          )}

          <a className="wordmark" href="/" aria-label="Karacter Hub home">
            <img className="brand-mark brand-logo" src="/favicon.png" alt="" aria-hidden="true" />
            <span>karacter<span className="wordmark-muted">hub</span></span>
          </a>
          {activeProject && (
            <>
              <span className="topbar-divider" aria-hidden="true" />
              <span className="project-name">{activeProject}</span>
            </>
          )}
        </div>

        <div className="topbar-trailing">
          {activeProject && (
            <>
              <div className="sync-status" role="status">
                <span className={`status-dot${saveStatus === 'saving' ? ' is-saving' : saveStatus === 'error' ? ' has-error' : ''}`} />
                <span>
                  {saveStatus === 'saving'
                    ? 'Saving changes…'
                    : saveStatus === 'error'
                      ? 'File system error'
                      : 'All changes saved'}
                </span>
              </div>
              <Button
                aria-label="Close project"
                className="icon-button close-project-button"
                onClick={() => void closeProject()}
                size="icon-lg"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </>
          )}
          <AccountButton />
        </div>
      </header>

      {activeProject ? (
        <>
          <main className="workspace">
            <section className="editor-panel" aria-label="Code editor">
              <div className="editor-toolbar">
                <div className="editor-tabs">
                  <div aria-label="Open files" className="editor-tab-list" role="tablist">
                    {openFiles.map((path) => {
                      const name = fileName(path)
                      const Icon = iconForFile(name)
                      return (
                        <div className="editor-tab-item" key={path} role="presentation">
                          <button
                            aria-selected={path === activeFile}
                            className="editor-tab"
                            onClick={() => void openFile(path)}
                            onKeyDown={(event) => {
                              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                              event.preventDefault()
                              const direction = event.key === 'ArrowRight' ? 1 : -1
                              const nextIndex = (openFiles.indexOf(path) + direction + openFiles.length) % openFiles.length
                              const nextPath = openFiles[nextIndex]
                              const tab = event.currentTarget
                                .closest('[role="tablist"]')
                                ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]
                              tab?.focus()
                              if (nextPath) void openFile(nextPath)
                            }}
                            role="tab"
                            type="button"
                          >
                            <Icon aria-hidden="true" />
                            <span>{name}</span>
                            {savingFiles.has(path) && (
                              <span className="tab-unsaved" aria-label="Saving" />
                            )}
                          </button>
                          <button
                            aria-label={`Close ${name}`}
                            className="editor-tab-close"
                            onClick={() => closeFile(path)}
                            type="button"
                          >
                            <X aria-hidden="true" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
                <Button
                  aria-label="Create file"
                  className="icon-button new-tab-button"
                  onClick={() => {
                    setNewFileName('')
                    setDialogError('')
                    setDialogMode('new-file')
                  }}
                  size="icon-lg"
                  variant="ghost"
                >
                  <Plus aria-hidden="true" />
                </Button>
              </div>

              <div className="editor-breadcrumbs">
                {currentDirectory.map((part, index) => (
                  <span key={`${part}-${index}`}>{part}</span>
                ))}
                {currentDirectory.length > 0 && <ChevronRight aria-hidden="true" />}
                <span className="breadcrumb-current">{currentFileName || 'No file open'}</span>
                <span className="editor-language">
                  {currentFileName ? languageForFile(currentFileName) : ' '}
                </span>
              </div>

              <div className="editor-canvas">
                {activeFile ? (
                  <Suspense fallback={<div className="editor-loading">Loading editor…</div>}>
                    <CodeEditor
                      key={activeFile}
                      onChange={(path, contents) => scheduleSave(path, contents)}
                      onCursorChange={(line, column) => setCursorPosition({ line, column })}
                      path={activeFile}
                      value={activeFileContents}
                      warning={externalChanges.has(activeFile)}
                    />
                  </Suspense>
                ) : (
                  <div className="editor-empty-hint">Create or open a file from the explorer.</div>
                )}
              </div>
            </section>

            <section
              className={`terminal-panel${terminalOpen ? ' is-open' : ' is-collapsed'}`}
              aria-label="Terminal panel"
            >
              <div className="terminal-header">
                <div aria-label="Bottom panel tabs" className="terminal-tabs" role="tablist">
                  <button
                    aria-selected={bottomTab === 'terminal'}
                    className={`terminal-tab${bottomTab === 'terminal' ? ' is-active' : ''}`}
                    onClick={() => {
                      setBottomTab('terminal')
                      setTerminalOpen(true)
                    }}
                    role="tab"
                    type="button"
                  >
                    <Terminal aria-hidden="true" />
                    <span>Terminal</span>
                  </button>
                  <button
                    aria-selected={bottomTab === 'console'}
                    className={`terminal-tab${bottomTab === 'console' ? ' is-active' : ''}`}
                    onClick={() => {
                      setBottomTab('console')
                      setTerminalOpen(true)
                    }}
                    role="tab"
                    type="button"
                  >
                    <span>Console</span>
                    {consoleEntries.some((entry) => entry.level === 'error') && (
                      <span className="console-error-badge">
                        <AlertCircle aria-hidden="true" />
                        {consoleEntries.filter((entry) => entry.level === 'error').length}
                      </span>
                    )}
                  </button>
                </div>
                <div className="terminal-actions">
                  <Button
                    aria-label="Collapse bottom panel"
                    className="icon-button terminal-close"
                    onClick={() => setTerminalOpen(false)}
                    size="icon"
                    variant="ghost"
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <div className={`terminal-body${terminalOpen && bottomTab === 'terminal' ? '' : ' is-hidden'}`}>
                <TerminalPanel key={activeProject} project={activeProject} />
              </div>
              <div className={`console-body${terminalOpen && bottomTab === 'console' ? '' : ' is-hidden'}`}>
                <ConsolePanel entries={consoleEntries} onClear={() => setConsoleEntries([])} />
              </div>
            </section>
          </main>

          <footer className="statusbar">
            <div className="statusbar-right">
              {activeFile && (
                <span>Ln {cursorPosition.line}, Col {cursorPosition.column}</span>
              )}
              {currentFileName && <span>{languageForFile(currentFileName)}</span>}
              <Button
                aria-label={terminalOpen ? 'Collapse terminal' : 'Expand terminal'}
                className="status-terminal-toggle"
                onClick={() => setTerminalOpen((open) => !open)}
                size="sm"
                variant="ghost"
              >
                <Terminal aria-hidden="true" />
              </Button>
            </div>
          </footer>
        </>
      ) : (
        <main className="empty-state">
          <div className="empty-state-content">
            <img className="brand-mark brand-logo empty-state-mark" src="/favicon.png" alt="" aria-hidden="true" />
            <h1>Welcome to Karacter Hub</h1>
            <p>Create a project or open one saved on this device.</p>
            {fileError && <p className="empty-state-error" role="alert">{fileError}</p>}
            <div className="empty-state-actions">
              <Button
                className="empty-state-button"
                onClick={() => {
                  setProjectName('')
                  setSelectedTemplate('vite-react')
                  setDialogError('')
                  setDialogMode('new-project')
                }}
                size="lg"
              >
                <Plus aria-hidden="true" />
                New Project
              </Button>
              <Button
                className="empty-state-button"
                onClick={() => {
                  setDialogError('')
                  setDialogMode('open-project')
                }}
                size="lg"
                variant="outline"
              >
                <Folder aria-hidden="true" />
                Open Project
              </Button>
            </div>
          </div>
        </main>
      )}

      <Dialog
        onOpenChange={(open) => {
          if (!open && dialogMode !== 'delete-entry' && dialogMode !== 'delete-project') {
            setDialogMode(null)
            setDialogError('')
          }
        }}
        open={
          dialogMode === 'new-project' ||
          dialogMode === 'open-project' ||
          dialogMode === 'new-file' ||
          dialogMode === 'rename-entry'
        }
      >
        {dialogMode === 'new-project' && (
          <DialogContent className="project-dialog-content template-dialog">
            <form onSubmit={(event) => void createProject(event)}>
              <DialogHeader className="project-dialog-header">
                <DialogTitle className="project-dialog-title">New Project</DialogTitle>
                <DialogDescription className="project-dialog-description">
                  Choose a template and name your project. Files will be saved on this device.
                </DialogDescription>
              </DialogHeader>
              <label className="project-dialog-label" htmlFor="project-name">Project name</label>
              <input
                autoFocus
                className="project-dialog-input"
                id="project-name"
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="my-project"
                value={projectName}
              />
              <div className="template-picker-label" id="template-picker-label">Template</div>
              <div aria-labelledby="template-picker-label" className="template-list" role="radiogroup">
                {projectTemplates.map((template) => (
                  <button
                    aria-checked={selectedTemplate === template.id}
                    className={`template-option${selectedTemplate === template.id ? ' is-selected' : ''}`}
                    key={template.id}
                    onClick={() => setSelectedTemplate(template.id)}
                    role="radio"
                    type="button"
                  >
                    <span className="template-name">{template.name}</span>
                    <span className="template-description">{template.description}</span>
                  </button>
                ))}
                <button className="template-option template-coming-soon" disabled type="button">
                  Import from GitHub (coming soon)
                </button>
              </div>
              {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
              <DialogFooter className="project-dialog-footer">
                <Button onClick={() => setDialogMode(null)} type="button" variant="outline">
                  Cancel
                </Button>
                <Button type="submit">Create Project</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
        {dialogMode === 'open-project' && (
          <DialogContent className="project-dialog-content">
            <DialogHeader className="project-dialog-header">
              <DialogTitle className="project-dialog-title">Open Project</DialogTitle>
              <DialogDescription className="project-dialog-description">
                Choose a project saved on this device.
              </DialogDescription>
            </DialogHeader>
            <div className="saved-project-list">
              {projects.length === 0 ? (
                <p className="saved-project-empty">No saved projects yet.</p>
              ) : projects.map((project) => (
                <div className="saved-project-row" key={project.path}>
                  <button
                    className="saved-project-item"
                    onClick={() => void openProject(project.name)}
                    type="button"
                  >
                    <Folder aria-hidden="true" />
                    <span>{project.name}</span>
                    <ChevronRight aria-hidden="true" />
                  </button>
                  <Button
                    aria-label={`Delete project ${project.name}`}
                    className="saved-project-delete"
                    onClick={() => {
                      setTargetProject(project)
                      setDialogError('')
                      setDialogMode('delete-project')
                    }}
                    size="icon"
                    variant="ghost"
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
            {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
            <DialogFooter className="project-dialog-footer">
              <Button onClick={() => setDialogMode(null)} type="button" variant="outline">
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
        {dialogMode === 'new-file' && (
          <DialogContent className="project-dialog-content">
            <form onSubmit={(event) => void createProjectFile(event)}>
              <DialogHeader className="project-dialog-header">
                <DialogTitle className="project-dialog-title">Create File</DialogTitle>
                <DialogDescription className="project-dialog-description">
                  Add a file to {activeProject}.
                </DialogDescription>
              </DialogHeader>
              <label className="project-dialog-label" htmlFor="new-file-name">File name</label>
              <input
                autoFocus
                className="project-dialog-input"
                id="new-file-name"
                onChange={(event) => setNewFileName(event.target.value)}
                placeholder="filename.txt"
                value={newFileName}
              />
              {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
              <DialogFooter className="project-dialog-footer">
                <Button onClick={() => setDialogMode(null)} type="button" variant="outline">
                  Cancel
                </Button>
                <Button type="submit">Create File</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
        {dialogMode === 'rename-entry' && (
          <DialogContent className="project-dialog-content">
            <form onSubmit={(event) => void renameEntry(event)}>
              <DialogHeader className="project-dialog-header">
                <DialogTitle className="project-dialog-title">Rename</DialogTitle>
                <DialogDescription className="project-dialog-description">
                  Enter a new name for {targetEntry?.name}.
                </DialogDescription>
              </DialogHeader>
              <label className="project-dialog-label" htmlFor="rename-entry-name">Name</label>
              <input
                autoFocus
                className="project-dialog-input"
                id="rename-entry-name"
                onChange={(event) => setRenameName(event.target.value)}
                value={renameName}
              />
              {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
              <DialogFooter className="project-dialog-footer">
                <Button onClick={() => setDialogMode(null)} type="button" variant="outline">
                  Cancel
                </Button>
                <Button type="submit">Rename</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>

      {contextMenu && (
        <div
          className="tree-context-backdrop"
          onClick={() => setContextMenu(null)}
          onContextMenu={(event) => {
            event.preventDefault()
            setContextMenu(null)
          }}
        >
          <div
            aria-label={`Actions for ${contextMenu.entry.name}`}
            className="tree-context-menu"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            role="menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <button
              className="tree-context-item"
              onClick={() => openEntryAction(contextMenu.entry, 'rename-entry')}
              role="menuitem"
              type="button"
            >
              <Pencil aria-hidden="true" />
              <span>Rename</span>
            </button>
            <button
              className="tree-context-item is-destructive"
              onClick={() => openEntryAction(contextMenu.entry, 'delete-entry')}
              role="menuitem"
              type="button"
            >
              <Trash2 aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      <AlertDialog
        onOpenChange={(open) => {
          if (!open && dialogMode === 'delete-entry') {
            setDialogMode(null)
            setTargetEntry(null)
            setDialogError('')
          }
        }}
        open={dialogMode === 'delete-entry'}
      >
        <AlertDialogContent className="project-dialog-content">
          <AlertDialogHeader className="project-dialog-header">
            <AlertDialogTitle className="project-dialog-title">
              Delete {targetEntry?.kind === 'directory' ? 'folder' : 'file'}?
            </AlertDialogTitle>
            <AlertDialogDescription className="project-dialog-description">
              “{targetEntry?.name}” and its contents will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
          <AlertDialogFooter className="project-dialog-footer">
            <AlertDialogCancel asChild>
              <Button type="button" variant="outline">Cancel</Button>
            </AlertDialogCancel>
            <AlertDialogAction
              asChild
              onClick={(event) => {
                event.preventDefault()
                void deleteEntry()
              }}
            >
              <Button type="button" variant="destructive">Delete</Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        onOpenChange={(open) => {
          if (!open && dialogMode === 'delete-project') {
            setDialogMode('open-project')
            setTargetProject(null)
            setDialogError('')
          }
        }}
        open={dialogMode === 'delete-project'}
      >
        <AlertDialogContent className="project-dialog-content">
          <AlertDialogHeader className="project-dialog-header">
            <AlertDialogTitle className="project-dialog-title">Delete project?</AlertDialogTitle>
            <AlertDialogDescription className="project-dialog-description">
              “{targetProject?.name}” and all its files will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
          <AlertDialogFooter className="project-dialog-footer">
            <AlertDialogCancel asChild>
              <Button type="button" variant="outline">Cancel</Button>
            </AlertDialogCancel>
            <AlertDialogAction
              asChild
              onClick={(event) => {
                event.preventDefault()
                void deleteProject()
              }}
            >
              <Button type="button" variant="destructive">Delete Project</Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export default App
