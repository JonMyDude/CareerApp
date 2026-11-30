import { useCallback, useEffect, useRef, useState } from 'react'
import { Box, Flex, useBreakpointValue } from '@chakra-ui/react'
import type { Note } from '@shared/types'
import ErrorBanner from '../components/ErrorBanner'
import NoteEditor, { NoNote, type NoteEditorHandle } from '../components/notes/NoteEditor'
import NoteList, { orderNotes } from '../components/notes/NoteList'
import { useBackToClose } from '../lib/backButton'
import { useNavStore } from '../store/useNavStore'
import { useNotesStore } from '../store/useNotesStore'

/**
 * A notes workspace rather than a page: the list on the left, the open note
 * filling the rest, its contents and files beside it when there is room.
 * Expanded, the rail and the list step aside. On a phone the list and the
 * note take turns, and an open note has the whole screen.
 *
 * Unlike the other tabs it doesn't use Page: it fills the window edge to edge.
 */
export default function NotesTab(): React.JSX.Element {
  const notes = useNotesStore((state) => state.notes)
  const status = useNotesStore((state) => state.status)
  const error = useNotesStore((state) => state.error)
  const load = useNotesStore((state) => state.load)
  const setError = useNotesStore((state) => state.setError)
  const active = useNavStore((state) => state.tab === 'notes')
  const focus = useNavStore((state) => state.focus)
  const setFocus = useNavStore((state) => state.setFocus)
  const wide = useBreakpointValue({ base: false, md: true }) ?? false
  const roomy = useBreakpointValue({ base: false, xl: true }) ?? false

  const [openId, setOpenId] = useState<string | null>(null)
  /** Bumped for every note opened, so each gets a fresh editor; null while none is open. */
  const [session, setSession] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const editor = useRef<NoteEditorHandle>(null)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void load()
  }, [load])

  const open = useCallback(
    async (note: Note | null) => {
      // The note on screen is saved before another takes its place.
      await editor.current?.flush()
      setOpenId(note?.id ?? null)
      setSession((count) => (count ?? 0) + 1)
      // A phone gives an open note the whole screen.
      if (!wide) setFocus(true)
    },
    [wide, setFocus]
  )

  const close = useCallback(async () => {
    await editor.current?.flush()
    setSession(null)
    setOpenId(null)
    setFocus(false)
  }, [setFocus])

  // A note another tab asked for (an essay, "Save to notes") opens first.
  const opening = useNotesStore((state) => state.opening)
  // A wide window opens the top note by itself, the first time the tab shows.
  const started = useRef(false)
  useEffect(() => {
    if (status !== 'ready' || !active) return
    if (opening) {
      started.current = true
      useNotesStore.setState({ opening: null })
      const asked = notes.find((note) => note.id === opening)
      if (asked) void open(asked)
      return
    }
    if (started.current || !wide) return
    started.current = true
    const first = orderNotes(notes)[0]
    if (first) void open(first)
  }, [status, wide, active, notes, open, opening])

  // Back on a phone: from the note to the list.
  useBackToClose(!wide && session !== null, () => void close())

  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent): void => {
      // A menu that took Escape has stopped it already.
      if (event.key === 'Escape' && focus && wide && !event.defaultPrevented) {
        setFocus(false)
        return
      }
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key === 'n') void open(null)
      else if (key === 'e' && wide) setFocus(!focus)
      else if (key === 'f' && wide) {
        setFocus(false)
        // After the list is back on screen.
        requestAnimationFrame(() => search.current?.focus())
      } else if (key === 's') void editor.current?.flush()
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active, focus, wide, open, setFocus])

  const note = notes.find((item) => item.id === openId) ?? null
  const showList = wide ? !focus : session === null

  return (
    <Flex direction="column" h="full" minH="0">
      {error && (
        <Box px="4" py="2">
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        </Box>
      )}
      <Flex flex="1" minH="0" borderTopWidth={{ base: '0', md: '1px' }} borderColor="app.border">
        {showList && (
          <Box
            w={{ base: 'full', md: '300px' }}
            flexShrink="0"
            pt="3"
            bg="app.noteSidebar"
            borderRightWidth={{ base: '0', md: '1px' }}
            borderColor="app.border"
          >
            <NoteList
              notes={notes}
              status={status}
              openId={openId}
              query={query}
              onQuery={setQuery}
              onOpen={(item) => void open(item)}
              onNew={() => void open(null)}
              searchRef={search}
            />
          </Box>
        )}
        {(wide || session !== null) && (
          <Box flex="1" minW="0">
            {session === null ? (
              <NoNote onNew={() => void open(null)} />
            ) : (
              <NoteEditor
                key={session}
                ref={editor}
                note={note}
                expanded={focus}
                onToggleExpand={wide ? () => setFocus(!focus) : undefined}
                onSaved={(saved) => setOpenId(saved.id)}
                onDeleted={() => {
                  const next = orderNotes(useNotesStore.getState().notes)[0]
                  if (wide && next) void open(next)
                  else void close()
                }}
                onBack={wide ? undefined : () => void close()}
                showPanel={wide && (roomy || focus)}
              />
            )}
          </Box>
        )}
      </Flex>
    </Flex>
  )
}
