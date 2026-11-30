import { create } from 'zustand'
import type { GeoAttempt, GeoMode } from '@shared/geo'
import { ipcErrorMessage } from './ipcError'

/**
 * A round of four-option questions, for Brand and Meso: the setup, the round,
 * and the progress, which lives in the cloud. The tab builds the questions
 * from its bundled data. A question is right when the pick is its `name`.
 */

export interface RoundSetup {
  count: number
  mode: GeoMode
}

export interface RoundAnswer<Target> {
  target: Target
  /** null: "Ne vem". */
  picked: string | null
  correct: boolean
}

/** The cloud side: one history document behind three ops. */
interface HistoryApi {
  history: () => Promise<Record<string, GeoAttempt>>
  record: (id: string, correct: boolean) => Promise<GeoAttempt>
  reset: () => Promise<void>
}

export interface RoundState<Setup extends RoundSetup, Target extends { id: string; name: string }> {
  setup: Setup
  history: Record<string, GeoAttempt>
  loaded: boolean
  status: 'setup' | 'playing' | 'finished'
  /** The round's own settings, fixed when it starts. */
  round: Setup | null
  targets: Target[]
  index: number
  answers: RoundAnswer<Target>[]
  error: string | null

  loadHistory: () => Promise<void>
  setSetup: (patch: Partial<Setup>) => void
  start: (targets: Target[]) => void
  answer: (picked: string | null) => void
  next: () => void
  /** Ends the round early: the result counts the questions answered; with none, back to setup. */
  finish: () => void
  reset: () => void
  /** Forgets every answer. Rejects with a readable message. */
  forget: () => Promise<void>
  clearError: () => void
}

export function createRoundStore<Setup extends RoundSetup, Target extends { id: string; name: string }>(options: {
  /** localStorage key of the setup. */
  setupKey: string
  defaults: Setup
  /** Read when called, so the store can be made before window.api is ready. */
  api: () => HistoryApi
}) {
  const { setupKey, defaults, api } = options

  function loadSetup(): Setup {
    try {
      return { ...defaults, ...(JSON.parse(localStorage.getItem(setupKey) ?? '{}') as Partial<Setup>) }
    } catch {
      return defaults
    }
  }

  return create<RoundState<Setup, Target>>((set, get) => ({
    setup: loadSetup(),
    history: {},
    loaded: false,
    status: 'setup',
    round: null,
    targets: [],
    index: 0,
    answers: [],
    error: null,

    loadHistory: async () => {
      try {
        set({ history: await api().history(), loaded: true })
      } catch (error) {
        set({ error: ipcErrorMessage(error), loaded: true })
      }
    },

    setSetup: (patch) => {
      const setup = { ...get().setup, ...patch }
      set({ setup })
      try {
        localStorage.setItem(setupKey, JSON.stringify(setup))
      } catch {
        // Only a convenience.
      }
    },

    start: (targets) => {
      if (targets.length === 0) return
      set({ status: 'playing', round: get().setup, targets, index: 0, answers: [], error: null })
    },

    answer: (picked) => {
      const { targets, index, answers, history } = get()
      const target = targets[index]
      if (!target || answers[index]) return
      const correct = picked === target.name
      const previous = history[target.id]
      // Shown at once; the cloud's record replaces it when it answers.
      set({
        answers: [...answers, { target, picked, correct }],
        history: {
          ...history,
          [target.id]: {
            attempts: (previous?.attempts ?? 0) + 1,
            correct: (previous?.correct ?? 0) + (correct ? 1 : 0),
            last: correct,
            at: new Date().toISOString()
          }
        }
      })
      void api()
        .record(target.id, correct)
        .then((attempt) => set({ history: { ...get().history, [target.id]: attempt } }))
        .catch((error) => set({ error: `Odgovor ni shranjen: ${ipcErrorMessage(error)}` }))
    },

    next: () => {
      const { index, targets, answers } = get()
      if (!answers[index]) return
      if (index + 1 < targets.length) set({ index: index + 1 })
      else set({ status: 'finished' })
    },

    finish: () => {
      const { answers, targets } = get()
      if (answers.length === 0) get().reset()
      else set({ status: 'finished', targets: targets.slice(0, answers.length) })
    },

    reset: () => set({ status: 'setup', round: null, targets: [], index: 0, answers: [] }),

    forget: async () => {
      try {
        await api().reset()
      } catch (error) {
        throw new Error(ipcErrorMessage(error))
      }
      set({ history: {} })
    },

    clearError: () => set({ error: null })
  }))
}
