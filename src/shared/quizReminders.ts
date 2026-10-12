import { todayKey } from './date'
import { currentStreak, shiftDay } from './progress'
import { momentOn } from './reminder'
import type { QuizStreak } from './types'

/**
 * The quiz streak and the Android nudges that guard it, Duolingo-style: one
 * nudge a day at the chosen time, a "last call" in the evening while a streak
 * is about to break, and a pause once the nudges have been ignored for a while.
 * Pure, so the schedule can be tested without a phone or a clock.
 */

/** A quiz is five questions; a day with five answers counts toward the streak. */
export const QUIZ_SIZE = 5

/** Notification ids for the quiz nudges. The Daily reminders use 1–14. */
export const QUIZ_IDS = { first: 100, last: 199, test: 998 } as const

/** Where a tapped nudge sends the app: the Quiz tab, straight into a 5-question round. */
export const QUICK_QUIZ = 'quiz-quick'

/** Days without a quiz before the nudges stop. */
const PAUSE_AFTER = 5
const DAYS_AHEAD = 14
/** The evening nudge, and how much earlier the main one must be to leave room for it. */
const LAST_CALL = '21:00'
const LAST_CALL_GAP_FROM = '20:00'

/** `answerDays` holds one local day per answer, e.g. every answer's `todayKey(at)`. */
export function quizStreak(answerDays: string[], today: string): QuizStreak {
  const perDay = new Map<string, number>()
  for (const day of answerDays) perDay.set(day, (perDay.get(day) ?? 0) + 1)
  const quizDays = new Set([...perDay].filter(([, count]) => count >= QUIZ_SIZE).map(([day]) => day))

  const { streak, doneToday } = currentStreak(quizDays, today)
  let lastQuizDay: string | null = null
  for (const day of quizDays) if (lastQuizDay === null || day > lastQuizDay) lastQuizDay = day
  return { current: streak, doneToday, lastQuizDay }
}

/** Whole days since 1970 for a "YYYY-MM-DD" key; UTC, so DST can't shave an hour off. */
function dayNumber(key: string): number {
  const [year, month, day] = key.split('-').map(Number)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

function localDate(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

type Text = { title: string; body: string }

const days = (n: number): string => (n === 1 ? 'day' : 'days')

/** Several wordings per moment, rotated by date so two days in a row never match. */
const COPY = {
  atRisk: (n: number): Text[] => [
    { title: `🔥 Your ${n}-day streak is on the line`, body: '5 quick questions keep it going.' },
    { title: `Day ${n + 1} is waiting`, body: 'Five questions and your streak lives another day.' },
    { title: "Don't break the chain", body: `${n} ${days(n)} in a row. Five questions make it ${n + 1}.` }
  ],
  lastCall: (n: number): Text[] => [
    { title: `Last call for your ${n}-day streak`, body: "Two minutes, five questions. Don't let it go out." },
    { title: 'Your streak ends at midnight', body: `Save your ${n}-day streak with a quick 5-question quiz.` },
    { title: 'Still time to save it', body: `${n} ${days(n)} of work. Five questions keep it alive.` }
  ],
  fresh: (): Text[] => [
    { title: "5 questions. That's it.", body: 'Start a streak today. It takes two minutes.' },
    { title: 'Got two minutes?', body: 'A quick 5-question quiz is waiting for you.' },
    { title: 'Quiz time', body: 'Five questions a day adds up. Start your streak.' }
  ],
  comeback: (): Text[] => [
    { title: 'Quick quiz? No pressure.', body: 'Five questions to get back into it.' },
    { title: "These questions won't answer themselves", body: 'Two minutes is all it takes.' },
    { title: 'Start a new streak today', body: "Five questions and you're on day one." }
  ],
  pause: (): Text[] => [
    {
      title: "We'll take a break from reminders",
      body: "They don't seem to help right now. Your quiz is still here whenever you are."
    }
  ]
}

function pick(options: Text[], day: string): Text {
  return options[dayNumber(day) % options.length]
}

/** The morning nudge's wording for `day`, given the streak as it stands. */
export function quizNudge(streak: QuizStreak, day: string): Text {
  const idle = streak.lastQuizDay === null ? 0 : dayNumber(day) - dayNumber(streak.lastQuizDay)
  if (idle === 1 && streak.current > 0) return pick(COPY.atRisk(streak.current), day)
  if (streak.lastQuizDay !== null && idle >= 2) return pick(COPY.comeback(), day)
  return pick(COPY.fresh(), day)
}

export interface PlannedNudge extends Text {
  id: number
  at: Date
}

/**
 * The next two weeks of nudges. Days are counted from the last quiz (or today,
 * if there has never been one): the day after it is when the streak is at risk
 * and gets the evening last call too; after four days of nudges the fifth idle
 * day says it's pausing, and nothing is set after that. The next quiz moves the
 * last quiz day, so the nudges come back by themselves.
 */
export function planQuizReminders({ now, time, streak }: { now: Date; time: string; streak: QuizStreak }): PlannedNudge[] {
  const today = todayKey(now)
  const base = streak.lastQuizDay ?? today
  const planned: PlannedNudge[] = []
  let id: number = QUIZ_IDS.first

  const add = (day: string, at: string, text: Text): void => {
    const moment = momentOn(localDate(day), at)
    if (moment && moment > now) planned.push({ id: id++, at: moment, ...text })
  }

  for (let offset = 0; offset < DAYS_AHEAD; offset++) {
    const day = shiftDay(today, offset)
    const idle = dayNumber(day) - dayNumber(base)
    if (offset === 0 && streak.doneToday) continue
    if (idle >= PAUSE_AFTER) {
      if (idle === PAUSE_AFTER) add(day, time, pick(COPY.pause(), day))
      break
    }
    add(day, time, quizNudge(streak, day))
    if (idle === 1 && streak.current > 0 && time < LAST_CALL_GAP_FROM) {
      add(day, LAST_CALL, pick(COPY.lastCall(streak.current), day))
    }
  }
  return planned
}
