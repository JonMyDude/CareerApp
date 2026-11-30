/**
 * Geometry for the GeoFind map build: simplifying lines, clipping shapes to a
 * box, and packing them small. Points are [lon, lat].
 */

export type Point = [number, number]
export type Box = { west: number; south: number; east: number; north: number }

/** How far `p` is from the segment a–b, in degrees. */
function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/** Douglas–Peucker: drops points closer than `epsilon` to the line the others make. Ends are kept. */
export function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length > 0) {
    const [first, last] = stack.pop() as [number, number]
    let farthest = -1
    let distance = epsilon
    for (let index = first + 1; index < last; index++) {
      const d = segmentDistance(points[index], points[first], points[last])
      if (d > distance) {
        distance = d
        farthest = index
      }
    }
    if (farthest !== -1) {
      keep[farthest] = 1
      stack.push([first, farthest], [farthest, last])
    }
  }
  return points.filter((_, index) => keep[index])
}

/** A closed ring simplified; null when too little is left of it to be a shape. */
export function simplifyRing(ring: Point[], epsilon: number): Point[] | null {
  const simple = simplify(ring, epsilon)
  return simple.length >= 4 ? simple : null
}

/** Sutherland–Hodgman: the part of a ring inside the box. */
export function clipRing(ring: Point[], box: Box): Point[] | null {
  const edges: [(p: Point) => boolean, (a: Point, b: Point) => Point][] = [
    [(p) => p[0] >= box.west, (a, b) => at(a, b, (box.west - a[0]) / (b[0] - a[0]))],
    [(p) => p[0] <= box.east, (a, b) => at(a, b, (box.east - a[0]) / (b[0] - a[0]))],
    [(p) => p[1] >= box.south, (a, b) => at(a, b, (box.south - a[1]) / (b[1] - a[1]))],
    [(p) => p[1] <= box.north, (a, b) => at(a, b, (box.north - a[1]) / (b[1] - a[1]))]
  ]
  let output = ring
  for (const [inside, cross] of edges) {
    const input = output
    output = []
    for (let index = 0; index < input.length; index++) {
      const current = input[index]
      const previous = input[(index + input.length - 1) % input.length]
      if (inside(current)) {
        if (!inside(previous)) output.push(cross(previous, current))
        output.push(current)
      } else if (inside(previous)) output.push(cross(previous, current))
    }
    if (output.length === 0) return null
  }
  return output.length >= 3 ? output : null
}

const at = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** Shoelace area, in square degrees: only for comparing sizes. */
export function ringArea(ring: Point[]): number {
  let sum = 0
  for (let index = 0; index < ring.length; index++) {
    const [x1, y1] = ring[index]
    const [x2, y2] = ring[(index + 1) % ring.length]
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum) / 2
}

/** Length of a line, in degrees: only for comparing. */
export function lineLength(line: Point[]): number {
  let sum = 0
  for (let index = 1; index < line.length; index++) {
    sum += Math.hypot(line[index][0] - line[index - 1][0], line[index][1] - line[index - 1][1])
  }
  return sum
}

/** [lon, lat, lon, lat, …] rounded to `decimals`: the compact form the app reads. */
export function pack(points: Point[], decimals: number): number[] {
  const factor = 10 ** decimals
  return points.flatMap(([lon, lat]) => [Math.round(lon * factor) / factor, Math.round(lat * factor) / factor])
}

/** Ray casting: whether `p` is inside the ring. */
export function inRing(p: Point, ring: Point[]): boolean {
  let inside = false
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x1, y1] = ring[index]
    const [x2, y2] = ring[previous]
    if (y1 > p[1] !== y2 > p[1] && p[0] < ((x2 - x1) * (p[1] - y1)) / (y2 - y1) + x1) inside = !inside
  }
  return inside
}

/** Inside the polygon: in its outer ring and none of its holes. */
export const inPolygon = (p: Point, polygon: Point[][]): boolean =>
  inRing(p, polygon[0]) && !polygon.slice(1).some((hole) => inRing(p, hole))

/** Every polygon of a GeoJSON Polygon or MultiPolygon, as rings of points. */
export function polygonsOf(geometry: { type: string; coordinates: unknown }): Point[][][] {
  if (geometry.type === 'Polygon') return [geometry.coordinates as Point[][]]
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as Point[][][]
  return []
}

/**
 * The borders between groups of polygons that tile an area (municipalities
 * into regions): every edge two different groups share, joined into lines.
 * Shared edges must match exactly on both sides, as geoBoundaries' do.
 */
export function borderLines(rings: { group: number; ring: Point[] }[]): Point[][] {
  const key = (p: Point): string => `${p[0]},${p[1]}`
  const edgeKey = (a: Point, b: Point): string => [key(a), key(b)].sort().join('|')
  const edges = new Map<string, { a: Point; b: Point; groups: Set<number> }>()
  for (const { group, ring } of rings) {
    for (let index = 0; index < ring.length; index++) {
      const a = ring[index]
      const b = ring[(index + 1) % ring.length]
      if (key(a) === key(b)) continue // a closing point repeated
      const edge = edges.get(edgeKey(a, b)) ?? { a, b, groups: new Set<number>() }
      edge.groups.add(group)
      edges.set(edgeKey(a, b), edge)
    }
  }
  // Only edges between two groups; within one, or on the outer edge, there is no border.
  const points = new Map<string, Point>()
  const next = new Map<string, Point[]>()
  for (const { a, b, groups } of edges.values()) {
    if (groups.size < 2) continue
    for (const [from, to] of [[a, b], [b, a]]) {
      points.set(key(from), from)
      next.set(key(from), [...(next.get(key(from)) ?? []), to])
    }
  }
  const used = new Set<string>()
  const lines: Point[][] = []
  const walk = (start: Point): void => {
    for (const first of next.get(key(start)) ?? []) {
      if (used.has(edgeKey(start, first))) continue
      const line = [start]
      let at = start
      let to: Point | undefined = first
      while (to) {
        used.add(edgeKey(at, to))
        line.push(to)
        at = to
        // A line goes on through points where only it passes, and stops where borders meet.
        const options: Point[] = next.get(key(at)) ?? []
        to = options.length === 2 ? options.find((point) => !used.has(edgeKey(at, point))) : undefined
      }
      lines.push(line)
    }
  }
  // From the points where three regions meet first, then whatever is left: closed loops.
  for (const [at, options] of next) if (options.length !== 2) walk(points.get(at)!)
  for (const point of points.values()) walk(point)
  return lines
}
