import assert from 'node:assert/strict'
import { test } from 'node:test'
import { borderLines, clipRing, inPolygon, lineLength, pack, ringArea, simplify, simplifyRing, type Point } from './shapes.ts'

test('simplify drops points close to the line and keeps the corners', () => {
  const line: Point[] = [
    [0, 0],
    [1, 0.001],
    [2, 0],
    [2, 2]
  ]
  assert.deepEqual(simplify(line, 0.01), [
    [0, 0],
    [2, 0],
    [2, 2]
  ])
  assert.deepEqual(simplify(line, 0), line)
  // A ring that collapses to a line is no shape at all.
  assert.equal(
    simplifyRing(
      [
        [0, 0],
        [1, 0.0001],
        [2, 0],
        [0, 0]
      ],
      0.01
    ),
    null
  )
})

test('a ring is clipped to the box', () => {
  const square: Point[] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4]
  ]
  const clipped = clipRing(square, { west: 2, south: -1, east: 10, north: 10 })
  assert.ok(clipped)
  assert.equal(ringArea(clipped), 8)
  assert.equal(clipRing(square, { west: 5, south: 5, east: 6, north: 6 }), null)
})

test('points in polygons, holes excluded', () => {
  const outer: Point[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10]
  ]
  const hole: Point[] = [
    [4, 4],
    [6, 4],
    [6, 6],
    [4, 6]
  ]
  assert.equal(inPolygon([1, 1], [outer, hole]), true)
  assert.equal(inPolygon([5, 5], [outer, hole]), false)
  assert.equal(inPolygon([11, 5], [outer]), false)
})

test('lengths, areas and packing', () => {
  assert.equal(
    lineLength([
      [0, 0],
      [3, 4]
    ]),
    5
  )
  assert.equal(
    ringArea([
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2]
    ]),
    4
  )
  assert.deepEqual(pack([[14.505751, 46.051426]], 4), [14.5058, 46.0514])
})

test('borderLines keeps only the edges between groups, joined into one line', () => {
  // Three unit squares in a row: the first two one group, the third another.
  const square = (x: number): Point[] => [
    [x, 0],
    [x + 1, 0],
    [x + 1, 1],
    [x, 1]
  ]
  const lines = borderLines([
    { group: 0, ring: square(0) },
    { group: 0, ring: square(1) },
    { group: 1, ring: [...square(2), [2, 0]] }
  ])
  assert.equal(lines.length, 1)
  assert.deepEqual(
    lines[0].map((point) => point.join()).sort(),
    ['2,0', '2,1']
  )
  // A line through several edges comes out whole.
  const tall = (x: number): Point[] => [
    [x, 0],
    [x + 1, 0],
    [x + 1, 1],
    [x + 1, 2],
    [x, 2],
    [x, 1]
  ]
  const joined = borderLines([
    { group: 0, ring: tall(0) },
    { group: 1, ring: tall(1) }
  ])
  assert.equal(joined.length, 1)
  assert.equal(joined[0].length, 3)
})
