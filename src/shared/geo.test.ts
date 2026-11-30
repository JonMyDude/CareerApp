import assert from 'node:assert/strict'
import { test } from 'node:test'
import { distanceKm, GEO_ID, pickTargets, sloveniaTargets, type GeoHistory, type SloveniaMap } from './geo.ts'

test('distances: Ljubljana to Maribor as the crow flies', () => {
  const km = distanceKm({ lon: 14.5058, lat: 46.0514 }, { lon: 15.6459, lat: 46.5547 })
  assert.ok(km > 95 && km < 105, `${km}`)
  assert.equal(distanceKm({ lon: 14, lat: 46 }, { lon: 14, lat: 46 }), 0)
})

test('a round asks new places first, then the longest unasked; "missed" only last-wrong ones, oldest first', () => {
  const pool = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
  const history: GeoHistory = {
    a: { attempts: 1, correct: 0, last: false, at: '2026-10-02' },
    b: { attempts: 2, correct: 2, last: true, at: '2026-10-01' },
    c: { attempts: 1, correct: 0, last: false, at: '2026-10-01' }
  }
  const random = pickTargets(pool, history, 'random', 4).map((item) => item.id)
  assert.deepEqual(random, ['d', 'b', 'c', 'a'])
  assert.deepEqual(
    pickTargets(pool, history, 'missed', 5).map((item) => item.id),
    ['c', 'a']
  )
  assert.equal(pickTargets(pool, history, 'random', 2).length, 2)
})

test('same-named villages say which municipality; ids are checked', () => {
  const map: SloveniaMap = {
    land: [],
    neighbours: [],
    rivers: [],
    lakes: [],
    regions: [],
    regionBorders: [],
    municipalities: [
      { name: 'Radovljica', shapes: [] },
      { name: 'Novo mesto', shapes: [] }
    ],
    places: [
      ['n1', 'Brezje', 2, 14.2, 46.3, 0],
      ['n2', 'Brezje', 2, 15.1, 45.8, 1],
      ['n3', 'Bled', 1, 14.1, 46.4, 0],
      ['n4', 'Ljubljana', 0, 14.5, 46.05, -1]
    ]
  }
  const villages = sloveniaTargets(map, 'village')
  assert.deepEqual(
    villages.map((target) => target.hint),
    ['občina Radovljica', 'občina Novo mesto']
  )
  assert.deepEqual(
    sloveniaTargets(map, 'town').map((target) => [target.name, target.hint]),
    [
      ['Bled', undefined],
      ['Ljubljana', undefined]
    ]
  )
  assert.ok(GEO_ID.test('n123') && GEO_ID.test('cSI'))
  assert.ok(!GEO_ID.test('x1') && !GEO_ID.test('cslo'))
})
