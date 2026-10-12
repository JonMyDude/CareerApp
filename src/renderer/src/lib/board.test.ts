import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boundsOf, fitView, gridStyle, MAX_SCALE, MIN_SCALE, toBoard, zoomAt, type Stroke } from './board.ts'

const stroke = (points: number[], size = 4, tool: Stroke['tool'] = 'pen'): Stroke => ({
  tool,
  color: 'white',
  size,
  pressure: false,
  points
})

test('zooming keeps the point under the fingers where it is, within limits', () => {
  const view = { x: 40, y: -20, scale: 1.5 }
  const before = toBoard(view, 200, 300)
  const zoomed = zoomAt(view, 200, 300, 2)
  assert.equal(zoomed.scale, 3)
  assert.deepEqual(toBoard(zoomed, 200, 300), before)

  assert.equal(zoomAt(view, 0, 0, 100).scale, MAX_SCALE)
  assert.equal(zoomAt(view, 0, 0, 0.001).scale, MIN_SCALE)
})

test('bounds cover the ink and its width, not the eraser', () => {
  assert.equal(boundsOf([]), null)
  const strokes = [stroke([0, 0, 0.5, 100, 50, 0.5], 4), stroke([500, 500, 0.5], 40, 'eraser')]
  assert.deepEqual(boundsOf(strokes), { minX: -4, minY: -4, maxX: 104, maxY: 54 })
})

test('fitting centres the drawing, at most at 1:1', () => {
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 500 }
  const view = fitView(bounds, 548, 300, 0)
  assert.equal(view.scale, 0.5)
  // The drawing's centre lands in the middle of the box.
  assert.deepEqual([500 * view.scale + view.x, 250 * view.scale + view.y], [274, 150])

  // A small drawing isn't blown up past 1:1, and an empty board centres its origin.
  assert.equal(fitView({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 400, 400).scale, 1)
  assert.deepEqual(fitView(null, 400, 300), { x: 200, y: 150, scale: 1 })
  // The fullscreen board keeps to its own zoom limit.
  assert.equal(fitView({ minX: 0, minY: 0, maxX: 100000, maxY: 10 }, 400, 300).scale, MIN_SCALE)
})

test('the grid follows the view, and drops its fine lines when they would crowd', () => {
  const near = gridStyle({ x: 12, y: -7, scale: 1 })
  assert.equal(near.backgroundPosition, '12px -7px')
  assert.equal(near.backgroundSize.split(', ').length, 4)
  assert.match(near.backgroundSize, /^160px 160px, 160px 160px, 32px 32px/)
  assert.equal(gridStyle({ x: 0, y: 0, scale: 0.25 }).backgroundSize.split(', ').length, 2)
})
