import { create } from 'zustand'
import type { Exam, ExamInput } from '@shared/types'
import { ipcErrorMessage } from './ipcError'

/** The exam calendar on the Quiz tab. The quiz reads it to aim a round at what a test covers. */

interface ExamsState {
  exams: Exam[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  load: () => Promise<void>
  refresh: () => Promise<void>
  /** Adds when `id` is null. Rejects (after setting `error`) on failure. */
  save: (id: string | null, input: ExamInput) => Promise<Exam>
  remove: (id: string) => Promise<void>
  clearError: () => void
}

const byDate = (exams: Exam[]): Exam[] => [...exams].sort((a, b) => a.date.localeCompare(b.date))

export const useExamsStore = create<ExamsState>((set, get) => ({
  exams: [],
  status: 'idle',
  error: null,

  load: async () => {
    set({ status: 'loading', error: null })
    try {
      set({ exams: await window.api.exams.list(), status: 'ready' })
    } catch (error) {
      set({ status: 'error', error: ipcErrorMessage(error) })
    }
  },

  refresh: async () => {
    if (get().status !== 'ready') return
    try {
      set({ exams: await window.api.exams.list() })
    } catch {
      // Offline for a moment: keep what is on screen.
    }
  },

  save: async (id, input) => {
    try {
      const saved = await window.api.exams.save(id, input)
      set({ exams: byDate([...get().exams.filter((exam) => exam.id !== saved.id), saved]), error: null })
      return saved
    } catch (error) {
      set({ error: ipcErrorMessage(error) })
      throw error
    }
  },

  remove: async (id) => {
    const previous = get().exams
    set({ exams: previous.filter((exam) => exam.id !== id), error: null })
    try {
      await window.api.exams.remove(id)
    } catch (error) {
      set({ exams: previous, error: ipcErrorMessage(error) })
    }
  },

  clearError: () => set({ error: null })
}))
