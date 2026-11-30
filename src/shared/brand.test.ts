import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BRAND_ESSENTIAL, BRAND_ID, brandTargets, essentialOnly, type BrandData } from './brand'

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

test('Samo znane: every listed species is bundled, and a round asks and offers only them', () => {
  for (const category of ['birds', 'flowers'] as const) {
    const data = JSON.parse(readFileSync(`src/renderer/src/brand/${category}.json`, 'utf8')) as BrandData
    const ids = BRAND_ESSENTIAL[category]!
    const known = essentialOnly(data, category, true)
    assert.equal(known.brands.length, ids.length, `${category}: a listed id is missing from the data`)
    const names = new Set(known.brands.map((brand) => brand.name))
    for (const target of brandTargets(known, 'car')) assert.ok(target.options.every((option) => names.has(option)))
    assert.equal(essentialOnly(data, category, false), data)
  }
  const cars = { brands: [{ id: 'audi', name: 'Audi', photos: [] }] }
  assert.equal(essentialOnly(cars, 'cars', true), cars)
})
