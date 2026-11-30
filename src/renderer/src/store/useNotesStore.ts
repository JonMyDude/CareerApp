import { create } from 'zustand'
import type { Note, NoteInput } from '@shared/types'
import { ipcErrorMessage } from './ipcError'
import { useNavStore } from './useNavStore'

/**
 * The notes list. The open note's text lives in its editor until it's saved,
 * so a refresh never overwrites what is being typed.
 */

interface NotesState {
  notes: Note[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  load: () => Promise<void>
  /** Re-read without a spinner, e.g. when the window regains focus. */
  refresh: () => Promise<void>
  /** Creates when `id` is null. Resolves with the saved note; rejects (after setting `error`) on failure. */
  save: (id: string | null, input: NoteInput) => Promise<Note>
  remove: (id: string) => Promise<void>
  /** Markdown added to the end of a note, or of the Inbox (id null). Rejects with a readable message. */
  append: (id: string | null, markdown: string) => Promise<Note>
  /** A note another tab wants shown; the Notes tab opens it and clears this. */
  opening: string | null
  /** Switches to the Notes tab with this note open. */
  openNote: (id: string) => void
  setError: (error: string | null) => void
}

const newestFirst = (notes: Note[]): Note[] => [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

export const useNotesStore = create<NotesState>((set, get) => ({
  notes: [],
  status: 'idle',
  error: null,

  load: async () => {
    set({ status: 'loading', error: null })
    try {
      set({ notes: await window.api.notes.list(), status: 'ready' })
    } catch (error) {
      set({ status: 'error', error: ipcErrorMessage(error) })
    }
  },

  refresh: async () => {
    if (get().status !== 'ready') return
    try {
      set({ notes: await window.api.notes.list() })
    } catch {
      // Offline for a moment: keep what is on screen.
    }
  },

  save: async (id, input) => {
    try {
      const saved = await window.api.notes.save(id, input)
      set({ notes: newestFirst([saved, ...get().notes.filter((note) => note.id !== saved.id)]), error: null })
      return saved
    } catch (error) {
      set({ error: ipcErrorMessage(error) })
      throw error
    }
  },

  remove: async (id) => {
    set({ error: null })
    const previous = get().notes
    set({ notes: previous.filter((note) => note.id !== id) })
    try {
      await window.api.notes.remove(id)
    } catch (error) {
      set({ notes: previous, error: ipcErrorMessage(error) })
    }
  },

  append: async (id, markdown) => {
    try {
      const saved = await window.api.notes.append(id, markdown)
      set({ notes: newestFirst([saved, ...get().notes.filter((note) => note.id !== saved.id)]) })
      return saved
    } catch (error) {
      throw new Error(ipcErrorMessage(error))
    }
  },

  opening: null,
  openNote: (id) => {
    set({ opening: id })
    useNavStore.getState().setTab('notes')
  },

  setError: (error) => set({ error })
}))
