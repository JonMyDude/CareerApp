import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  boundsOf,
  fitView,
  frameFor,
  inPolygon,
  mercator,
  nearestPoint,
  placeLabels,
  project,
  toMap,
  toScreen,
  zoomAt
} from './geoMap.ts'

test('Mercator and the frame: Slovenia is about 1000 units across', () => {
  assert.deepEqual(mercator(0, 0), [0.5, 0.5])
  const frame = frameFor(13.37, 45.42, 16.61, 46.88)
  const [x1, y1] = project(frame, 13.37, 46.88)
  const [x2, y2] = project(frame, 16.61, 45.42)
  assert.ok(Math.abs(x1) < 1e-9 && Math.abs(y1) < 1e-9)
  assert.ok(Math.abs(x2 - 1000) < 1e-6)
  assert.ok(y2 > 600 && y2 < 700, `${y2}`)
})

test('the view: screen and map round-trip, zooming keeps the cursor still, fitting centres', () => {
  const view = { x: 40, y: -20, scale: 2.5 }
  assert.deepEqual(toMap(view, ...toScreen(view, 100, 50)), [100, 50])
  const zoomed = zoomAt(view, 300, 200, 2, 1, 10)
  assert.deepEqual(toMap(zoomed, 300, 200), toMap(view, 300, 200))
  assert.equal(zoomAt(view, 0, 0, 100, 1, 10).scale, 10)
  const fit = fitView({ minX: 0, minY: 0, maxX: 100, maxY: 50 }, 264, 264, 32)
  assert.equal(fit.scale, 2)
  assert.deepEqual(toScreen(fit, 50, 25), [132, 132])
  assert.deepEqual(
    boundsOf([
      [1, 2, 5, -3],
      [0, 9]
    ]),
    { minX: 0, minY: -3, maxX: 5, maxY: 9 }
  )
})

test('hit testing: polygons with holes, and the nearest dot within reach', () => {
  const outer = [0, 0, 10, 0, 10, 10, 0, 10]
  const hole = [4, 4, 6, 4, 6, 6, 4, 6]
  assert.equal(inPolygon(1, 1, [outer, hole]), true)
  assert.equal(inPolygon(5, 5, [outer, hole]), false)
  const dots = [
    { sx: 0, sy: 0 },
    { sx: 10, sy: 0 },
    { sx: 100, sy: 100 }
  ]
  assert.equal(nearestPoint(dots, 7, 1, 14), 1)
  assert.equal(nearestPoint(dots, 50, 50, 14), -1)
})

test('labels never overlap; earlier ones win', () => {
  const box = (x: number, y: number) => ({ minX: x, minY: y, maxX: x + 50, maxY: y + 14 })
  assert.deepEqual(placeLabels([box(0, 0), box(30, 5), box(60, 0), box(200, 200)]), [true, false, true, true])
})
