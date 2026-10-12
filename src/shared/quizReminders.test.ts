import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planQuizReminders, QUIZ_IDS, quizStreak } from './quizReminders.ts'

const times = (day: string, count: number): string[] => Array(count).fill(day)

test('quizStreak counts only days with a full quiz', () => {
  const answers = [...times('2026-10-03', 5), ...times('2026-10-04', 4), ...times('2026-10-05', 7), ...times('2026-10-06', 5)]
  // The 4th had four answers, so the run is the 5th and 6th.
  assert.deepEqual(quizStreak(answers, '2026-10-06'), { current: 2, doneToday: true, lastQuizDay: '2026-10-06' })
})

test('quizStreak keeps a streak that only needs today', () => {
  const answers = [...times('2026-10-05', 5), ...times('2026-10-06', 5), ...times('2026-10-07', 2)]
  assert.deepEqual(quizStreak(answers, '2026-10-07'), { current: 2, doneToday: false, lastQuizDay: '2026-10-06' })
  assert.equal(quizStreak(answers, '2026-10-08').current, 0)
  assert.deepEqual(quizStreak([], '2026-10-07'), { current: 0, doneToday: false, lastQuizDay: null })
})

const morning = new Date(2026, 9, 7, 8, 0)
const dayOf = (date: Date): number => date.getDate()

test('a streak at risk today gets a nudge and a last call, then four more days and a pause', () => {
  const plan = planQuizReminders({
    now: morning,
    time: '19:00',
    streak: { current: 3, doneToday: false, lastQuizDay: '2026-10-06' }
  })
  // Today (idle 1): 19:00 and 21:00. Then idle 2, 3, 4 and the pause on idle 5 (the 11th).
  assert.deepEqual(
    plan.map((nudge) => [dayOf(nudge.at), nudge.at.getHours()]),
    [[7, 19], [7, 21], [8, 19], [9, 19], [10, 19], [11, 19]]
  )
  assert.match(plan[0].title + plan[0].body, /3|4/)
  assert.match(plan[1].title + plan[1].body, /3-day|3 days/)
  assert.match(plan.at(-1)!.title, /break/)
  assert.deepEqual(plan.map((nudge) => nudge.id), [100, 101, 102, 103, 104, 105])
  assert.ok(plan.every((nudge) => nudge.id <= QUIZ_IDS.last))
})

test('done today: nothing today, and tomorrow is the day at risk', () => {
  const plan = planQuizReminders({
    now: morning,
    time: '09:00',
    streak: { current: 4, doneToday: true, lastQuizDay: '2026-10-07' }
  })
  assert.deepEqual(plan.slice(0, 3).map((nudge) => [dayOf(nudge.at), nudge.at.getHours()]), [[8, 9], [8, 21], [9, 9]])
})

test('no last call when the nudge itself is late in the evening', () => {
  const plan = planQuizReminders({
    now: morning,
    time: '20:30',
    streak: { current: 2, doneToday: false, lastQuizDay: '2026-10-06' }
  })
  assert.ok(plan.every((nudge) => nudge.at.getHours() === 20))
})

test("today's nudge is skipped once its time has passed", () => {
  const evening = new Date(2026, 9, 7, 22, 0)
  const plan = planQuizReminders({ now: evening, time: '09:00', streak: { current: 0, doneToday: false, lastQuizDay: null } })
  // Never quizzed: counted from today, so the 8th to the 11th, and the pause on the 12th.
  assert.deepEqual(plan.map((nudge) => dayOf(nudge.at)), [8, 9, 10, 11, 12])
  assert.match(plan.at(-1)!.title, /break/)
})

test('long ignored: nothing at all, and the pause is not repeated', () => {
  const plan = planQuizReminders({
    now: morning,
    time: '09:00',
    streak: { current: 0, doneToday: false, lastQuizDay: '2026-09-20' }
  })
  assert.deepEqual(plan, [])
})
