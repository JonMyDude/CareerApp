import { useState } from 'react'
import { Button, chakra, Flex, Text } from '@chakra-ui/react'
import { LuFileText, LuInbox, LuNotebookPen } from 'react-icons/lu'
import { INBOX_TITLE, type Note } from '@shared/types'
import { useNotesStore } from '../store/useNotesStore'
import { quietButton } from '../theme/styles'
import PopMenu from './PopMenu'

const WORDS = {
  en: { save: 'Save to notes', saved: 'Saved to', untitled: 'Untitled' },
  sl: { save: 'Shrani v zapiske', saved: 'Shranjeno v', untitled: 'Brez naslova' }
}

/**
 * Adds something worth keeping to a note: the Inbox (made on first use) or
 * one of the latest notes. Appended in the cloud, so an open editor just
 * picks it up.
 */
export default function SaveToNote({
  markdown,
  sl = false
}: {
  /** Made when a note is picked, from what is on screen then. */
  markdown: () => string
  /** Slovenian words, for the quiz and Matura. */
  sl?: boolean
}): React.JSX.Element {
  const words = WORDS[sl ? 'sl' : 'en']
  const notes = useNotesStore((state) => state.notes)
  const append = useNotesStore((state) => state.append)
  const openNote = useNotesStore((state) => state.openNote)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const [saved, setSaved] = useState<Note | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function saveTo(id: string | null): Promise<void> {
    try {
      setSaved(await append(id, markdown()))
      setError(null)
    } catch (failure) {
      setError((failure as Error).message)
    }
  }

  // The notes store is newest first.
  const recent = notes.filter((note) => note.title !== INBOX_TITLE).slice(0, 5)

  return (
    <Flex align="center" gap="2" wrap="wrap" data-save-to-note>
      <Button
        h="32px"
        px="2.5"
        gap="1.5"
        fontSize="13px"
        {...quietButton}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setAt({ x: box.left, y: box.bottom + 6 })
        }}
      >
        <LuNotebookPen /> {words.save}
      </Button>
      {saved && (
        <Text fontSize="12.5px" color="app.textMuted">
          {words.saved}{' '}
          <chakra.button
            type="button"
            color="app.accent"
            fontWeight="600"
            cursor="pointer"
            onClick={() => openNote(saved.id)}
          >
            {saved.title || words.untitled}
          </chakra.button>
        </Text>
      )}
      {error && (
        <Text fontSize="12.5px" color="app.danger">
          {error}
        </Text>
      )}
      <PopMenu
        label={words.save}
        at={at}
        onClose={() => setAt(null)}
        items={[
          { label: INBOX_TITLE, icon: <LuInbox />, onSelect: () => void saveTo(null) },
          ...recent.map((note) => ({
            label: note.title || words.untitled,
            icon: <LuFileText />,
            onSelect: () => void saveTo(note.id)
          }))
        ]}
      />
    </Flex>
  )
}
