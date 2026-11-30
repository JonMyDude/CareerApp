import { randomUUID } from 'node:crypto'
import { allSubjects, RAZREDI } from '@shared/curriculum'
import { createQueue } from '@shared/queue'
import { MAX_EXAM_DESCRIPTION, type Exam, type ExamInput } from '@shared/types'
import { docs } from './docs'

/** The Quiz tab's exam calendar: one document, soonest first. No AI call. */

const queue = createQueue()
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_EXAMS = 300

function isExam(value: unknown): value is Exam {
  const v = value as Record<string, unknown> | null
  return typeof v?.id === 'string' && typeof v.date === 'string' && typeof v.predmet === 'string'
}

async function read(): Promise<Exam[]> {
  const parsed = (await docs().read('exams')) as { exams?: unknown } | null
  return Array.isArray(parsed?.exams) ? parsed.exams.filter(isExam) : []
}

export async function listExams(): Promise<Exam[]> {
  return (await read()).sort((a, b) => a.date.localeCompare(b.date))
}

function clean(input: unknown): ExamInput {
  const { date, predmet, razred, opis } = (input ?? {}) as Record<string, unknown>
  // A real calendar day: 2026-02-30 fails the round trip.
  if (typeof date !== 'string' || !DATE.test(date) || !new Date(`${date}T00:00:00Z`).toISOString().startsWith(date)) {
    throw new Error('Izberi datum.')
  }
  if (typeof predmet !== 'string' || !allSubjects().includes(predmet)) throw new Error('Izberi predmet.')
  if (razred !== '' && !(typeof razred === 'string' && RAZREDI.includes(razred))) throw new Error('Neznan razred.')
  const description = typeof opis === 'string' ? opis.trim() : ''
  if (description.length > MAX_EXAM_DESCRIPTION) {
    throw new Error(`Opis je predolg (največ ${MAX_EXAM_DESCRIPTION} znakov).`)
  }
  return { date, predmet, razred, opis: description }
}

/** Adds an exam when `id` is null, otherwise replaces that one's details. */
export function saveExam(id: unknown, input: unknown): Promise<Exam> {
  const details = clean(input)
  return queue(async () => {
    const exams = await read()
    let exam = exams.find((item) => item.id === id)
    if (id !== null && !exam) throw new Error('Tega preverjanja ni več.')
    if (exam) Object.assign(exam, details)
    else {
      if (exams.length >= MAX_EXAMS) throw new Error('V koledarju je preveč preverjanj. Izbriši pretekla.')
      exam = { id: randomUUID(), ...details, createdAt: new Date().toISOString() }
      exams.push(exam)
    }
    await docs().write('exams', { exams })
    return exam
  })
}

export function removeExam(id: unknown): Promise<void> {
  return queue(async () => {
    const exams = await read()
    await docs().write('exams', { exams: exams.filter((exam) => exam.id !== id) })
  })
}
