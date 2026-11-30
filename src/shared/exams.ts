import type { Exam } from './types'

/**
 * Exams in the Quiz tab's calendar. Pure, shared by the cloud (validation)
 * and the renderer (countdowns, which exam a quiz practises for).
 */

/** Whole days from `today` to `date`, both YYYY-MM-DD: 0 today, negative once past. */
export function daysUntil(date: string, today: string): number {
  const utc = (key: string): number => {
    const [year, month, day] = key.split('-').map(Number)
    return Date.UTC(year, month - 1, day)
  }
  return Math.round((utc(date) - utc(today)) / 86_400_000)
}

/** "danes", "jutri", "čez 2 dneva", "čez 9 dni", "mimo" */
export function countdownLabel(days: number): string {
  if (days < 0) return 'mimo'
  if (days === 0) return 'danes'
  if (days === 1) return 'jutri'
  return `čez ${days} ${days === 2 ? 'dneva' : 'dni'}`
}

/**
 * The exam a quiz in this subject practises for: the nearest one still ahead
 * (today counts) that says what it covers. None, and the quiz is as before.
 */
export function focusExam(exams: Exam[], predmet: string, today: string): Exam | undefined {
  return exams
    .filter((exam) => exam.predmet === predmet && exam.opis.trim() && exam.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
}
