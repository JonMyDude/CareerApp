import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Box, Button, chakra, Flex, IconButton, Spinner, Stack, Text } from '@chakra-ui/react'
import {
  LuArrowLeft,
  LuCheck,
  LuCopy,
  LuDownload,
  LuExternalLink,
  LuFileText,
  LuFolderOpen,
  LuMaximize2,
  LuMinimize2,
  LuMonitor,
  LuPaperclip,
  LuPin,
  LuPinOff,
  LuShare,
  LuSparkles,
  LuTrash2,
  LuX
} from 'react-icons/lu'
import { createQueue } from '@shared/queue'
import type { Note, NoteInput, WritingFeedback } from '@shared/types'
import { shortDate } from '../../lib/dates'
import { exportNote, type ExportFormat } from '../../lib/noteExport'
import {
  isAttachment,
  isPcFile,
  markdownToText,
  noteFiles,
  openFileLink,
  pcFileMarkdown,
  pcPath,
  taskCount,
  uploadAttachment,
  type NoteFile
} from '../../lib/noteFiles'
import { ipcErrorMessage } from '../../store/ipcError'
import { useMaturaStore } from '../../store/useMaturaStore'
import { useNavStore } from '../../store/useNavStore'
import { useNotesStore } from '../../store/useNotesStore'
import { refreshUsage } from '../../store/useUsageStore'
import { gradientFill, iconButton, kicker } from '../../theme/styles'
import ConfirmDelete from '../ConfirmDelete'
import PopMenu, { type PopMenuItem } from '../PopMenu'
import EssayFeedback from './EssayFeedback'
import type { EditorApi } from './MarkdownEditor'

// The editor and everything it brings (ProseMirror, CodeMirror, KaTeX) load on first use.
const MarkdownEditor = lazy(() => import('./MarkdownEditor'))

export interface NoteEditorHandle {
  /** Saves now if anything changed; resolves once it's stored (or failed). */
  flush: () => Promise<void>
}

type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed'

interface Props {
  /** null: a new note, stored on the first change. */
  note: Note | null
  expanded: boolean
  /** Left out on a phone, where an open note always fills the screen. */
  onToggleExpand?: () => void
  /** Every save, so the list follows; a new note gets its id here. */
  onSaved: (note: Note) => void
  onDeleted: () => void
  /** Phone: back to the list. */
  onBack?: () => void
  /** Room for the contents and files column. */
  showPanel: boolean
  ref?: React.Ref<NoteEditorHandle>
}

/** Typing pauses this long before a save. */
const AUTOSAVE_MS = 800

const EXPORTS: { format: ExportFormat; label: string; hint: string; desktopOnly?: boolean }[] = [
  { format: 'pdf', label: 'PDF', hint: '.pdf', desktopOnly: true },
  { format: 'docx', label: 'Word document', hint: '.docx' },
  { format: 'md', label: 'Markdown', hint: '.md' },
  { format: 'txt', label: 'Plain text', hint: '.txt' }
]

const toolButton = { size: 'sm', ...iconButton, color: 'app.textMuted' } as const

function DropZone({
  icon,
  title,
  text,
  onFiles
}: {
  icon: React.ReactNode
  title: string
  text: string
  onFiles: (files: File[]) => void
}): React.JSX.Element {
  const [over, setOver] = useState(false)
  return (
    <Flex
      direction="column"
      align="center"
      justify="center"
      gap="2"
      flex="1"
      maxW="300px"
      h="190px"
      p="5"
      textAlign="center"
      borderWidth="2px"
      borderStyle="dashed"
      borderColor={over ? 'app.accent' : 'app.borderStrong'}
      borderRadius="18px"
      bg={over ? 'app.accentSubtle' : 'app.surface'}
      boxShadow="var(--app-menu-shadow)"
      transition="all 120ms ease"
      onDragOver={(event) => {
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setOver(false)
        onFiles([...event.dataTransfer.files])
      }}
    >
      <Box fontSize="26px" color="app.accent" pointerEvents="none">
        {icon}
      </Box>
      <Text fontWeight="700" color="app.text" pointerEvents="none">
        {title}
      </Text>
      <Text fontSize="12.5px" color="app.textMuted" pointerEvents="none">
        {text}
      </Text>
    </Flex>
  )
}

function Panel({
  headings,
  files,
  tasks,
  onHeading,
  onOpen,
  onMenu
}: {
  headings: { text: string; level: number; id: string }[]
  files: NoteFile[]
  tasks: { done: number; total: number }
  onHeading: (id: string) => void
  onOpen: (url: string) => void
  onMenu: (url: string, at: { x: number; y: number }) => void
}): React.JSX.Element {
  const top = Math.min(...headings.map((heading) => heading.level))
  return (
    <Stack as="aside" gap="6" w="230px" flexShrink="0" py="6" pr="5" overflowY="auto" aria-label="About this note">
      {tasks.total > 0 && (
        <Box>
          <Text {...kicker} mb="2">
            Checklist
          </Text>
          <Text fontSize="13px" color="app.textMuted" mb="2">
            {tasks.done} of {tasks.total} done
          </Text>
          <Box h="6px" borderRadius="full" bg="app.border" overflow="hidden">
            <Box
              h="full"
              borderRadius="full"
              {...gradientFill}
              w={`${(tasks.done / tasks.total) * 100}%`}
              transition="width 200ms ease"
            />
          </Box>
        </Box>
      )}
      {headings.length > 0 && (
        <Box>
          <Text {...kicker} mb="2">
            Contents
          </Text>
          <Stack gap="0.5">
            {headings.map((heading) => (
              <chakra.button
                key={heading.id}
                type="button"
                onClick={() => onHeading(heading.id)}
                textAlign="left"
                fontSize="13px"
                lineHeight="1.4"
                py="1"
                pl={`${(heading.level - top) * 12}px`}
                color={heading.level === top ? 'app.text' : 'app.textMuted'}
                fontWeight={heading.level === top ? '600' : '400'}
                cursor="pointer"
                _hover={{ color: 'app.accent' }}
              >
                <Text as="span" lineClamp="2">
                  {heading.text}
                </Text>
              </chakra.button>
            ))}
          </Stack>
        </Box>
      )}
      {files.length > 0 && (
        <Box>
          <Text {...kicker} mb="2">
            Files
          </Text>
          <Stack gap="1">
            {files.map((file) => (
              <chakra.button
                key={file.url}
                type="button"
                title={file.kind === 'pc' ? pcPath(file.url) : `${file.name} — attached to this note`}
                onClick={() => onOpen(file.url)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  onMenu(file.url, { x: event.clientX, y: event.clientY })
                }}
                display="flex"
                alignItems="center"
                gap="2"
                px="2"
                py="1.5"
                borderRadius="8px"
                fontSize="13px"
                color="app.text"
                textAlign="left"
                cursor="pointer"
                _hover={{ bg: 'app.surfaceHover' }}
              >
                <Box as="span" color={file.kind === 'pc' ? 'app.success' : 'app.accent'} flexShrink="0" display="flex">
                  {file.kind === 'pc' ? <LuMonitor /> : <LuPaperclip />}
                </Box>
                <Text as="span" truncate>
                  {file.name}
                </Text>
              </chakra.button>
            ))}
          </Stack>
        </Box>
      )}
    </Stack>
  )
}

/**
 * One open note: its title, the Markdown editor, and everything around it.
 * Changes save themselves a moment after typing stops, and before another
 * note opens.
 */
export default function NoteEditor({
  note,
  expanded,
  onToggleExpand,
  onSaved,
  onDeleted,
  onBack,
  showPanel,
  ref
}: Props): React.JSX.Element {
  const save = useNotesStore((state) => state.save)
  const remove = useNotesStore((state) => state.remove)
  const setError = useNotesStore((state) => state.setError)
  const desktop = window.api.platform === 'desktop'
  const files = window.api.files

  const [title, setTitle] = useState(note?.title ?? '')
  const [body, setBody] = useState(note?.body ?? '')
  const [api, setApi] = useState<EditorApi | null>(null)
  const [state, setState] = useState<SaveState>('saved')
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [headings, setHeadings] = useState<{ text: string; level: number; id: string }[]>([])
  const [menu, setMenu] = useState<{ url: string; at: { x: number; y: number } } | null>(null)
  const [exportAt, setExportAt] = useState<{ x: number; y: number } | null>(null)
  const [dropping, setDropping] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [feedback, setFeedback] = useState<WritingFeedback | null>(null)

  /** The note's id once it exists in the cloud. */
  const id = useRef(note?.id ?? null)
  /** What the cloud holds, to tell whether anything changed. */
  const saved = useRef<NoteInput>({ title: note?.title ?? '', body: note?.body ?? '' })
  /** The last updatedAt this screen knows of; a different one came from elsewhere. */
  const known = useRef(note?.updatedAt ?? '')
  const titleNow = useRef(title)
  const bodyNow = useRef(body)
  const apiNow = useRef(api)
  const timer = useRef<number | undefined>(undefined)
  /** Deleted: nothing may save it back to life. */
  const gone = useRef(false)
  const dragDepth = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const attachInput = useRef<HTMLInputElement>(null)
  const linkInput = useRef<HTMLInputElement>(null)
  const onSavedNow = useRef(onSaved)
  const queue = useMemo(() => createQueue(), [])

  useEffect(() => {
    titleNow.current = title
    apiNow.current = api
    onSavedNow.current = onSaved
  })

  const current = (): NoteInput => ({
    title: titleNow.current.trim(),
    body: apiNow.current?.markdown() ?? bodyNow.current
  })

  const accept = useCallback((result: Note, input: NoteInput) => {
    id.current = result.id
    known.current = result.updatedAt
    saved.current = { title: input.title, body: input.body }
    onSavedNow.current(result)
  }, [])

  /** Stores the note, creating it if it's new. A note deleted elsewhere meanwhile comes back as a new one. */
  const store = useCallback(
    async (input: NoteInput): Promise<Note> => {
      try {
        return await save(id.current, input)
      } catch (error) {
        if (!id.current || !/no longer exists/.test(ipcErrorMessage(error))) throw error
        id.current = null
        return save(null, input)
      }
    },
    [save]
  )

  const flush = useCallback(
    (): Promise<void> =>
      queue(async () => {
        window.clearTimeout(timer.current)
        if (gone.current) return
        const input = current()
        const unchanged = input.title === saved.current.title && input.body === saved.current.body
        // A new note with nothing in it isn't worth keeping.
        if (unchanged || (id.current === null && !input.title && !input.body.trim())) {
          setState('saved')
          return
        }
        setState('saving')
        try {
          accept(await store(input), input)
          const after = current()
          // Typing may have gone on during the save.
          setState(after.title === saved.current.title && after.body === saved.current.body ? 'saved' : 'unsaved')
        } catch {
          setState('failed')
        }
      }),
    [queue, store, accept]
  )

  useImperativeHandle(ref, () => ({ flush }), [flush])

  const changed = useCallback(() => {
    setState('unsaved')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), AUTOSAVE_MS)
  }, [flush])

  // Leaving the window or the app saves at once.
  useEffect(() => {
    const now = (): void => void flush()
    window.addEventListener('blur', now)
    document.addEventListener('visibilitychange', now)
    return () => {
      window.removeEventListener('blur', now)
      document.removeEventListener('visibilitychange', now)
    }
  }, [flush])

  // Changed on another device: shown here, unless there are edits here not yet saved.
  useEffect(() => {
    if (!note || !api || note.updatedAt === known.current || state !== 'saved') return
    known.current = note.updatedAt
    setTitle(note.title)
    api.replace(note.body)
    // The editor may tidy the Markdown; its version is the baseline.
    saved.current = { title: note.title, body: api.markdown() }
  }, [note, api, state])

  const ensureId = async (): Promise<string> => {
    await flush()
    if (id.current) return id.current
    return queue(async () => {
      const input = current()
      accept(await store(input), input)
      return id.current as string
    })
  }

  const run = async (task: () => Promise<unknown>): Promise<void> => {
    try {
      await task()
    } catch (error) {
      setError(ipcErrorMessage(error))
    }
  }

  async function attach(list: File[]): Promise<void> {
    if (list.length === 0) return
    await run(async () => {
      const noteId = await ensureId()
      try {
        for (const [index, file] of list.entries()) {
          setBusy(`Uploading ${file.name}${list.length > 1 ? ` (${index + 1} of ${list.length})` : ''}…`)
          const markdown = await uploadAttachment(noteId, file)
          // Each goes in as soon as it's up, so a later failure loses nothing before it.
          apiNow.current?.insert(markdown, !markdown.startsWith('!'))
        }
      } finally {
        setBusy(null)
      }
    })
  }

  async function linkPcFiles(list: File[]): Promise<void> {
    if (!files || list.length === 0) return
    await run(async () => {
      const links = await files.linksFor(list)
      if (links.length > 0) apiNow.current?.insert(pcFileMarkdown(links), true)
    })
  }

  async function uploadImage(file: File): Promise<string> {
    const markdown = await uploadAttachment(await ensureId(), file)
    // Just the URL out of `![1.00](url)`: the image block puts it in itself.
    return markdown.slice(markdown.indexOf('](') + 2, -1)
  }

  async function exportAs(format: ExportFormat): Promise<void> {
    const editor = apiNow.current
    if (!editor) return
    await flush()
    setBusy('Exporting…')
    await run(async () => {
      const result = await exportNote(format, {
        title: titleNow.current.trim(),
        markdown: editor.markdown(),
        parse: editor.parse
      })
      if (result.saved) setNotice(`Exported ${result.fileName}`)
    })
    setBusy(null)
  }

  useEffect(() => {
    if (!notice) return
    const clear = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(clear)
  }, [notice])

  async function togglePin(): Promise<void> {
    await flush()
    await run(() =>
      queue(async () => {
        const input = { ...current(), pinned: !note?.pinned }
        accept(await store(input), input)
      })
    )
  }

  async function deleteNote(): Promise<void> {
    gone.current = true
    window.clearTimeout(timer.current)
    // After any save already under way, or that one would bring it back.
    await queue(async () => {})
    if (id.current) await remove(id.current)
    onDeleted()
  }

  const menuItems = (url: string): PopMenuItem[] => {
    const items: PopMenuItem[] = []
    if (isPcFile(url)) {
      if (files) {
        items.push(
          { label: 'Open', icon: <LuExternalLink />, onSelect: () => void run(() => files.open(url)) },
          { label: 'Show in Explorer', icon: <LuFolderOpen />, onSelect: () => void run(() => files.reveal(url)) }
        )
      }
      items.push({
        label: 'Copy path',
        icon: <LuCopy />,
        onSelect: () => void run(() => navigator.clipboard.writeText(pcPath(url)))
      })
    } else {
      items.push({
        label: files ? 'Open' : 'Download',
        icon: <LuExternalLink />,
        onSelect: () => void run(() => openFileLink(url))
      })
      if (files)
        items.push({ label: 'Save a copy…', icon: <LuDownload />, onSelect: () => void run(() => files.saveCopy(url)) })
    }
    items.push({
      label: 'Remove from note',
      icon: <LuX />,
      danger: true,
      onSelect: () => apiNow.current?.removeLinksTo(url)
    })
    return items
  }

  /** The link under the pointer, if it's one of ours (its address is in data-href: see MarkdownEditor). */
  const fileLinkAt = (target: EventTarget): string | null => {
    const url = (target as Element).closest?.('a[data-href]')?.getAttribute('data-href') ?? ''
    return isAttachment(url) || isPcFile(url) ? url : null
  }

  // A note linked to a Matura essay task ("Piši v zapiske") can be assessed against its criteria.
  const catalog = useMaturaStore((state) => state.catalog)
  const maturaId = useMemo(() => /\]\(matura:([a-z]{3}-[\d-]+)\)/.exec(body)?.[1], [body])
  const essayTask = maturaId ? catalog?.tasks.find((task) => task.id === maturaId && task.kind === 'essay') : undefined
  useEffect(() => {
    if (maturaId && !catalog && useMaturaStore.getState().loading === 'idle') void useMaturaStore.getState().load()
  }, [maturaId, catalog])

  async function assess(): Promise<void> {
    if (!essayTask) return
    await flush()
    setBusy('Ocenjujem esej po merilih…')
    await run(async () => {
      // The essay alone: without the link back to its task.
      const text = markdownToText(current().body.replace(/\[[^\]]*\]\(matura:[^)]+\)/g, ''))
      setFeedback(await window.api.matura.feedback(essayTask.id, text))
      refreshUsage()
    })
    setBusy(null)
  }

  const fileList = useMemo(() => noteFiles(body), [body])
  const tasks = useMemo(() => taskCount(body), [body])
  const words = useMemo(() => markdownToText(body).split(/\s+/).filter(Boolean).length, [body])
  const edited = note
    ? `Edited ${new Date(note.updatedAt).toDateString() === new Date().toDateString() ? new Date(note.updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : shortDate(new Date(note.updatedAt))}`
    : 'New note'
  const hasFiles = (event: React.DragEvent): boolean => event.dataTransfer.types.includes('Files')

  const status =
    state === 'failed' ? (
      <chakra.button type="button" onClick={() => void flush()} color="app.danger" fontWeight="600" cursor="pointer">
        Not saved · Retry
      </chakra.button>
    ) : (
      <Flex align="center" gap="1" color="app.textFaint">
        {state === 'saved' && <LuCheck />}
        {state === 'saving' ? 'Saving…' : state === 'unsaved' ? 'Editing' : 'Saved'}
      </Flex>
    )

  return (
    <Flex
      direction="column"
      h="full"
      minH="0"
      position="relative"
      bg="app.notePaper"
      onDragEnter={(event) => {
        if (!hasFiles(event)) return
        dragDepth.current++
        setDropping(true)
      }}
      onDragLeave={(event) => {
        if (!hasFiles(event) || --dragDepth.current > 0) return
        dragDepth.current = 0
        setDropping(false)
      }}
      onDragOver={(event) => hasFiles(event) && event.preventDefault()}
      onDrop={(event) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        dragDepth.current = 0
        setDropping(false)
      }}
    >
      {/* The toolbar: where the note stands, and what can be done with it. */}
      <Flex
        align="center"
        gap="1"
        h="52px"
        px={{ base: '2', md: '4' }}
        flexShrink="0"
        borderBottomWidth="1px"
        borderColor="app.border"
      >
        {onBack && (
          <IconButton aria-label="All notes" {...toolButton} onClick={onBack}>
            <LuArrowLeft />
          </IconButton>
        )}
        <Flex flex="1" minW="0" align="center" gap="3" fontSize="12.5px" px="1">
          {busy ? (
            <Text color="app.accent" fontWeight="600" truncate>
              {busy}
            </Text>
          ) : notice ? (
            <Flex align="center" gap="2" minW="0">
              <Text color="app.success" fontWeight="600" truncate>
                {notice}
              </Text>
              {desktop && (
                <chakra.button
                  type="button"
                  color="app.accent"
                  fontWeight="600"
                  cursor="pointer"
                  onClick={() => void window.api.export.reveal()}
                >
                  Show in folder
                </chakra.button>
              )}
            </Flex>
          ) : (
            status
          )}
        </Flex>

        <ConfirmDelete
          size="xs"
          confirming={confirmingDelete}
          onYes={() => void deleteNote()}
          onNo={() => setConfirmingDelete(false)}
        >
          <IconButton
            aria-label={note?.pinned ? 'Unpin' : 'Pin to the top'}
            title={note?.pinned ? 'Unpin' : 'Pin to the top'}
            {...toolButton}
            color={note?.pinned ? 'app.accent' : 'app.textMuted'}
            onClick={() => void togglePin()}
          >
            {note?.pinned ? <LuPinOff /> : <LuPin />}
          </IconButton>
          {essayTask && (
            <IconButton
              aria-label="Assess essay"
              title="Oceni esej po uradnih merilih (AI)"
              {...toolButton}
              color="app.accent"
              disabled={Boolean(busy)}
              onClick={() => void assess()}
            >
              <LuSparkles />
            </IconButton>
          )}
          <IconButton
            aria-label="Attach a file"
            title="Attach a file — a copy is stored with the note"
            {...toolButton}
            onClick={() => attachInput.current?.click()}
          >
            <LuPaperclip />
          </IconButton>
          {files && (
            <IconButton
              aria-label="Link a file on this PC"
              title="Link a file on this PC — opens the original"
              {...toolButton}
              onClick={() => linkInput.current?.click()}
            >
              <LuMonitor />
            </IconButton>
          )}
          <IconButton
            aria-label="Export"
            title="Export"
            {...toolButton}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              setExportAt({ x: box.right - 210, y: box.bottom + 6 })
            }}
          >
            {desktop ? <LuDownload /> : <LuShare />}
          </IconButton>
          {onToggleExpand && (
            <IconButton
              aria-label={expanded ? 'Exit expanded view' : 'Expand'}
              title={expanded ? 'Exit expanded view (Esc)' : 'Expand (Ctrl+E)'}
              {...toolButton}
              onClick={onToggleExpand}
            >
              {expanded ? <LuMinimize2 /> : <LuMaximize2 />}
            </IconButton>
          )}
          <IconButton
            aria-label="Delete note"
            title="Delete note"
            {...toolButton}
            _hover={{ bg: 'app.surfaceHover', color: 'app.danger' }}
            onClick={() => setConfirmingDelete(true)}
          >
            <LuTrash2 />
          </IconButton>
        </ConfirmDelete>
      </Flex>

      <Flex flex="1" minH="0">
        <Box ref={scroller} flex="1" minW="0" overflowY="auto">
          <Box
            maxW={expanded ? '820px' : '760px'}
            mx="auto"
            px={{ base: '4', md: '10' }}
            pt={{ base: '5', md: '9' }}
            pb="24"
          >
            <chakra.input
              value={title}
              onChange={(event) => {
                setTitle(event.target.value)
                changed()
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  api?.focus()
                }
              }}
              placeholder="Untitled"
              aria-label="Title"
              autoFocus={!note}
              spellCheck={false}
              maxLength={120}
              w="full"
              bg="transparent"
              border="none"
              outline="none"
              fontFamily="var(--app-font-serif)"
              fontSize={{ base: '30px', md: '38px' }}
              fontWeight="600"
              lineHeight="1.15"
              letterSpacing="-0.01em"
              color="app.text"
              _placeholder={{ color: 'app.textFaint' }}
            />
            <Flex mt="2" mb="2" gap="2" wrap="wrap" fontSize="12.5px" color="app.textFaint">
              <Text>{edited}</Text>
              <Text>·</Text>
              <Text>
                {words} {words === 1 ? 'word' : 'words'}
              </Text>
              {words > 200 && (
                <>
                  <Text>·</Text>
                  <Text>{Math.round(words / 220)} min read</Text>
                </>
              )}
              {tasks.total > 0 && (
                <>
                  <Text>·</Text>
                  <Text color={tasks.done === tasks.total ? 'app.success' : undefined}>
                    {tasks.done}/{tasks.total} done
                  </Text>
                </>
              )}
            </Flex>

            {feedback && <EssayFeedback feedback={feedback} onClose={() => setFeedback(null)} />}

            <Box
              className={files ? undefined : 'note-no-pc'}
              // Notes mix Slovenian and English: the spellchecker would underline half of every line.
              spellCheck={false}
              onClick={(event) => {
                // A Matura task: opens in its tab.
                const task = (event.target as Element).closest?.('a[data-href^="matura:"]')?.getAttribute('data-href')
                if (task) {
                  event.preventDefault()
                  useNavStore.getState().setTab('matura')
                  void useMaturaStore.getState().openTask(task.slice('matura:'.length))
                  return
                }
                const url = fileLinkAt(event.target)
                if (url) {
                  event.preventDefault()
                  void run(() => openFileLink(url))
                  return
                }
                const href = (event.target as Element).closest?.('a[href]')?.getAttribute('href') ?? ''
                // Web links open in the browser on Ctrl+click, as in any editor.
                if (/^https?:/i.test(href) && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault()
                  window.open(href, '_blank', 'noopener')
                }
              }}
              onContextMenu={(event) => {
                const url = fileLinkAt(event.target)
                if (!url) return
                event.preventDefault()
                setMenu({ url, at: { x: event.clientX, y: event.clientY } })
              }}
              onPasteCapture={(event) => {
                // A screenshot or a file copied in Explorer goes in as an attachment.
                // Anything with text (Word also puts a picture of it there) is a
                // text paste, left to the editor.
                const data = event.clipboardData
                const pasted = [...data.files]
                if (pasted.length === 0 || data.getData('text/plain') || data.getData('text/html')) return
                event.preventDefault()
                event.stopPropagation()
                void attach(pasted)
              }}
            >
              <Suspense
                fallback={
                  <Flex justify="center" py="10">
                    <Spinner color="app.accent" />
                  </Flex>
                }
              >
                <MarkdownEditor
                  initial={note?.body ?? ''}
                  onChange={(markdown) => {
                    bodyNow.current = markdown
                    setBody(markdown)
                    if (apiNow.current) setHeadings(apiNow.current.headings())
                    changed()
                  }}
                  onReady={(ready) => {
                    setApi(ready)
                    apiNow.current = ready
                    if (!ready) return
                    // The editor may tidy the Markdown as it loads it: that isn't an edit.
                    if (saved.current.body === (note?.body ?? ''))
                      saved.current = { ...saved.current, body: ready.markdown() }
                    setHeadings(ready.headings())
                  }}
                  onDispose={(markdown) => {
                    bodyNow.current = markdown
                    apiNow.current = null
                    void flush()
                  }}
                  uploadImage={uploadImage}
                />
              </Suspense>
            </Box>
          </Box>
        </Box>

        {showPanel && (
          <Panel
            headings={headings}
            files={fileList}
            tasks={tasks}
            onHeading={(headingId) =>
              scroller.current
                ?.querySelector(`[id="${CSS.escape(headingId)}"]`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
            onOpen={(url) => void run(() => openFileLink(url))}
            onMenu={(url, at) => setMenu({ url, at })}
          />
        )}
      </Flex>

      {dropping && (
        <Flex
          position="absolute"
          inset="0"
          zIndex="20"
          align="center"
          justify="center"
          gap="5"
          p="6"
          bg="var(--app-drop-veil)"
          backdropFilter="blur(3px)"
        >
          <DropZone
            icon={<LuPaperclip />}
            title="Attach a copy"
            text="Stored with the note, on every device"
            onFiles={(list) => {
              dragDepth.current = 0
              setDropping(false)
              void attach(list)
            }}
          />
          {files && (
            <DropZone
              icon={<LuMonitor />}
              title="Link the file on this PC"
              text="Opens the original where it is, right from the note"
              onFiles={(list) => {
                dragDepth.current = 0
                setDropping(false)
                void linkPcFiles(list)
              }}
            />
          )}
        </Flex>
      )}

      <input
        ref={attachInput}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const list = [...(event.target.files ?? [])]
          event.target.value = ''
          void attach(list)
        }}
      />
      <input
        ref={linkInput}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const list = [...(event.target.files ?? [])]
          event.target.value = ''
          void linkPcFiles(list)
        }}
      />

      <PopMenu
        label="File"
        at={menu?.at ?? null}
        items={menu ? menuItems(menu.url) : []}
        onClose={() => setMenu(null)}
      />
      <PopMenu
        label="Export as"
        at={exportAt}
        onClose={() => setExportAt(null)}
        items={EXPORTS.filter((option) => desktop || !option.desktopOnly).map((option) => ({
          label: option.label,
          hint: option.hint,
          icon: <LuFileText />,
          onSelect: () => void exportAs(option.format)
        }))}
      />
    </Flex>
  )
}

/** Shown where an editor would be when no note is open. */
export function NoNote({ onNew }: { onNew: () => void }): React.JSX.Element {
  return (
    <Flex
      h="full"
      direction="column"
      align="center"
      justify="center"
      gap="3"
      p="8"
      textAlign="center"
      bg="app.notePaper"
    >
      <Box fontSize="34px" color="app.textFaint">
        <LuFileText />
      </Box>
      <Text fontFamily="var(--app-font-serif)" fontSize="26px" fontWeight="600" color="app.text">
        Nothing open
      </Text>
      <Text fontSize="14px" color="app.textMuted" maxW="340px">
        Pick a note on the left, or start a new one. Type / in a note for headings, checklists, tables and more.
      </Text>
      <Button
        mt="2"
        h="40px"
        px="4"
        gap="2"
        {...gradientFill}
        color="app.accentFg"
        fontWeight="700"
        borderRadius="10px"
        onClick={onNew}
      >
        New note
      </Button>
    </Flex>
  )
}
