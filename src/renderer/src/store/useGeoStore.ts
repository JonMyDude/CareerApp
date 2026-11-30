import { create } from 'zustand'
import { distanceKm, type GeoHistory, type GeoKind, type GeoMode, type GeoTarget } from '@shared/geo'
import { ipcErrorMessage } from './ipcError'

/**
 * GeoFind: a round of places to find on the map. The tab builds the pool of
 * places from the map data; this keeps the round and the progress, which
 * lives in the cloud.
 */

export interface GeoSetup {
  kind: GeoKind
  count: number
  mode: GeoMode
  /** Names drawn as placeholders during the round. Only before starting. */
  hide: boolean
  /** Slovenia's regions drawn faintly on the map. */
  regions: boolean
}

export interface GeoAnswer {
  target: GeoTarget
  /** null: "Ne vem". */
  picked: GeoTarget | null
  correct: boolean
  /** How far off a wrong pick was. */
  km: number | null
}

interface GeoState {
  setup: GeoSetup
  history: GeoHistory
  loaded: boolean
  status: 'setup' | 'playing' | 'finished'
  /** The round's own settings, fixed when it starts. */
  round: GeoSetup | null
  targets: GeoTarget[]
  index: number
  answers: GeoAnswer[]
  error: string | null

  loadHistory: () => Promise<void>
  setSetup: (patch: Partial<GeoSetup>) => void
  start: (targets: GeoTarget[]) => void
  answer: (picked: GeoTarget | null) => void
  next: () => void
  /** Ends the round early: the result counts the places answered; with none, back to setup. */
  finish: () => void
  reset: () => void
  /** Forgets every answer. Rejects with a readable message. */
  forget: () => Promise<void>
  clearError: () => void
}

const SETUP_KEY = 'career-app:geo-setup'
const DEFAULT: GeoSetup = { kind: 'town', count: 10, mode: 'random', hide: false, regions: false }

function loadSetup(): GeoSetup {
  try {
    return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') as Partial<GeoSetup>) }
  } catch {
    return DEFAULT
  }
}

export const useGeoStore = create<GeoState>((set, get) => ({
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
      set({ history: await window.api.geo.history(), loaded: true })
    } catch (error) {
      set({ error: ipcErrorMessage(error), loaded: true })
    }
  },

  setSetup: (patch) => {
    const setup = { ...get().setup, ...patch }
    set({ setup })
    try {
      localStorage.setItem(SETUP_KEY, JSON.stringify(setup))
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
    const correct = picked?.id === target.id
    const km = picked && !correct ? distanceKm(target, picked) : null
    const previous = history[target.id]
    // Shown at once; the cloud's record replaces it when it answers.
    set({
      answers: [...answers, { target, picked, correct, km }],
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
    void window.api.geo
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
      await window.api.geo.reset()
    } catch (error) {
      throw new Error(ipcErrorMessage(error))
    }
    set({ history: {} })
  },

  clearError: () => set({ error: null })
}))
