import { create } from 'zustand'
import {
  pickTasks,
  type MaturaCatalog,
  type MaturaHistory,
  type MaturaParams,
  type MaturaTask
} from '@shared/matura'
import { ipcErrorMessage } from './ipcError'

/**
 * The Matura tab: real past-paper tasks, one at a time, self-scored against
 * the official navodila. The catalog is fetched once per session; the history
 * (what was scored) lives in the cloud and is updated after every score.
 */

type Status = 'setup' | 'playing' | 'finished'

interface Setup {
  params: MaturaParams
  /** "Cela pola" counts down the real writing time. */
  timed: boolean
}

const SETUP_KEY = 'career-app:matura-setup'

const DEFAULT_SETUP: Setup = {
  params: { subject: 'mat', pola: 0, yearFrom: 0, yearTo: 9999, rok: 0, count: 5, mode: 'random', sitting: '' },
  timed: true
}

function loadSetup(): Setup {
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP_KEY) ?? 'null') as Partial<Setup> | null
    return { params: { ...DEFAULT_SETUP.params, ...saved?.params }, timed: saved?.timed ?? DEFAULT_SETUP.timed }
  } catch {
    return DEFAULT_SETUP
  }
}

function saveSetup(setup: Setup): void {
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify(setup))
  } catch {
    // Only a convenience: the setup still works for this session.
  }
}

interface MaturaState extends Setup {
  catalog: MaturaCatalog | null
  history: MaturaHistory
  loading: 'idle' | 'loading' | 'ready' | 'error'
  loadError: string | null

  status: Status
  tasks: MaturaTask[]
  index: number
  revealed: boolean
  /** Per task of the round: points once scored, null when skipped. */
  scores: (number | null | undefined)[]
  /** When the round started, for the "Cela pola" countdown. */
  startedAt: number | null
  /** A score that didn't reach the cloud. */
  error: string | null

  /** The catalog (first time only) and the latest history. */
  load: () => Promise<void>
  setParams: (patch: Partial<MaturaParams>) => void
  setTimed: (timed: boolean) => void
  /** A round from the setup's parameters. */
  start: () => void
  /** A round of exactly these tasks, e.g. one essay prompt. */
  startTasks: (tasks: MaturaTask[]) => void
  reveal: () => void
  /** Self-scored points for the task on screen, then on to the next. */
  score: (points: number) => void
  skip: () => void
  /** Stop here and see the round's result. */
  endRound: () => void
  reset: () => void
  /** Forgets every score, in the cloud and here. Rejects with a readable message. */
  resetHistory: () => Promise<void>
  clearError: () => void
}

export const useMaturaStore = create<MaturaState>((set, get) => {
  function advance(): void {
    const { index, tasks } = get()
    if (index + 1 < tasks.length) set({ index: index + 1, revealed: false })
    else set({ status: 'finished' })
  }

  return {
    ...loadSetup(),
    catalog: null,
    history: {},
    loading: 'idle',
    loadError: null,
    status: 'setup',
    tasks: [],
    index: 0,
    revealed: false,
    scores: [],
    startedAt: null,
    error: null,

    load: async () => {
      if (get().loading === 'loading') return
      set({ loading: 'loading', loadError: null })
      try {
        const [catalog, history] = await Promise.all([
          get().catalog ?? window.api.matura.catalog(),
          window.api.matura.history()
        ])
        set({ catalog, history, loading: 'ready' })
      } catch (error) {
        set({ loading: 'error', loadError: ipcErrorMessage(error) })
      }
    },

    setParams: (patch) => {
      const params = { ...get().params, ...patch }
      set({ params })
      saveSetup({ params, timed: get().timed })
    },

    setTimed: (timed) => {
      set({ timed })
      saveSetup({ params: get().params, timed })
    },

    start: () => {
      const { catalog, history, params } = get()
      get().startTasks(pickTasks(catalog?.tasks ?? [], history, params))
    },

    startTasks: (tasks) => {
      if (tasks.length === 0) return
      set({
        status: 'playing',
        tasks,
        index: 0,
        revealed: false,
        scores: tasks.map(() => undefined),
        startedAt: Date.now(),
        error: null
      })
    },

    reveal: () => set({ revealed: true }),

    score: (points) => {
      const { tasks, index, scores, history } = get()
      const task = tasks[index]
      if (!task || !get().revealed) return
      const at = new Date().toISOString()
      const previous = history[task.id]
      // Shown at once; the cloud's own record replaces it when it answers.
      set({
        scores: scores.map((value, position) => (position === index ? points : value)),
        history: {
          ...history,
          [task.id]: {
            last: points,
            best: Math.max(points, previous?.best ?? 0),
            max: task.points,
            attempts: (previous?.attempts ?? 0) + 1,
            at
          }
        }
      })
      void window.api.matura
        .record(task.id, points, task.points)
        .then((attempt) => set({ history: { ...get().history, [task.id]: attempt } }))
        .catch((error) => set({ error: `Točke niso shranjene: ${ipcErrorMessage(error)}` }))
      advance()
    },

    skip: () => {
      const { scores, index } = get()
      set({ scores: scores.map((value, position) => (position === index ? null : value)) })
      advance()
    },

    endRound: () => set({ status: 'finished' }),

    reset: () => set({ status: 'setup', tasks: [], index: 0, revealed: false, scores: [], startedAt: null }),

    resetHistory: async () => {
      try {
        await window.api.matura.reset()
      } catch (error) {
        throw new Error(ipcErrorMessage(error))
      }
      set({ history: {} })
    },

    clearError: () => set({ error: null })
  }
})
