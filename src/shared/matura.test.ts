import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickTasks, type MaturaHistory, type MaturaParams, type MaturaTask } from './matura.ts'

const task = (year: number, rok: number, part: number, number: number, kind: MaturaTask['kind'] = 'task'): MaturaTask => ({
  id: `mat-${year}-${rok}-1-${part}-${number}`,
  subject: 'mat',
  year,
  rok,
  pola: 1,
  part,
  number,
  kind,
  points: 4,
  minutes: 120,
  images: [],
  context: [],
  solution: []
})

const tasks = [task(2025, 1, 2, 1), task(2025, 1, 1, 2), task(2025, 1, 1, 1), task(2024, 2, 1, 1), task(2024, 1, 1, 1), task(2024, 1, 1, 9, 'essay')]
const params: MaturaParams = { subject: 'mat', pola: 0, yearFrom: 2024, yearTo: 2025, rok: 0, count: 10, mode: 'random', sitting: '' }
const at = (iso: string, last = 4): MaturaHistory[string] => ({ last, best: last, max: 4, attempts: 1, at: iso })

test('random: never-attempted tasks first, then the least recently attempted; essays never', () => {
  const history: MaturaHistory = {
    'mat-2025-1-1-1-1': at('2026-01-02'),
    'mat-2024-1-1-1-1': at('2026-01-01')
  }
  const ids = pickTasks(tasks, history, params).map((picked) => picked.id)
  assert.deepEqual(new Set(ids.slice(0, 3)), new Set(['mat-2025-1-1-2-1', 'mat-2025-1-1-1-2', 'mat-2024-2-1-1-1']))
  assert.deepEqual(ids.slice(3), ['mat-2024-1-1-1-1', 'mat-2025-1-1-1-1'])
  assert.equal(pickTasks(tasks, history, { ...params, count: 2 }).length, 2)
  assert.deepEqual(pickTasks(tasks, {}, { ...params, rok: 2 }).map((picked) => picked.id), ['mat-2024-2-1-1-1'])
})

test('missed: last scored below full marks, oldest first', () => {
  const history: MaturaHistory = {
    'mat-2025-1-1-1-1': at('2026-01-02', 1),
    'mat-2024-1-1-1-1': at('2026-01-01', 3),
    'mat-2024-2-1-1-1': at('2026-01-03', 4)
  }
  assert.deepEqual(
    pickTasks(tasks, history, { ...params, mode: 'missed' }).map((picked) => picked.id),
    ['mat-2024-1-1-1-1', 'mat-2025-1-1-1-1']
  )
})

test('pola: one sitting in exam order, whatever the count', () => {
  assert.deepEqual(
    pickTasks(tasks, {}, { ...params, mode: 'pola', sitting: '2025-1', count: 1 }).map((picked) => picked.id),
    ['mat-2025-1-1-1-1', 'mat-2025-1-1-1-2', 'mat-2025-1-1-2-1']
  )
})
