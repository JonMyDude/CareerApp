import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BRAND_ID, brandTargets, type BrandData } from './brand'

test('Brand: every bundled question has a valid id and four distinct options, the right one among them', () => {
  const data = JSON.parse(readFileSync('src/renderer/src/brand/cars.json', 'utf8')) as BrandData
  for (const question of ['logo', 'car'] as const) {
    const targets = brandTargets(data, question)
    assert.ok(targets.length > 40, `${question}: ${targets.length} questions`)
    for (const target of targets) {
      assert.match(target.id, BRAND_ID)
      assert.equal(new Set(target.options).size, 4)
      assert.ok(target.options.includes(target.name))
    }
  }
})
