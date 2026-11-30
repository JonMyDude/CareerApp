import type { Ring, Shape, SloveniaMap, WorldMap } from '@shared/geo'
import { boundsOf, frameFor, project, type Frame, type Rect } from '../../lib/geoMap'

/**
 * A map ready to draw: every shape projected once into map units and turned
 * into canvas paths, and every place a point. Built when a map first loads.
 */

/** 0 city, 1 town, 2 village, 3 country. */
export type Rank = 0 | 1 | 2 | 3

export interface MapPoint {
  id: string
  name: string
  rank: Rank
  x: number
  y: number
  /** Countries: bigger ones get their label first. */
  size: number
}

export interface MapModel {
  frame: Frame
  /** What "fit" shows. */
  home: Rect
  /** Filled and stroked in this order; colours by role. */
  /** `clip`: drawn only where `land` is — municipalities reach out to sea. */
  layers: { path: Path2D; fill?: string; stroke?: string; width?: number; clip?: boolean }[]
  /** The country itself, for clipping. */
  land: Path2D | null
  points: MapPoint[]
  /** Countries' shapes in map units, for hit testing. */
  countries: Map<string, Float64Array[][]>
  /** Slovenia's regions, drawn only when asked for. */
  regions: { borders: Path2D; labels: { name: string; x: number; y: number }[] } | null
}

function projectRing(frame: Frame, ring: Ring): Float64Array {
  const out = new Float64Array(ring.length)
  for (let index = 0; index < ring.length; index += 2) {
    const [x, y] = project(frame, ring[index], ring[index + 1])
    out[index] = x
    out[index + 1] = y
  }
  return out
}

function addRing(path: Path2D, ring: Float64Array, close: boolean): void {
  path.moveTo(ring[0], ring[1])
  for (let index = 2; index < ring.length; index += 2) path.lineTo(ring[index], ring[index + 1])
  if (close) path.closePath()
}

function pathOf(frame: Frame, shapes: Shape[]): Path2D {
  const path = new Path2D()
  for (const shape of shapes) for (const ring of shape) addRing(path, projectRing(frame, ring), true)
  return path
}

export function sloveniaModel(map: SloveniaMap): MapModel {
  const frame = frameFor(13.37, 45.42, 16.61, 46.88)
  const rivers = new Path2D()
  for (const line of map.rivers) addRing(rivers, projectRing(frame, line), false)
  const land = pathOf(frame, map.land)
  const borders = new Path2D()
  for (const line of map.regionBorders) addRing(borders, projectRing(frame, line), false)
  return {
    land,
    frame,
    home: boundsOf(map.land.flatMap((shape) => shape.map((ring) => projectRing(frame, ring)))),
    layers: [
      { path: pathOf(frame, map.neighbours), fill: 'landOther', stroke: 'border', width: 1 },
      { path: land, fill: 'land' },
      {
        path: pathOf(
          frame,
          map.municipalities.flatMap((municipality) => municipality.shapes)
        ),
        stroke: 'line',
        width: 0.6,
        clip: true
      },
      { path: pathOf(frame, map.lakes), fill: 'water' },
      { path: rivers, stroke: 'river', width: 1.2 },
      { path: land, stroke: 'border', width: 1.6 }
    ],
    // Cities, then towns, then villages: the order labels are given room in.
    points: map.places
      .map(([id, name, rank, lon, lat]): MapPoint => {
        const [x, y] = project(frame, lon, lat)
        return { id, name, rank, x, y, size: 0 }
      })
      .sort((a, b) => a.rank - b.rank),
    countries: new Map(),
    regions: {
      borders,
      labels: map.regions.map(({ name, label }) => {
        const [x, y] = project(frame, label[0], label[1])
        return { name, x, y }
      })
    }
  }
}

/** Country names in Slovenian, from the browser's own data (CLDR). */
const regionNames = new Intl.DisplayNames(['sl'], { type: 'region' })
export const countryName = (code: string): string => regionNames.of(code) ?? code

export function worldModel(map: WorldMap): MapModel {
  const frame = frameFor(-180, -60, 180, 80)
  const countries = new Map<string, Float64Array[][]>()
  const all = new Path2D()
  const points: MapPoint[] = []
  for (const country of map.countries) {
    const shapes = country.shapes.map((shape) => shape.map((ring) => projectRing(frame, ring)))
    countries.set(country.id, shapes)
    for (const shape of shapes) for (const ring of shape) addRing(all, ring, true)
    const bounds = boundsOf(shapes.flat())
    const [x, y] = project(frame, country.label[0], country.label[1])
    points.push({
      id: country.id,
      name: countryName(country.code),
      rank: 3,
      x,
      y,
      size: (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY)
    })
  }
  // Biggest first: they get their labels before the small ones are crowded out.
  points.sort((a, b) => b.size - a.size)
  return {
    frame,
    land: null,
    home: { minX: 0, minY: 0, maxX: 1000, maxY: boundsOf([...countries.values()].flat(2)).maxY },
    layers: [{ path: all, fill: 'land', stroke: 'border', width: 0.8 }],
    points,
    countries,
    regions: null
  }
}
