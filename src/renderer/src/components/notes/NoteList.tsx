import { useMemo } from 'react'
import { Box, chakra, Flex, IconButton, Input, Spinner, Stack, Text } from '@chakra-ui/react'
import { LuPaperclip, LuPin, LuPlus, LuSearch, LuSquareCheck, LuX } from 'react-icons/lu'
import { todayKey } from '@shared/date'
import type { Note } from '@shared/types'
import { shortDate } from '../../lib/dates'
import { markdownToText, noteFiles, searchable, taskCount } from '../../lib/noteFiles'
import { iconButton, kicker } from '../../theme/styles'

/** "Just now", "12 min ago", "14:05", "Yesterday", "Mon", "3. okt." */
function when(iso: string): string {
  const date = new Date(iso)
  const minutes = (Date.now() - date.getTime()) / 60_000
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${Math.floor(minutes)} min ago`
  if (todayKey(date) === todayKey()) return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days === 1) return 'Yesterday'
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'short' })
  return shortDate(date)
}

/** Pinned first, then the latest edit. */
export function orderNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
}

interface Row {
  note: Note
  heading: string
  preview: string
  tasks: { done: number; total: number }
  files: number
  /** Accent-free lowercase title and text, for search. */
  haystack: string
}

function toRow(note: Note): Row {
  const text = markdownToText(note.body)
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const heading = note.title || lines.shift() || 'Untitled'
  return {
    note,
    heading,
    preview: lines.slice(0, 2).join(' · '),
    tasks: taskCount(note.body),
    files: noteFiles(note.body).length,
    haystack: searchable(`${note.title}\n${text}`)
  }
}

interface Props {
  notes: Note[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  openId: string | null
  query: string
  onQuery: (query: string) => void
  onOpen: (note: Note) => void
  onNew: () => void
  searchRef: React.RefObject<HTMLInputElement | null>
}

function NoteRow({ row, open, onOpen }: { row: Row; open: boolean; onOpen: () => void }): React.JSX.Element {
  const { note, tasks } = row
  return (
    <chakra.button
      type="button"
      onClick={onOpen}
      aria-current={open ? 'true' : undefined}
      position="relative"
      display="block"
      w="full"
      textAlign="left"
      px="3.5"
      py="3"
      borderRadius="12px"
      cursor="pointer"
      bg={open ? 'app.surface' : 'transparent'}
      boxShadow={open ? 'app' : 'none'}
      transition="background-color 120ms ease"
      _hover={{ bg: open ? 'app.surface' : 'app.surfaceHover' }}
      // The open note's edge: the app's gradient tick.
      _before={{
        content: '""',
        position: 'absolute',
        left: '0',
        top: '14px',
        bottom: '14px',
        w: '3px',
        borderRadius: 'full',
        bgImage: 'var(--app-gradient)',
        opacity: open ? 1 : 0
      }}
    >
      <Flex align="center" gap="1.5">
        {note.pinned && (
          <Box as="span" color="app.accent" fontSize="12px" flexShrink="0" aria-label="Pinned">
            <LuPin />
          </Box>
        )}
        <Text flex="1" fontSize="14px" fontWeight="650" color="app.text" truncate>
          {row.heading}
        </Text>
        <Text fontSize="11.5px" color="app.textFaint" flexShrink="0">
          {when(note.updatedAt)}
        </Text>
      </Flex>
      {row.preview && (
        <Text mt="1" fontSize="12.5px" lineHeight="1.45" color="app.textMuted" lineClamp="2">
          {row.preview}
        </Text>
      )}
      {(tasks.total > 0 || row.files > 0) && (
        <Flex mt="2" gap="3" fontSize="11.5px" color="app.textFaint" align="center">
          {tasks.total > 0 && (
            <Flex align="center" gap="1" color={tasks.done === tasks.total ? 'app.success' : undefined}>
              <LuSquareCheck />
              {tasks.done}/{tasks.total}
            </Flex>
          )}
          {row.files > 0 && (
            <Flex align="center" gap="1">
              <LuPaperclip />
              {row.files}
            </Flex>
          )}
        </Flex>
      )}
    </chakra.button>
  )
}

/** The left column of the notes workspace: search, then pinned notes, then the rest. */
export default function NoteList({
  notes,
  status,
  openId,
  query,
  onQuery,
  onOpen,
  onNew,
  searchRef
}: Props): React.JSX.Element {
  const rows = useMemo(() => orderNotes(notes).map(toRow), [notes])
  const needle = searchable(query.trim())
  const shown = needle ? rows.filter((row) => row.haystack.includes(needle)) : rows
  const pinned = shown.filter((row) => row.note.pinned)
  const rest = shown.filter((row) => !row.note.pinned)

  const group = (label: string | null, items: Row[]): React.ReactNode =>
    items.length > 0 && (
      <Stack gap="0.5">
        {label && (
          <Text {...kicker} px="3.5" pt="2" pb="1">
            {label}
          </Text>
        )}
        {items.map((row) => (
          <NoteRow key={row.note.id} row={row} open={row.note.id === openId} onOpen={() => onOpen(row.note)} />
        ))}
      </Stack>
    )

  return (
    <Flex direction="column" h="full" minH="0">
      <Flex gap="2" px="3" pt="1" pb="3" align="center">
        <Flex
          flex="1"
          align="center"
          gap="2"
          h="38px"
          px="3"
          bg="app.surface"
          borderWidth="1px"
          borderColor="app.border"
          borderRadius="full"
          color="app.textFaint"
          _focusWithin={{ borderColor: 'app.accent', boxShadow: '0 0 0 3px var(--app-accent-subtle)' }}
        >
          <LuSearch />
          <Input
            ref={searchRef}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && onQuery('')}
            placeholder="Search notes"
            aria-label="Search notes"
            title="Search notes (Ctrl+F)"
            flex="1"
            h="full"
            p="0"
            border="none"
            bg="transparent"
            fontSize="14px"
            color="app.text"
            _placeholder={{ color: 'app.textFaint' }}
            _focusVisible={{ outline: 'none', boxShadow: 'none' }}
          />
          {query && (
            <chakra.button
              type="button"
              aria-label="Clear search"
              onClick={() => onQuery('')}
              cursor="pointer"
              display="flex"
            >
              <LuX />
            </chakra.button>
          )}
        </Flex>
        <IconButton
          aria-label="New note"
          title="New note (Ctrl+N)"
          size="sm"
          {...iconButton}
          color="app.accentFg"
          bgImage="var(--app-gradient)"
          borderRadius="full"
          _hover={{ filter: 'brightness(1.08)' }}
          onClick={onNew}
        >
          <LuPlus />
        </IconButton>
      </Flex>

      <Box flex="1" minH="0" overflowY="auto" px="2" pb="4">
        {status === 'loading' && (
          <Flex justify="center" py="10">
            <Spinner color="app.accent" />
          </Flex>
        )}
        {status === 'ready' && rows.length === 0 && (
          <Text px="3.5" py="6" fontSize="13px" color="app.textFaint">
            No notes yet. Start one with + or Ctrl+N.
          </Text>
        )}
        {needle && shown.length === 0 && rows.length > 0 && (
          <Text px="3.5" py="6" fontSize="13px" color="app.textFaint">
            Nothing matches “{query.trim()}”.
          </Text>
        )}
        <Stack gap="3">
          {group(pinned.length > 0 ? 'Pinned' : null, pinned)}
          {group(pinned.length > 0 && rest.length > 0 ? 'Notes' : null, rest)}
        </Stack>
      </Box>
    </Flex>
  )
}
