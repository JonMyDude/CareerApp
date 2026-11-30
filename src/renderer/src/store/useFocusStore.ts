import { create } from 'zustand'
import type { FocusSummary } from '@shared/types'
import { ipcErrorMessage } from './ipcError'

/**
 * The focus timer. A running session belongs to this device (localStorage),
 * so a reload or a restart picks it up; finished ones go to the cloud.
 *
 * Ends are checked by a plain interval, not by whatever is on screen, so a
 * session completes even while the rail is hidden. The platform's own alarm
 * (window.api.alarm) rings if the app isn't in front.
 */

export interface Running {
  kind: 'focus' | 'break'
  subject: string
  minutes: number
  startedAt: number
}

interface FocusState {
  running: Running | null
  /** The session that just ended (`minutes` as logged), until the next one starts or it's dismissed. */
  finished: (Running & { early: boolean }) | null
  summary: FocusSummary | null
  error: string | null
  loadSummary: () => Promise<void>
  start: (subject: string, minutes: number) => void
  startBreak: (minutes: number) => void
  /** Ends early. A focus session still counts the whole minutes it ran. */
  stop: () => void
  dismiss: () => void
}

const RUNNING_KEY = 'career-app:focus'
const SUBJECT_KEY = 'career-app:focus-subject'

export const endsAt = (running: Running): number => running.startedAt + running.minutes * 60_000

function readRunning(): Running | null {
  try {
    const saved = JSON.parse(localStorage.getItem(RUNNING_KEY) ?? 'null') as Running | null
    return saved && typeof saved.startedAt === 'number' && typeof saved.minutes === 'number' ? saved : null
  } catch {
    return null
  }
}

function writeRunning(running: Running | null): void {
  try {
    if (running) localStorage.setItem(RUNNING_KEY, JSON.stringify(running))
    else localStorage.removeItem(RUNNING_KEY)
  } catch {
    // Only lost on a reload.
  }
}

export function lastSubject(): string {
  try {
    return localStorage.getItem(SUBJECT_KEY) ?? ''
  } catch {
    return ''
  }
}

let ticker: ReturnType<typeof setInterval> | null = null

export const useFocusStore = create<FocusState>((set, get) => {
  function record(subject: string, minutes: number): void {
    if (minutes < 1) return
    void window.api.focus
      .record(subject, minutes)
      .then((summary) => set({ summary, error: null }))
      .catch((error) => set({ error: ipcErrorMessage(error) }))
  }

  function finish(running: Running, minutes: number): void {
    writeRunning(null)
    set({ running: null, finished: { ...running, minutes, early: minutes < running.minutes } })
    if (running.kind === 'focus') record(running.subject, minutes)
  }

  function tick(): void {
    const { running } = get()
    if (!running) {
      if (ticker) clearInterval(ticker)
      ticker = null
      return
    }
    if (Date.now() >= endsAt(running)) finish(running, running.minutes)
  }

  function begin(running: Running): void {
    writeRunning(running)
    set({ running, finished: null, error: null })
    const done =
      running.kind === 'focus'
        ? { title: 'Focus session done', body: `${running.minutes} min of ${running.subject}. Time for a break.` }
        : { title: 'Break is over', body: 'Ready for the next session?' }
    void window.api.alarm(endsAt(running), done.title, done.body).catch(() => {})
    if (!ticker) ticker = setInterval(tick, 1000)
  }

  const restored = readRunning()
  if (restored) queueMicrotask(() => (ticker = setInterval(tick, 1000)))

  return {
    running: restored,
    finished: null,
    summary: null,
    error: null,

    loadSummary: async () => {
      try {
        set({ summary: await window.api.focus.summary(), error: null })
      } catch (error) {
        set({ error: ipcErrorMessage(error) })
      }
    },

    start: (subject, minutes) => {
      try {
        localStorage.setItem(SUBJECT_KEY, subject)
      } catch {
        // Only a convenience.
      }
      begin({ kind: 'focus', subject, minutes, startedAt: Date.now() })
    },

    startBreak: (minutes) => begin({ kind: 'break', subject: '', minutes, startedAt: Date.now() }),

    stop: () => {
      const { running } = get()
      if (!running) return
      void window.api.alarm(null, '', '').catch(() => {})
      finish(running, Math.floor((Date.now() - running.startedAt) / 60_000))
    },

    dismiss: () => set({ finished: null })
  }
})
