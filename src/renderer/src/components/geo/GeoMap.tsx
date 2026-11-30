import { useEffect, useRef, useState } from 'react'
import { Box, Flex, IconButton, Text } from '@chakra-ui/react'
import { LuMaximize, LuMinus, LuPlus } from 'react-icons/lu'
import type { GeoKind } from '@shared/geo'
import {
  fitView,
  inPolygon,
  nearestPoint,
  placeLabels,
  toMap,
  toScreen,
  zoomAt,
  type Rect,
  type View
} from '../../lib/geoMap'
import type { MapModel, MapPoint } from './mapModel'

/** Places to point out, always named: the right answer, a wrong pick. */
export interface Mark {
  id: string
  tone: 'hit' | 'miss'
}

interface Props {
  model: MapModel
  /** What a round asks for: its dots show at every zoom, and are the ones a tap can pick. */
  kind: GeoKind
  /** Every name drawn as a placeholder, except the marked places'. */
  hideNames: boolean
  /** Slovenia's regions, faintly: their borders and names under everything else. */
  regions: boolean
  marks: Mark[]
  /** A line from the first mark to the second: how far off a wrong pick was. */
  line: boolean
  /** Changing `key` flies the map to show these places. */
  focus: { ids: string[]; key: number } | null
  /** Null when nothing is being asked: then taps do nothing. */
  onPick: ((id: string) => void) | null
}

const PLACEHOLDER = '• • •'
const FONT = '"Archivo Variable", Archivo, system-ui, sans-serif'
/** How far a tap may land from a dot and still pick it, in px. */
const REACH = 18
/** Zoom range, as multiples of the scale that fits the whole map. */
const MIN_ZOOM = 0.7
const MAX_ZOOM = 70

/** The map's colours, from theme.css (read at each draw, so a theme switch shows at once). */
function palette(): Record<string, string> {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string): string => style.getPropertyValue(`--app-map-${name}`).trim()
  return Object.fromEntries(
    ['water', 'land', 'landOther', 'border', 'line', 'region', 'river', 'dot', 'label', 'halo', 'hit', 'miss'].map((role) => [
      role,
      read(role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`))
    ])
  )
}

const pickable = (kind: GeoKind, point: MapPoint): boolean =>
  kind === 'country' ? point.rank === 3 : kind === 'town' ? point.rank < 2 : point.rank === 2

/**
 * The GeoFind map: one canvas, drawn by hand — thousands of dots as React
 * elements would crawl. Drag to pan, wheel or pinch to zoom, tap a dot (or a
 * country) to answer. Names show by zoom: cities always, towns soon, villages
 * close in, and never on top of each other.
 */
export default function GeoMap({ model, kind, hideNames, regions, marks, line, focus, onPick }: Props): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef<View>({ x: 0, y: 0, scale: 1 })
  const fitScale = useRef(1)
  const size = useRef({ width: 0, height: 0 })
  const frame = useRef(0)
  const props = useRef({ model, kind, hideNames, regions, marks, line, onPick })
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    props.current = { model, kind, hideNames, regions, marks, line, onPick }
    redraw()
  })

  function redraw(): void {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(draw)
  }

  function draw(): void {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context || size.current.width === 0) return
    const { model, kind, hideNames, regions, marks, line } = props.current
    const { width, height } = size.current
    const dpr = window.devicePixelRatio || 1
    const colors = palette()
    const v = view.current
    const z = v.scale / fitScale.current
    const inView = (sx: number, sy: number): boolean => sx > -40 && sy > -20 && sx < width + 40 && sy < height + 20

    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.fillStyle = colors.water
    context.fillRect(0, 0, width, height)

    // Shapes, in map units; line widths kept to screen pixels.
    context.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.x, dpr * v.y)
    context.lineJoin = 'round'
    for (const layer of model.layers) {
      context.save()
      if (layer.clip && model.land) context.clip(model.land, 'evenodd')
      if (layer.fill) {
        context.fillStyle = colors[layer.fill]
        context.fill(layer.path, 'evenodd')
      }
      if (layer.stroke) {
        context.strokeStyle = colors[layer.stroke]
        context.lineWidth = (layer.width ?? 1) / v.scale
        context.stroke(layer.path)
      }
      context.restore()
    }
    if (regions && model.regions) {
      context.strokeStyle = colors.region
      context.lineWidth = 1.4 / v.scale
      context.setLineDash([5 / v.scale, 4 / v.scale])
      context.stroke(model.regions.borders)
      context.setLineDash([])
    }

    // Dots and names, in screen pixels.
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (regions && model.regions) {
      // Spaced capitals in the line colour, no halo: an atlas's region names, read past easily.
      context.font = `600 ${Math.min(22, 12 + z * 2)}px ${FONT}`
      context.letterSpacing = '0.25em'
      context.textAlign = 'center'
      context.fillStyle = colors.region
      for (const label of model.regions.labels) {
        const [sx, sy] = toScreen(v, label.x, label.y)
        if (inView(sx, sy)) context.fillText(label.name.toUpperCase(), sx, sy)
      }
      context.letterSpacing = '0px'
      context.textAlign = 'left'
    }
    const marked = new Map(marks.map((mark) => [mark.id, mark.tone]))
    // Villages only when villages are asked for: in a town round they were just grey noise.
    const showDot = (point: MapPoint): boolean => point.rank !== 3 && (point.rank < 2 || pickable(kind, point))
    const showName = (point: MapPoint): boolean =>
      point.rank === 0 ||
      point.rank === 3 ||
      (point.rank === 1 && z >= 1) ||
      (point.rank === 2 && pickable(kind, point) && z >= 4.5)

    const labels: { point: MapPoint; sx: number; sy: number; text: string; rect: Rect }[] = []
    for (const point of model.points) {
      const [sx, sy] = toScreen(v, point.x, point.y)
      if (!inView(sx, sy) || marked.has(point.id)) continue
      if (showDot(point)) {
        const radius = point.rank === 0 ? 4.5 : point.rank === 1 ? 3.5 : z < 3 ? 1.7 : 2.6
        context.beginPath()
        context.arc(sx, sy, radius, 0, Math.PI * 2)
        context.fillStyle = colors.dot
        context.fill()
      }
      if (showName(point)) {
        const text = hideNames ? PLACEHOLDER : point.name
        const fontSize = point.rank === 0 ? 13 : point.rank === 3 ? 11.5 : 11.5
        context.font = `${point.rank === 0 ? 700 : 600} ${fontSize}px ${FONT}`
        const textWidth = context.measureText(text).width
        const tx = point.rank === 3 ? sx - textWidth / 2 : sx + 6
        const ty = point.rank === 3 ? sy : sy - 6
        labels.push({
          point,
          sx: tx,
          sy: ty,
          text,
          rect: { minX: tx - 2, minY: ty - fontSize, maxX: tx + textWidth + 2, maxY: ty + 3 }
        })
      }
    }

    const fits = placeLabels(labels.map((label) => label.rect))
    context.lineWidth = 3
    context.strokeStyle = colors.halo
    context.fillStyle = colors.label
    labels.forEach((label, index) => {
      if (!fits[index]) return
      context.font = `${label.point.rank === 0 ? 700 : 600} ${label.point.rank === 0 ? 13 : 11.5}px ${FONT}`
      context.strokeText(label.text, label.sx, label.sy)
      context.fillText(label.text, label.sx, label.sy)
    })

    // Marked places last, on top, always named.
    const markedPoints = marks
      .map((mark) => ({ mark, point: model.points.find((point) => point.id === mark.id) }))
      .filter((row): row is { mark: Mark; point: MapPoint } => Boolean(row.point))
    if (line && markedPoints.length === 2) {
      const [a, b] = markedPoints.map(({ point }) => toScreen(v, point.x, point.y))
      context.setLineDash([6, 5])
      context.strokeStyle = colors.label
      context.lineWidth = 1.5
      context.beginPath()
      context.moveTo(a[0], a[1])
      context.lineTo(b[0], b[1])
      context.stroke()
      context.setLineDash([])
    }
    for (const { mark, point } of markedPoints) {
      const [sx, sy] = toScreen(v, point.x, point.y)
      const color = mark.tone === 'hit' ? colors.hit : colors.miss
      if (point.rank === 3) {
        // A country is lit up whole.
        context.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.x, dpr * v.y)
        context.fillStyle = color
        context.globalAlpha = 0.55
        for (const shape of model.countries.get(point.id) ?? []) {
          const path = new Path2D()
          for (const ring of shape) {
            path.moveTo(ring[0], ring[1])
            for (let at = 2; at < ring.length; at += 2) path.lineTo(ring[at], ring[at + 1])
            path.closePath()
          }
          context.fill(path, 'evenodd')
        }
        context.globalAlpha = 1
        context.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      context.beginPath()
      context.arc(sx, sy, point.rank === 3 ? 5 : 7, 0, Math.PI * 2)
      context.fillStyle = color
      context.fill()
      context.lineWidth = 2.5
      context.strokeStyle = colors.halo
      context.stroke()
      context.font = `700 13.5px ${FONT}`
      context.lineWidth = 4
      context.strokeText(point.name, sx + 10, sy - 8)
      context.fillStyle = colors.label
      context.fillText(point.name, sx + 10, sy - 8)
    }
  }

  function setView(next: View): void {
    view.current = next
    setZoom(next.scale / fitScale.current)
    redraw()
  }

  /** `maxZoom`: one place alone would otherwise fill the screen; some country round it helps. */
  function fitTo(rect: Rect, animate: boolean, maxZoom = 30): void {
    const { width, height } = size.current
    const target = fitView(rect, width, height, 64)
    target.scale = Math.min(target.scale, fitScale.current * maxZoom)
    const centre = { x: (rect.minX + rect.maxX) / 2, y: (rect.minY + rect.maxY) / 2 }
    target.x = width / 2 - centre.x * target.scale
    target.y = height / 2 - centre.y * target.scale
    if (!animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setView(target)
    const start = view.current
    const began = performance.now()
    const step = (now: number): void => {
      const t = Math.min(1, (now - began) / 450)
      const ease = 1 - (1 - t) ** 3
      // Interpolating the scale logarithmically keeps the zoom feeling even.
      const scale = Math.exp(Math.log(start.scale) + (Math.log(target.scale) - Math.log(start.scale)) * ease)
      const from = toMap(start, width / 2, height / 2)
      const x = from[0] + (centre.x - from[0]) * ease
      const y = from[1] + (centre.y - from[1]) * ease
      setView({ scale, x: width / 2 - x * scale, y: height / 2 - y * scale })
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  function home(animate = true): void {
    fitTo(props.current.model.home, animate)
  }

  // The canvas follows its box; the first size fits the whole map.
  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width === 0 || height === 0) return
      const first = size.current.width === 0
      size.current = { width, height }
      const dpr = window.devicePixelRatio || 1
      if (canvas.current) {
        canvas.current.width = Math.round(width * dpr)
        canvas.current.height = Math.round(height * dpr)
      }
      fitScale.current = fitView(props.current.model.home, width, height, 32).scale
      if (first) home(false)
      else redraw()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // A new map (village rounds use Slovenia, countries the world) starts fitted.
  useEffect(() => {
    if (size.current.width === 0) return
    fitScale.current = fitView(model.home, size.current.width, size.current.height, 32).scale
    home(false)
  }, [model])

  useEffect(() => {
    if (!focus || size.current.width === 0) return
    const points = focus.ids
      .map((id) => model.points.find((point) => point.id === id))
      .filter((point): point is MapPoint => Boolean(point))
    if (points.length === 0) return
    const rect = {
      minX: Math.min(...points.map((point) => point.x)),
      minY: Math.min(...points.map((point) => point.y)),
      maxX: Math.max(...points.map((point) => point.x)),
      maxY: Math.max(...points.map((point) => point.y))
    }
    // Never zoom in: leave the view alone when the places are on screen,
    // otherwise pan (and zoom out only as far as needed) to show them.
    const { width, height } = size.current
    const v = view.current
    const visible = points.every((point) => {
      const [sx, sy] = toScreen(v, point.x, point.y)
      return sx >= 32 && sy >= 32 && sx <= width - 32 && sy <= height - 32
    })
    if (!visible) fitTo(rect, true, v.scale / fitScale.current)
  }, [focus?.key])

  // Wheel and trackpad pinch zoom at the cursor.
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0018))
      zoomBy(factor, event.clientX - rect.left, event.clientY - rect.top)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  function zoomBy(factor: number, sx = size.current.width / 2, sy = size.current.height / 2): void {
    setView(zoomAt(view.current, sx, sy, factor, fitScale.current * MIN_ZOOM, fitScale.current * MAX_ZOOM))
  }

  // Pointers: one drags, two pinch; a tap that barely moved picks.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{
    x: number
    y: number
    at: number
    moved: number
    pinch?: { distance: number; view: View; mid: [number, number] }
  } | null>(null)

  const local = (event: React.PointerEvent): [number, number] => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return [event.clientX - rect.left, event.clientY - rect.top]
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>): void {
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A pointer the browser no longer tracks: dragging still works without capture.
    }
    const [x, y] = local(event)
    pointers.current.set(event.pointerId, { x, y })
    if (pointers.current.size === 1) gesture.current = { x, y, at: performance.now(), moved: 0 }
    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()]
      gesture.current.pinch = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        view: view.current,
        mid: [(a.x + b.x) / 2, (a.y + b.y) / 2]
      }
      gesture.current.moved = Infinity
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>): void {
    const previous = pointers.current.get(event.pointerId)
    if (!previous || !gesture.current) return
    const [x, y] = local(event)
    pointers.current.set(event.pointerId, { x, y })
    const pinch = gesture.current.pinch
    if (pinch && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const mid: [number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2]
      const scaled = zoomAt(
        pinch.view,
        pinch.mid[0],
        pinch.mid[1],
        Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance,
        fitScale.current * MIN_ZOOM,
        fitScale.current * MAX_ZOOM
      )
      setView({ ...scaled, x: scaled.x + mid[0] - pinch.mid[0], y: scaled.y + mid[1] - pinch.mid[1] })
      return
    }
    gesture.current.moved += Math.hypot(x - previous.x, y - previous.y)
    if (gesture.current.moved > 5)
      setView({ ...view.current, x: view.current.x + x - previous.x, y: view.current.y + y - previous.y })
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>): void {
    const [x, y] = local(event)
    pointers.current.delete(event.pointerId)
    const tap = gesture.current && gesture.current.moved <= 5 && performance.now() - gesture.current.at < 600
    if (pointers.current.size === 0) gesture.current = null
    else if (gesture.current) gesture.current.pinch = undefined
    if (tap) pick(x, y, event.pointerType === 'touch' ? REACH + 6 : REACH)
  }

  function pick(sx: number, sy: number, reach: number): void {
    const { model, kind, onPick } = props.current
    if (!onPick) return
    const v = view.current
    const candidates = model.points.filter((point) => pickable(kind, point))
    if (kind === 'country') {
      const [mx, my] = toMap(v, sx, sy)
      const hit = candidates.find((point) =>
        (model.countries.get(point.id) ?? []).some((shape) => inPolygon(mx, my, shape))
      )
      if (hit) return onPick(hit.id)
    }
    const screen = candidates.map((point) => {
      const [px, py] = toScreen(v, point.x, point.y)
      return { sx: px, sy: py }
    })
    const index = nearestPoint(screen, sx, sy, reach)
    if (index >= 0) onPick(candidates[index].id)
  }

  return (
    <Box ref={box} position="relative" w="full" h="full" overflow="hidden" data-geo-map>
      <canvas
        ref={canvas}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          touchAction: 'none',
          cursor: onPick ? 'crosshair' : 'grab'
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label="Zemljevid"
        role="img"
      />
      <Flex position="absolute" right="3" bottom="3" direction="column" gap="1" data-geo-controls>
        {[
          { label: 'Povečaj', icon: <LuPlus />, run: () => zoomBy(1.6) },
          { label: 'Pomanjšaj', icon: <LuMinus />, run: () => zoomBy(1 / 1.6) },
          { label: 'Ves zemljevid', icon: <LuMaximize />, run: () => home() }
        ].map((control) => (
          <IconButton
            key={control.label}
            aria-label={control.label}
            title={control.label}
            size="sm"
            bg="app.surface"
            color="app.text"
            borderWidth="1px"
            borderColor="app.border"
            borderRadius="10px"
            boxShadow="app"
            _hover={{ bg: 'app.surfaceHover' }}
            onClick={control.run}
          >
            {control.icon}
          </IconButton>
        ))}
        <Text fontSize="10.5px" textAlign="center" color="app.textFaint" fontVariantNumeric="tabular-nums">
          {zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×
        </Text>
      </Flex>
      <Text position="absolute" left="2" bottom="1.5" fontSize="10px" color="app.textFaint" pointerEvents="none">
        © OpenStreetMap contributors · geoBoundaries · Natural Earth
      </Text>
    </Box>
  )
}
