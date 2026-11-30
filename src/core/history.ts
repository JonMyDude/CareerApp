import type { GeoAttempt } from '@shared/geo'
import { createQueue } from '@shared/queue'
import { docs, type DOC_NAMES } from './docs'

/**
 * A quiz tab's progress: per question id, how often it was asked and whether
 * the last answer was right, in one document ({ items }). Brand, Ptice, Rože
 * and Meso each have one; ids are checked against the tab's own pattern.
 */
export function historyDoc(name: (typeof DOC_NAMES)[number], id: RegExp) {
  const queue = createQueue()

  async function read(): Promise<Record<string, GeoAttempt>> {
    const raw = (await docs().read(name)) as { items?: unknown } | null
    return raw?.items && typeof raw.items === 'object' ? (raw.items as Record<string, GeoAttempt>) : {}
  }

  return {
    // Behind any answer still being recorded.
    history: (): Promise<Record<string, GeoAttempt>> => queue(read),

    record(key: unknown, correct: unknown): Promise<GeoAttempt> {
      if (typeof key !== 'string' || !id.test(key) || typeof correct !== 'boolean') {
        return Promise.reject(new Error('Odgovora ni bilo mogoče shraniti.'))
      }
      return queue(async () => {
        const items = await read()
        const previous = items[key]
        const attempt: GeoAttempt = {
          attempts: (previous?.attempts ?? 0) + 1,
          correct: (previous?.correct ?? 0) + (correct ? 1 : 0),
          last: correct,
          at: new Date().toISOString()
        }
        items[key] = attempt
        await docs().write(name, { items })
        return attempt
      })
    },

    /** Forgets every answer. */
    reset: (): Promise<void> => queue(() => docs().write(name, { items: {} }))
  }
}
