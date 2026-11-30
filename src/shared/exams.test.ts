import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countdownLabel, daysUntil, focusExam } from './exams.ts'
import type { Exam } from './types.ts'

const exam = (date: string, predmet: string, opis: string): Exam => ({
  id: `${date}-${predmet}`,
  date,
  predmet,
  razred: '',
  opis,
  createdAt: ''
})

test('days until an exam, across months and a DST change', () => {
  assert.equal(daysUntil('2026-10-13', '2026-10-13'), 0)
  assert.equal(daysUntil('2026-11-02', '2026-10-13'), 20)
  assert.equal(daysUntil('2026-10-12', '2026-10-13'), -1)
  assert.deepEqual([0, 1, 2, 5, -3].map(countdownLabel), ['danes', 'jutri', 'čez 2 dneva', 'čez 5 dni', 'mimo'])
})

test('a quiz aims at the nearest coming exam that says what it covers, or at nothing', () => {
  const exams = [
    exam('2026-10-10', 'Matematika', 'odvodi'), // past
    exam('2026-10-20', 'Matematika', ''), // no description
    exam('2026-11-05', 'Matematika', 'kvadratna funkcija'),
    exam('2026-10-30', 'Matematika', 'logaritmi'),
    exam('2026-10-14', 'Fizika', 'sile')
  ]
  assert.equal(focusExam(exams, 'Matematika', '2026-10-13')?.opis, 'logaritmi')
  assert.equal(focusExam(exams, 'Fizika', '2026-10-14')?.opis, 'sile', 'the day of the exam still counts')
  assert.equal(focusExam(exams, 'Fizika', '2026-10-15'), undefined)
  assert.equal(focusExam([], 'Matematika', '2026-10-13'), undefined)
})
