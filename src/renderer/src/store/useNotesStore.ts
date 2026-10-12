import { create } from 'zustand'
import type { Note, NoteInput } from '@shared/types'
import { ipcErrorMessage } from './ipcError'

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

  setError: (error) => set({ error })
}))
