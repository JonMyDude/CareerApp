/**
 * GeoFind: find a place on the map. The map data (scripts/geo/build.ts) and
 * the rules of a round, pure and shared by the cloud and the renderer.
 */

/** Flat [lon, lat, lon, lat, …]. */
export type Ring = number[]
/** One polygon: its outer ring, then any holes. */
export type Shape = Ring[]

/** 0 city, 1 town, 2 village. */
export type PlaceKindCode = 0 | 1 | 2

/** id ("n" + OSM node id), name, kind, lon, lat, municipality (index into `municipalities`, -1 if none). */
export type PlaceRow = [string, string, PlaceKindCode, number, number, number]

export interface SloveniaMap {
  /** Slovenia itself. */
  land: Shape[]
  /** The 212 municipalities: names for telling same-named villages apart, shapes for their borders. */
  municipalities: { name: string; shapes: Shape[] }[]
  /** The countries around, cut to the area near Slovenia. */
  neighbours: Shape[]
  /** Polylines. */
  rivers: Ring[]
  lakes: Shape[]
  places: PlaceRow[]
  /** The traditional regions (pokrajine), drawn on request: names at a label point, and the lines between them. */
  regions: { name: string; label: [number, number] }[]
  regionBorders: Ring[]
}

export interface WorldMap {
  /** id is "c" + the ISO 3166 code; names come from Intl.DisplayNames. */
  countries: { id: string; code: string; shapes: Shape[]; label: [number, number] }[]
}

/** What a round asks for. Villages and towns are Slovenia's; countries the world's. */
export type GeoKind = 'village' | 'town' | 'country'

export const GEO_KIND_LABELS: Record<GeoKind, string> = { village: 'Vasi', town: 'Mesta', country: 'Države' }

export type GeoMode = 'random' | 'missed'

export const GEO_COUNTS = [5, 10, 20] as const

/** One place a round can ask about, whatever map it is on. */
export interface GeoTarget {
  id: string
  name: string
  /** Shown with the name when another place has the same one: "občina Radovljica". */
  hint?: string
  lon: number
  lat: number
}

/** One place's record: how it went when asked. */
export interface GeoAttempt {
  attempts: number
  correct: number
  /** Whether the last answer was right. */
  last: boolean
  /** ISO 8601, the last answer. */
  at: string
}

export type GeoHistory = Record<string, GeoAttempt>

/** "n123456" for a Slovenian place, "cSI" for a country. */
export const GEO_ID = /^(?:n\d{1,12}|c[A-Z]{2})$/

/**
 * The places for a round, like Matura's tasks: in "random", ones never asked
 * first, shuffled, then the least recently asked; in "missed", the ones last
 * answered wrong, the oldest first.
 */
export function pickTargets<T extends { id: string }>(
  pool: T[],
  history: GeoHistory,
  mode: GeoMode,
  count: number
): T[] {
  const lastAt = (item: T): string => history[item.id]?.at ?? ''
  if (mode === 'missed') {
    return pool
      .filter((item) => history[item.id] && !history[item.id].last)
      .sort((a, b) => lastAt(a).localeCompare(lastAt(b)))
      .slice(0, count)
  }
  const fresh = pool.filter((item) => !history[item.id])
  for (let i = fresh.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[fresh[i], fresh[j]] = [fresh[j], fresh[i]]
  }
  const seen = pool.filter((item) => history[item.id]).sort((a, b) => lastAt(a).localeCompare(lastAt(b)))
  return [...fresh, ...seen].slice(0, count)
}

/** Great-circle distance, km. */
export function distanceKm(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

/**
 * The Slovenian places of one kind as targets. A village whose name is shared
 * gets its municipality as a hint, so "Brezje" says which Brezje.
 */
export function sloveniaTargets(map: SloveniaMap, kind: 'village' | 'town'): GeoTarget[] {
  const rows = map.places.filter((row) => (kind === 'town' ? row[2] < 2 : row[2] === 2))
  const count = new Map<string, number>()
  for (const row of map.places) count.set(row[1], (count.get(row[1]) ?? 0) + 1)
  return rows.map(([id, name, , lon, lat, municipality]) => ({
    id,
    name,
    lon,
    lat,
    ...((count.get(name) ?? 0) > 1 && municipality >= 0
      ? { hint: `občina ${map.municipalities[municipality].name}` }
      : {})
  }))
}
