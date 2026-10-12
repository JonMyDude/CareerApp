import { randomUUID } from 'node:crypto'
import { todayKey } from '@shared/date'
import { createQueue } from '@shared/queue'
import { drawFromBag, emptyBag, type ShuffleBag } from '@shared/shuffleBag'
import { MAX_REFLECTION_LENGTH, type DailyEntry, type DailyView, type Interest } from '@shared/types'
import { generateDailySuggestion, generateExplanation, type PriorSuggestion } from './ai'
import { docs } from './docs'
import { listInterests } from './interests'
import { readSettings } from './settings'

/**
 * Every suggestion ever generated, newest first.
 *
 * A day can hold more than one entry: rerolling keeps the suggestion you
 * skipped and adds a new one above it, so nothing is thrown away. The newest
 * entry for today is what the tab features; everything else is history.
 *
 * The pick is persisted BEFORE the AI call, so a failed or offline call is
 * retried against the same topic instead of burning a draw.
 *
 * ## Writes go through `mutate`, and never span an AI call
 *
 * An AI call takes seconds, and the user keeps using the list meanwhile. The
 * old shape — read, await the model, write the in-memory copy back — silently
 * undid anything that happened during the wait: tick a history row while a
 * reroll was generating and the reroll's final write un-ticked it.
 *
 * So each AI-backed operation is split in two: decide and persist under the
 * lock, call the model with no lock held, then commit in a second `mutate` that
 * re-reads the file and applies only its own change.
 */

interface DailyFile {
  bag: ShuffleBag
  /** Newest first, ordered by createdAt. New entries only ever go on top. */
  entries: DailyEntry[]
}

async function read(): Promise<DailyFile> {
  return ((await docs().read('daily')) as DailyFile | null) ?? { bag: emptyBag(), entries: [] }
}

const queue = createQueue()

/**
 * Re-read the file, apply `fn`, write it back — one at a time.
 *
 * `fn` is synchronous on purpose: an AI call inside it would hold the lock for
 * seconds and make every tick wait. If `fn` throws, nothing is written.
 */
function mutate<T>(fn: (data: DailyFile) => T): Promise<T> {
  return queue(async () => {
    const data = await read()
    const result = fn(data)
    data.entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    await docs().write('daily', data)
    return result
  })
}

/** The newest entry for today, which is the one the tab features. */
function currentEntry(data: DailyFile): DailyEntry | undefined {
  return data.entries.find((entry) => entry.date === todayKey())
}

function toView(data: DailyFile, state: DailyView['state']): DailyView {
  const todays = data.entries.filter((entry) => entry.date === todayKey())
  // Feature the newest entry that actually has a suggestion. A reroll whose API
  // call failed leaves a null entry on top; featuring that would blank the card
  // and demote the last good suggestion into history.
  const today = todays.find((entry) => entry.suggestion) ?? todays[0] ?? null
  // Everything else that produced a suggestion — including earlier attempts
  // from today that were rerolled away.
  const history = data.entries.filter((entry) => entry.id !== today?.id && entry.suggestion)
  return { state, today, history, drawn: data.bag.drawn }
}

/** The view to hand back after a plain edit (tick, delete, explanation). */
function viewAfterEdit(data: DailyFile): DailyView {
  return toView(data, currentEntry(data)?.suggestion ? 'ready' : 'pending')
}

/** How many earlier suggestions to show the model so it doesn't repeat itself. */
const AVOID_WINDOW = 5

/**
 * What this interest has already been suggested, and whether the user actually
 * did it. Completed ones are something to build on; skipped ones evidently
 * didn't land, so the model should try a different angle.
 */
function priorSuggestions(data: DailyFile, interestId: string): PriorSuggestion[] {
  const seen = new Set<string>()
  const previous: PriorSuggestion[] = []

  for (const entry of data.entries) {
    if (entry.interestId !== interestId || !entry.suggestion) continue
    if (seen.has(entry.suggestion)) continue
    seen.add(entry.suggestion)
    previous.push({ text: entry.suggestion, done: entry.done, note: entry.note })
    if (previous.length === AVOID_WINDOW) break
  }

  return previous
}

/** Draw the next interest from the bag and put a not-yet-generated entry for it on top. */
function drawNew(data: DailyFile, interests: Interest[]): DailyEntry | null {
  const { pick, bag } = drawFromBag(interests, data.bag, (interest) => interest.importance)
  if (!pick) return null
  data.bag = bag
  const entry: DailyEntry = {
    id: randomUUID(),
    date: todayKey(),
    interestId: pick.id,
    interestTitle: pick.title,
    suggestion: null,
    done: false,
    doneAt: null,
    note: '',
    explanation: null,
    createdAt: new Date().toISOString(),
    generatedAt: null
  }
  data.entries = [entry, ...data.entries]
  return entry
}

/** What an AI-backed operation needs once the lock is released. */
interface Drawn {
  id: string
  interestTitle: string
  prior: PriorSuggestion[]
}

function toDrawn(data: DailyFile, entry: DailyEntry): Drawn {
  return { id: entry.id, interestTitle: entry.interestTitle, prior: priorSuggestions(data, entry.interestId) }
}

/**
 * The second half of generate and reroll: call the model, then attach the
 * suggestion to the entry it was generated for, as it is on disk *now*. If that
 * entry was deleted while the model was writing, nothing changes.
 */
async function generateFor(drawn: Drawn | null): Promise<DailyView> {
  if (!drawn) return getDaily()
  const suggestion = await generateDailySuggestion(drawn.interestTitle, drawn.prior)
  return mutate((data) => {
    const entry = data.entries.find((item) => item.id === drawn.id)
    if (entry) {
      entry.suggestion = suggestion
      entry.generatedAt = new Date().toISOString()
    }
    return viewAfterEdit(data)
  })
}

/** The interests to draw from, or why nothing can be generated. */
async function generatable(): Promise<Interest[] | 'no-interests' | 'no-api-key' | 'off'> {
  // Switched off in Settings: no device draws or calls the model, reminders included.
  if (!(await readSettings()).dailyEnabled) return 'off'
  const interests = await listInterests()
  if (interests.length === 0) return 'no-interests'
  if (!(await readSettings()).geminiApiKey) return 'no-api-key'
  return interests
}

/** Read-only: what do we already have? Never makes a network call. */
export async function getDaily(): Promise<DailyView> {
  const data = await read()
  if (currentEntry(data)?.suggestion) return toView(data, 'ready')
  const interests = await generatable()
  return toView(data, typeof interests === 'string' ? interests : 'pending')
}

/**
 * One generation at a time. The reminder can fire while the Daily tab is
 * loading; without this both would draw the same pick, both would call the
 * model, and the second answer would overwrite the first.
 */
let generating: Promise<DailyView> | null = null

/**
 * Returns today's suggestion, generating it if needed.
 * Safe to call repeatedly — once generated it is cached for the rest of the day,
 * and concurrent calls share the one in flight.
 */
export function generateDaily(): Promise<DailyView> {
  generating ??= generateDailyOnce().finally(() => {
    generating = null
  })
  return generating
}

async function generateDailyOnce(): Promise<DailyView> {
  // Fast path — no lock and no write: today is already generated.
  const snapshot = await read()
  if (currentEntry(snapshot)?.suggestion) return toView(snapshot, 'ready')

  const interests = await generatable()
  if (typeof interests === 'string') return toView(snapshot, interests)

  // Draw, or reuse today's pick if one is waiting, and persist it before calling
  // out, so a failure retries this same topic.
  const drawn = await mutate((data) => {
    const entry = currentEntry(data)
    // Another call finished generating while this one waited for the lock.
    if (entry?.suggestion) return null
    // No pick for today yet, or the picked interest has since been deleted.
    const pick =
      entry && interests.some((interest) => interest.id === entry.interestId) ? entry : drawNew(data, interests)
    return pick && toDrawn(data, pick)
  })
  return generateFor(drawn)
}

/**
 * Draw a different interest and generate an additional suggestion for today.
 *
 * The one you skipped is KEPT — it drops into the feed below rather than being
 * overwritten. The previous pick also stays marked as drawn in the bag, so
 * rerolling moves forward through the cycle instead of re-offering it.
 */
export async function rerollDaily(): Promise<DailyView> {
  const interests = await generatable()
  if (typeof interests === 'string') return toView(await read(), interests)

  const drawn = await mutate((data) => {
    // Drop a pick that never produced anything, so failed attempts don't pile up.
    const previous = currentEntry(data)
    if (previous && !previous.suggestion) {
      data.entries = data.entries.filter((item) => item.id !== previous.id)
    }
    const pick = drawNew(data, interests)
    return pick && toDrawn(data, pick)
  })
  return generateFor(drawn)
}

/**
 * The full walkthrough for one suggestion, generated only because the user
 * asked. Cached on the entry: asking again costs nothing unless `force`.
 */
export async function explainEntry(id: string, force = false): Promise<DailyView> {
  const snapshot = await read()
  const entry = snapshot.entries.find((item) => item.id === id)
  if (!entry?.suggestion) throw new Error('That suggestion was deleted.')

  // Already explained: no network call.
  if (entry.explanation && !force) return viewAfterEdit(snapshot)

  const explanation = await generateExplanation(entry.interestTitle, entry.suggestion)

  return mutate((data) => {
    const target = data.entries.find((item) => item.id === id)
    // Deleted while the explanation was being written. Throwing inside mutate
    // skips the write, so nothing is put back.
    if (!target) throw new Error('That suggestion was deleted.')
    target.explanation = explanation
    return viewAfterEdit(data)
  })
}

/** Tick a suggestion off, or un-tick it. */
export function setEntryDone(id: string, done: boolean): Promise<DailyView> {
  return mutate((data) => {
    const entry = data.entries.find((item) => item.id === id)
    if (!entry) throw new Error('That suggestion no longer exists.')
    entry.done = done
    // Ticking an already-ticked entry keeps the day it was really done.
    entry.doneAt = done ? (entry.doneAt ?? new Date().toISOString()) : null
    return viewAfterEdit(data)
  })
}

/**
 * The user's one-line reflection on a suggestion; '' clears it. Kept to a
 * single short line because it is sent to the model with the suggestion.
 */
export function setEntryNote(id: string, note: string): Promise<DailyView> {
  const clean = (typeof note === 'string' ? note : '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_REFLECTION_LENGTH)
  return mutate((data) => {
    const entry = data.entries.find((item) => item.id === id)
    if (!entry) throw new Error('That suggestion no longer exists.')
    entry.note = clean
    return viewAfterEdit(data)
  })
}

/** Remove a suggestion from the history for good. */
export function removeEntry(id: string): Promise<DailyView> {
  return mutate((data) => {
    data.entries = data.entries.filter((item) => item.id !== id)
    return viewAfterEdit(data)
  })
}
