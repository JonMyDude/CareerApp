import { randomUUID } from 'node:crypto'
import { createQueue } from '@shared/queue'
import {
  DEFAULT_IMPORTANCE,
  MAX_TITLE_LENGTH,
  type Importance,
  type Interest,
  type InterestInput,
  type InterestPatch
} from '@shared/types'
import { docs } from './docs'

/**
 * The interests list: one document. Clients never touch it directly —
 * everything goes through the named operations in ops.ts.
 */

/** Serialises writes so two quick edits can't interleave and lose one. */
const queue = createQueue()

function isInterest(value: unknown): value is Interest {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v.id === 'string' && typeof v.title === 'string'
}

/** Reads the document, tolerating a missing or malformed one rather than failing. */
export async function listInterests(): Promise<Interest[]> {
  const parsed = (await docs().read('interests')) as { interests?: unknown } | null
  const interests = Array.isArray(parsed?.interests) ? parsed.interests.filter(isInterest) : []
  // Interests from before importance existed start at Medium; the next write saves it.
  for (const interest of interests) {
    if (!isImportance(interest.importance)) interest.importance = DEFAULT_IMPORTANCE
  }
  return interests
}

function mutate<T>(fn: (interests: Interest[]) => T): Promise<T> {
  return queue(async () => {
    const interests = await listInterests()
    const result = fn(interests)
    await docs().write('interests', { interests })
    return result
  })
}

function cleanTitle(value: unknown): string {
  const title = typeof value === 'string' ? value.trim() : ''
  if (!title) throw new Error('An interest needs a title.')
  if (title.length > MAX_TITLE_LENGTH) {
    throw new Error(`Title is too long (max ${MAX_TITLE_LENGTH} characters).`)
  }
  return title
}

function isImportance(value: unknown): value is Importance {
  return value === 1 || value === 2 || value === 3
}

function cleanImportance(value: unknown): Importance {
  if (value === undefined) return DEFAULT_IMPORTANCE
  if (!isImportance(value)) throw new Error('Importance is Low, Medium or High.')
  return value
}

export function createInterest(input: InterestInput): Promise<Interest> {
  return mutate((interests) => {
    const now = new Date().toISOString()
    const interest: Interest = {
      id: randomUUID(),
      title: cleanTitle(input?.title),
      importance: cleanImportance(input?.importance),
      createdAt: now,
      updatedAt: now
    }
    interests.push(interest)
    return interest
  })
}

export function updateInterest(id: string, patch: InterestPatch): Promise<Interest> {
  return mutate((interests) => {
    const interest = interests.find((item) => item.id === id)
    if (!interest) throw new Error('That interest no longer exists.')

    if (patch?.title !== undefined) interest.title = cleanTitle(patch.title)
    if (patch?.importance !== undefined) interest.importance = cleanImportance(patch.importance)
    interest.updatedAt = new Date().toISOString()
    return interest
  })
}

export function removeInterest(id: string): Promise<void> {
  return mutate((interests) => {
    const index = interests.findIndex((item) => item.id === id)
    if (index !== -1) interests.splice(index, 1)
  })
}
