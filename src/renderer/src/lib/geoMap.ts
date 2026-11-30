/**
 * The GeoFind map without React: projection, the view (pan and zoom), label
 * placement and hit testing. Tested in geoMap.test.ts; components/geo/GeoMap.tsx
 * draws and handles input.
 *
 * Coordinates go lon/lat → Web Mercator → "map units": the map's own frame,
 * about 1000 units across, so canvas paths keep their precision at any zoom.
 * The view puts map unit (x, y) on screen at (x·scale + view.x, y·scale + view.y).
 */

export interface View {
  x: number
  y: number
  scale: number
}

export interface Frame {
  /** Web Mercator of the frame's top left, and map units per Mercator unit. */
  originX: number
  originY: number
  k: number
}

export interface Rect {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Web Mercator, 0…1 across the world; latitudes clamped short of the poles. */
export function mercator(lon: number, lat: number): [number, number] {
  const clamped = Math.max(-85, Math.min(85, lat)) * (Math.PI / 180)
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(clamped) + 1 / Math.cos(clamped)) / Math.PI) / 2]
}

/** A frame about 1000 units across that holds these lon/lat bounds. */
export function frameFor(west: number, south: number, east: number, north: number): Frame {
  const [x1, y1] = mercator(west, north)
  const [x2] = mercator(east, south)
  return { originX: x1, originY: y1, k: 1000 / (x2 - x1) }
}

export function project(frame: Frame, lon: number, lat: number): [number, number] {
  const [x, y] = mercator(lon, lat)
  return [(x - frame.originX) * frame.k, (y - frame.originY) * frame.k]
}

/** Map units → screen. */
export const toScreen = (view: View, x: number, y: number): [number, number] => [
  x * view.scale + view.x,
  y * view.scale + view.y
]

/** Screen → map units. */
export const toMap = (view: View, sx: number, sy: number): [number, number] => [
  (sx - view.x) / view.scale,
  (sy - view.y) / view.scale
]

/** Zooms by `factor` around screen point (sx, sy), which stays put; scale kept within min…max. */
export function zoomAt(view: View, sx: number, sy: number, factor: number, min: number, max: number): View {
  const scale = Math.min(max, Math.max(min, view.scale * factor))
  const [mx, my] = toMap(view, sx, sy)
  return { scale, x: sx - mx * scale, y: sy - my * scale }
}

/** The view that shows `rect` (map units) whole and centred, with a margin in pixels. */
export function fitView(rect: Rect, width: number, height: number, padding = 32): View {
  const w = Math.max(rect.maxX - rect.minX, 1e-6)
  const h = Math.max(rect.maxY - rect.minY, 1e-6)
  const scale = Math.min((width - padding * 2) / w, (height - padding * 2) / h)
  return {
    scale,
    x: width / 2 - ((rect.minX + rect.maxX) / 2) * scale,
    y: height / 2 - ((rect.minY + rect.maxY) / 2) * scale
  }
}

/** The bounds of flat [x, y, x, y, …] arrays. */
export function boundsOf(rings: ArrayLike<number>[]): Rect {
  const rect = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const ring of rings) {
    for (let index = 0; index < ring.length; index += 2) {
      rect.minX = Math.min(rect.minX, ring[index])
      rect.maxX = Math.max(rect.maxX, ring[index])
      rect.minY = Math.min(rect.minY, ring[index + 1])
      rect.maxY = Math.max(rect.maxY, ring[index + 1])
    }
  }
  return rect
}

/** Ray casting on a flat [x, y, …] ring. */
export function inRing(x: number, y: number, ring: ArrayLike<number>): boolean {
  let inside = false
  for (let index = 0, previous = ring.length - 2; index < ring.length; previous = index, index += 2) {
    const x1 = ring[index]
    const y1 = ring[index + 1]
    const x2 = ring[previous]
    const y2 = ring[previous + 1]
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside
  }
  return inside
}

/** Inside a polygon: its outer ring and none of its holes. */
export const inPolygon = (x: number, y: number, rings: ArrayLike<number>[]): boolean =>
  inRing(x, y, rings[0]) && !rings.slice(1).some((hole) => inRing(x, y, hole))

/** The index of the point nearest (sx, sy) within `radius` pixels, or -1. */
export function nearestPoint(points: { sx: number; sy: number }[], sx: number, sy: number, radius: number): number {
  let best = -1
  let bestDistance = radius * radius
  points.forEach((point, index) => {
    const distance = (point.sx - sx) ** 2 + (point.sy - sy) ** 2
    if (distance <= bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

/**
 * Which labels fit: taken in order (the caller puts the important ones first),
 * each kept only if it overlaps none kept before. A grid of buckets keeps it
 * quick with hundreds of candidates.
 */
export function placeLabels(boxes: Rect[], cell = 64): boolean[] {
  const buckets = new Map<string, Rect[]>()
  const keys = (box: Rect): string[] => {
    const out: string[] = []
    for (let gx = Math.floor(box.minX / cell); gx <= Math.floor(box.maxX / cell); gx++) {
      for (let gy = Math.floor(box.minY / cell); gy <= Math.floor(box.maxY / cell); gy++) out.push(`${gx}:${gy}`)
    }
    return out
  }
  const overlaps = (a: Rect, b: Rect): boolean =>
    a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY
  return boxes.map((box) => {
    const cells = keys(box)
    if (cells.some((key) => buckets.get(key)?.some((other) => overlaps(box, other)))) return false
    for (const key of cells) buckets.set(key, [...(buckets.get(key) ?? []), box])
    return true
  })
}
