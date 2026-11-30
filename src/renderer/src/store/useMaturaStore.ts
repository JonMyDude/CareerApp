import { create } from 'zustand'
import {
  mockLimit,
  pickTasks,
  sittingKey,
  type MaturaCatalog,
  type MaturaHistory,
  type MaturaMock,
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

/**
 * A mock exam's two halves: writing every task under the time limit with no
 * solutions in sight, then scoring each against the navodila. null: a normal round.
 */
type MockPhase = 'writing' | 'scoring' | null

interface Setup {
  params: MaturaParams
  /** "Cela pola" counts down the real writing time. */
  timed: boolean
  /** "Cela pola" as a mock exam. Only when switched on before starting. */
  mock: boolean
}

const SETUP_KEY = 'career-app:matura-setup'

const DEFAULT_SETUP: Setup = {
  params: { subject: 'mat', pola: 0, yearFrom: 0, yearTo: 9999, rok: 0, count: 5, mode: 'random', sitting: '' },
  timed: true,
  mock: false
}

function loadSetup(): Setup {
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP_KEY) ?? 'null') as Partial<Setup> | null
    return {
      params: { ...DEFAULT_SETUP.params, ...saved?.params },
      timed: saved?.timed ?? DEFAULT_SETUP.timed,
      mock: saved?.mock === true
    }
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
  phase: MockPhase
  /** The mock's time limit, minutes: each pola's writing time. */
  limit: number
  handedInAt: number | null
  /** Every mock handed in, oldest first; loaded with the history. */
  mocks: MaturaMock[]
  /** The mock just scored, for the result screen. */
  mockResult: MaturaMock | null

  /** The catalog (first time only) and the latest history. */
  load: () => Promise<void>
  setParams: (patch: Partial<MaturaParams>) => void
  setTimed: (timed: boolean) => void
  setMock: (mock: boolean) => void
  /** A mock exam's writing half: move freely between its tasks. */
  goTo: (index: number) => void
  /** Ends the writing half, by hand or when time runs out; scoring starts at the first task. */
  handIn: () => void
  /** A round from the setup's parameters. */
  start: () => void
  /** A round of exactly these tasks, e.g. one essay prompt. */
  startTasks: (tasks: MaturaTask[]) => void
  /** One task on its own, e.g. from a link in a note. Loads the catalog if need be. */
  openTask: (id: string) => Promise<void>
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
    const { index, tasks, phase } = get()
    // Scoring a mock: every task's solution is shown, one after another.
    if (index + 1 < tasks.length) set({ index: index + 1, revealed: phase === 'scoring' })
    else {
      set({ status: 'finished' })
      if (phase === 'scoring') recordMock()
    }
  }

  function recordMock(): void {
    const { tasks, scores, params, startedAt, handedInAt, limit } = get()
    const first = tasks[0]
    if (!first || !startedAt) return
    const mock = {
      subject: first.subject,
      sitting: sittingKey(first),
      pola: params.pola,
      points: scores.reduce<number>((sum, value) => sum + (value ?? 0), 0),
      max: tasks.reduce((sum, task) => sum + task.points, 0),
      minutes: Math.round(((handedInAt ?? Date.now()) - startedAt) / 60_000),
      limit
    }
    // Shown at once; the cloud's copy replaces it when it answers.
    set({ mockResult: { ...mock, id: '', at: new Date().toISOString() } })
    void window.api.matura
      .recordMock(mock)
      .then((saved) => set({ mockResult: saved, mocks: [...get().mocks, saved] }))
      .catch((error) => set({ error: `Poskusna matura ni shranjena: ${ipcErrorMessage(error)}` }))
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
    phase: null,
    limit: 0,
    handedInAt: null,
    mocks: [],
    mockResult: null,

    load: async () => {
      if (get().loading === 'loading') return
      set({ loading: 'loading', loadError: null })
      try {
        const [catalog, history, mocks] = await Promise.all([
          get().catalog ?? window.api.matura.catalog(),
          window.api.matura.history(),
          // A cloud from before mock exams has none to give.
          window.api.matura.mocks().catch((): MaturaMock[] => [])
        ])
        set({ catalog, history, mocks, loading: 'ready' })
      } catch (error) {
        set({ loading: 'error', loadError: ipcErrorMessage(error) })
      }
    },

    setParams: (patch) => {
      const params = { ...get().params, ...patch }
      set({ params })
      saveSetup({ params, timed: get().timed, mock: get().mock })
    },

    setTimed: (timed) => {
      set({ timed })
      saveSetup({ params: get().params, timed, mock: get().mock })
    },

    setMock: (mock) => {
      set({ mock })
      saveSetup({ params: get().params, timed: get().timed, mock })
    },

    start: () => {
      const { catalog, history, params, mock } = get()
      const tasks = pickTasks(catalog?.tasks ?? [], history, params)
      get().startTasks(tasks)
      if (params.mode === 'pola' && mock && tasks.length > 0) set({ phase: 'writing', limit: mockLimit(tasks) })
    },

    goTo: (index) => {
      if (get().phase === 'writing' && index >= 0 && index < get().tasks.length) set({ index })
    },

    handIn: () => {
      if (get().phase !== 'writing') return
      set({ phase: 'scoring', handedInAt: Date.now(), index: 0, revealed: true })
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
        error: null,
        phase: null,
        handedInAt: null,
        mockResult: null
      })
    },

    // Never while writing a mock: the solutions come after handing in.
    openTask: async (id) => {
      if (!get().catalog) await get().load()
      const task = get().catalog?.tasks.find((item) => item.id === id)
      if (task) get().startTasks([task])
      else set({ error: 'Te naloge ni (več) v oblaku.' })
    },

    reveal: () => {
      if (get().phase !== 'writing') set({ revealed: true })
    },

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

    reset: () =>
      set({ status: 'setup', tasks: [], index: 0, revealed: false, scores: [], startedAt: null, phase: null, mockResult: null }),

    resetHistory: async () => {
      try {
        await window.api.matura.reset()
      } catch (error) {
        throw new Error(ipcErrorMessage(error))
      }
      set({ history: {}, mocks: [] })
    },

    clearError: () => set({ error: null })
  }
})
