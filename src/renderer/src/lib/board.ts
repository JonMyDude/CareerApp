/**
 * The Matura blackboard without React: the view (pan and zoom), strokes in
 * board coordinates, the squared grid, and drawing ink onto a canvas. The
 * geometry is tested (board.test.ts); components/Blackboard.tsx does the input.
 */

export type ChalkColor = 'white' | 'yellow' | 'blue' | 'pink'

export const CHALK_COLORS: ChalkColor[] = ['white', 'yellow', 'blue', 'pink']

export interface Stroke {
  tool: 'pen' | 'eraser'
  color: ChalkColor
  /**
   * Line width in board units: the screen width it was drawn with, at the zoom
   * it was drawn at. Zoomed in, the pen writes finer.
   */
  size: number
  /** Drawn with a pen: each point's pressure sets the width there. */
  pressure: boolean
  /** x, y, pressure, x, y, pressure, … in board coordinates. */
  points: number[]
}

/** Where the board is on screen: board point (x, y) shows at (x·scale + view.x, y·scale + view.y). */
export interface View {
  x: number
  y: number
  scale: number
}

export const MIN_SCALE = 0.25
export const MAX_SCALE = 6
/** One square of the grid, in board units. Every fifth line is stronger. */
export const GRID = 32
/** Fine lines closer together than this, on screen, are left out. */
const MIN_FINE_LINES = 10

export const clampScale = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))

export function toBoard(view: View, sx: number, sy: number): [number, number] {
  return [(sx - view.x) / view.scale, (sy - view.y) / view.scale]
}

/** Zooms by `factor` around screen point (sx, sy), which stays where it is. */
export function zoomAt(view: View, sx: number, sy: number, factor: number): View {
  const scale = clampScale(view.scale * factor)
  const [bx, by] = toBoard(view, sx, sy)
  return { scale, x: sx - bx * scale, y: sy - by * scale }
}

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** What the ink covers, line widths included; null for a board with nothing on it. */
export function boundsOf(strokes: Stroke[]): Bounds | null {
  let bounds: Bounds | null = null
  for (const stroke of strokes) {
    // Erasing never adds ink.
    if (stroke.tool === 'eraser') continue
    const reach = stroke.size
    for (let at = 0; at < stroke.points.length; at += 3) {
      const x = stroke.points[at]
      const y = stroke.points[at + 1]
      bounds = bounds
        ? {
            minX: Math.min(bounds.minX, x - reach),
            minY: Math.min(bounds.minY, y - reach),
            maxX: Math.max(bounds.maxX, x + reach),
            maxY: Math.max(bounds.maxY, y + reach)
          }
        : { minX: x - reach, minY: y - reach, maxX: x + reach, maxY: y + reach }
    }
  }
  return bounds
}

/**
 * The view that shows `bounds` centred in a width × height box, never larger
 * than 1:1 and never smaller than `minScale`. An empty board centres its origin.
 */
export function fitView(bounds: Bounds | null, width: number, height: number, minScale = MIN_SCALE, padding = 24): View {
  if (!bounds) return { x: width / 2, y: height / 2, scale: 1 }
  const fit = Math.min(
    (width - 2 * padding) / Math.max(1, bounds.maxX - bounds.minX),
    (height - 2 * padding) / Math.max(1, bounds.maxY - bounds.minY),
    1
  )
  const scale = Math.max(minScale, fit)
  return {
    scale,
    x: width / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
    y: height / 2 - ((bounds.minY + bounds.maxY) / 2) * scale
  }
}

/** The squared grid as a CSS background that moves and scales with the view. */
export function gridStyle(view: View): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } {
  const fine = GRID * view.scale
  const lines = (color: string): string =>
    `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`
  const layers = [lines('var(--app-board-grid-major)')]
  const sizes = [`${fine * 5}px ${fine * 5}px`, `${fine * 5}px ${fine * 5}px`]
  if (fine >= MIN_FINE_LINES) {
    layers.push(lines('var(--app-board-grid)'))
    sizes.push(`${fine}px ${fine}px`, `${fine}px ${fine}px`)
  }
  return {
    backgroundImage: layers.join(', '),
    backgroundSize: sizes.join(', '),
    backgroundPosition: `${view.x}px ${view.y}px`
  }
}

/** A pen's width at one point: light pressure draws thin, a firm one thick. */
const widthAt = (stroke: Stroke, pressure: number): number =>
  stroke.pressure ? stroke.size * (0.3 + 1.2 * pressure) : stroke.size

/**
 * Draws `stroke` from point `from` on, in board coordinates (the caller sets
 * the canvas transform). Segment by segment, so a pen's width can follow its
 * pressure; round caps hide the joins. The eraser cuts the ink away
 * (destination-out), and the grid behind the canvas shows through.
 */
export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  colors: Record<ChalkColor, string>,
  from = 0
): void {
  const { points } = stroke
  ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over'
  // destination-out only reads alpha, so the eraser's colour is any opaque one.
  const ink = stroke.tool === 'eraser' ? 'black' : colors[stroke.color]
  ctx.strokeStyle = ink
  ctx.fillStyle = ink
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // A tap is a dot.
  if (points.length === 3 && from === 0) {
    ctx.beginPath()
    ctx.arc(points[0], points[1], widthAt(stroke, points[2]) / 2, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  for (let at = Math.max(3, from - (from % 3)); at < points.length; at += 3) {
    ctx.lineWidth = widthAt(stroke, (points[at - 1] + points[at + 2]) / 2)
    ctx.beginPath()
    ctx.moveTo(points[at - 3], points[at - 2])
    ctx.lineTo(points[at], points[at + 1])
    ctx.stroke()
  }
}

/** Clears the canvas and draws every stroke at `view`, on a canvas `pixelRatio` times its CSS size. */
export function drawBoard(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  colors: Record<ChalkColor, string>,
  view: View,
  pixelRatio: number
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(pixelRatio * view.scale, 0, 0, pixelRatio * view.scale, pixelRatio * view.x, pixelRatio * view.y)
  for (const stroke of strokes) drawStroke(ctx, stroke, colors)
}

/** The chalk colours from theme.css, where every colour lives. */
export function chalkColors(): Record<ChalkColor, string> {
  const css = getComputedStyle(document.documentElement)
  return Object.fromEntries(
    CHALK_COLORS.map((color) => [color, css.getPropertyValue(`--app-chalk-${color}`).trim()])
  ) as Record<ChalkColor, string>
}
