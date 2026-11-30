import { todayKey } from '@shared/date'
import { createQueue } from '@shared/queue'
import type { FocusSummary } from '@shared/types'
import { docs } from './docs'

/** Focus-timer sessions, one document: what was studied, for how long, when. No AI call. */

interface Session {
  subject: string
  minutes: number
  /** ISO 8601, when it ended. */
  at: string
}

const queue = createQueue()
const KEPT = 3000

async function read(): Promise<Session[]> {
  const raw = (await docs().read('focus')) as { sessions?: unknown } | null
  return Array.isArray(raw?.sessions) ? (raw.sessions as Session[]) : []
}

/** Today's minutes, and the last seven days' per subject, most first. */
export async function focusSummary(): Promise<FocusSummary> {
  const sessions = await read()
  const today = todayKey()
  const weekStart = todayKey(new Date(Date.now() - 6 * 86_400_000))
  const week = new Map<string, number>()
  let todayMinutes = 0
  for (const session of sessions) {
    const day = todayKey(new Date(session.at))
    if (day < weekStart) continue
    week.set(session.subject, (week.get(session.subject) ?? 0) + session.minutes)
    if (day === today) todayMinutes += session.minutes
  }
  return {
    today: todayMinutes,
    week: [...week].map(([subject, minutes]) => ({ subject, minutes })).sort((a, b) => b.minutes - a.minutes)
  }
}

export function recordFocus(subject: unknown, minutes: unknown): Promise<FocusSummary> {
  const name = typeof subject === 'string' ? subject.trim().slice(0, 60) : ''
  if (!name || !Number.isInteger(minutes) || (minutes as number) < 1 || (minutes as number) > 300) {
    return Promise.reject(new Error('That session could not be recorded.'))
  }
  return queue(async () => {
    const sessions = [...(await read()), { subject: name, minutes: minutes as number, at: new Date().toISOString() }]
    await docs().write('focus', { sessions: sessions.slice(-KEPT) })
    return focusSummary()
  })
}
