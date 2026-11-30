import { GEO_ID, type GeoAttempt, type GeoHistory } from '@shared/geo'
import { createQueue } from '@shared/queue'
import { docs } from './docs'

/**
 * GeoFind's progress: per place, how often it was asked and whether the last
 * answer was right, in the "geo-history" document. The maps themselves are
 * in the app (scripts/geo); no AI call.
 */

const queue = createQueue()

async function read(): Promise<GeoHistory> {
  const raw = (await docs().read('geo-history')) as { places?: unknown } | null
  return raw?.places && typeof raw.places === 'object' ? (raw.places as GeoHistory) : {}
}

export function geoHistory(): Promise<GeoHistory> {
  // Behind any answer still being recorded.
  return queue(read)
}

export function recordGeo(id: unknown, correct: unknown): Promise<GeoAttempt> {
  if (typeof id !== 'string' || !GEO_ID.test(id) || typeof correct !== 'boolean') {
    return Promise.reject(new Error('Odgovora ni bilo mogoče shraniti.'))
  }
  return queue(async () => {
    const places = await read()
    const previous = places[id]
    const attempt: GeoAttempt = {
      attempts: (previous?.attempts ?? 0) + 1,
      correct: (previous?.correct ?? 0) + (correct ? 1 : 0),
      last: correct,
      at: new Date().toISOString()
    }
    places[id] = attempt
    await docs().write('geo-history', { places })
    return attempt
  })
}

/** Forgets every answer. */
export function resetGeo(): Promise<void> {
  return queue(() => docs().write('geo-history', { places: {} }))
}
