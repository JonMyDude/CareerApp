import { createHash } from 'node:crypto'
import { createQueue } from '@shared/queue'
import { MAX_FEEDBACK_CHARS, MIN_FEEDBACK_CHARS, type WritingFeedback } from '@shared/types'
import { generateMaturaHint, generateWritingFeedback } from './ai'
import { docs } from './docs'
import { findTask, pageImage } from './matura'

/**
 * The Matura tutor: hints for a task, and feedback on a written essay. Both
 * send the task's pages and its official navodila to Gemini, and both are
 * cached, so asking again costs nothing: hints per task and level in
 * "matura-hints", feedback per task and exact text in "writing-feedback".
 */

const queue = createQueue()
export const MAX_HINT_LEVEL = 3
const FEEDBACK_KEPT = 40

async function readHints(): Promise<Record<string, string[]>> {
  const raw = (await docs().read('matura-hints')) as { hints?: unknown } | null
  return raw?.hints && typeof raw.hints === 'object' ? (raw.hints as Record<string, string[]>) : {}
}

/** The hint at `level`, and every one below it, made one level at a time. */
export async function maturaHint(taskId: unknown, level: unknown): Promise<string[]> {
  if (!Number.isInteger(level) || (level as number) < 1 || (level as number) > MAX_HINT_LEVEL) {
    throw new Error('Ni takega namiga.')
  }
  const task = await findTask(taskId)
  const cached = (await readHints())[task.id] ?? []
  if (cached.length >= (level as number)) return cached.slice(0, level as number)

  const [pages, solution] = await Promise.all([
    Promise.all(task.images.map(pageImage)),
    Promise.all(task.solution.map(pageImage))
  ])
  const hints = [...cached]
  while (hints.length < (level as number)) {
    hints.push(await generateMaturaHint(hints.length + 1, hints, pages, solution))
  }
  await queue(async () => {
    const all = await readHints()
    all[task.id] = hints
    await docs().write('matura-hints', { hints: all })
  })
  return hints
}

interface FeedbackRow {
  key: string
  feedback: WritingFeedback
  at: string
}

async function readFeedback(): Promise<FeedbackRow[]> {
  const raw = (await docs().read('writing-feedback')) as { items?: unknown } | null
  return Array.isArray(raw?.items) ? (raw.items as FeedbackRow[]) : []
}

/** An essay assessed against its task's official criteria. The same text is only assessed once. */
export async function writingFeedback(taskId: unknown, essay: unknown): Promise<WritingFeedback> {
  const task = await findTask(taskId)
  if (task.kind !== 'essay') throw new Error('Povratna informacija je le za pisne sestavke.')
  const text = typeof essay === 'string' ? essay.trim() : ''
  if (text.length < MIN_FEEDBACK_CHARS) throw new Error('Besedilo je prekratko za oceno. Napiši vsaj nekaj odstavkov.')
  if (text.length > MAX_FEEDBACK_CHARS) throw new Error('Besedilo je predolgo za eno oceno.')

  const key = createHash('sha256').update(`${task.id}\n${text}`).digest('hex').slice(0, 32)
  const hit = (await readFeedback()).find((row) => row.key === key)
  if (hit) return hit.feedback

  const [pages, solution] = await Promise.all([
    Promise.all(task.images.map(pageImage)),
    Promise.all(task.solution.map(pageImage))
  ])
  const feedback = await generateWritingFeedback(text, pages, solution)
  await queue(async () => {
    const items = [...(await readFeedback()), { key, feedback, at: new Date().toISOString() }].slice(-FEEDBACK_KEPT)
    await docs().write('writing-feedback', { items })
  })
  return feedback
}
