import { create } from 'zustand'
import { RANDOM, RAZREDI, resolveSelection, subjectsFor } from '@shared/curriculum'
import { todayKey } from '@shared/date'
import { daysUntil, focusExam } from '@shared/exams'
import { QUIZ_SIZE } from '@shared/quizReminders'
import type { Exam, QuestionRequest, QuizAnswerMeta, QuizQuestion, ReviewQuestion } from '@shared/types'
import { ipcErrorMessage } from './ipcError'
import { loadQuizSelection } from './quizPrefs'
import { useExamsStore } from './useExamsStore'
import { refreshUsage } from './useUsageStore'

/**
 * Quiz state. Independent of the other two tabs — this feature shares nothing
 * with interests or daily suggestions beyond the API key.
 *
 * Two shapes are kept deliberately:
 *   - `selection` is what the user picked, which may say RANDOM
 *   - `config`    is what was actually drawn for the round on screen
 *
 * Keeping both means a random selection draws a fresh subject every round
 * instead of locking to whatever came up first.
 *
 * ## Prefetch, and why it is not eager
 *
 * A batch costs ~1540 tokens and the input half is fixed overhead, so a
 * speculative fetch that is never used doubles the cost of a round. The spec
 * asks for a prefetch, but fetching during the FIRST round is a pure bet: most
 * of the time the user stops there. So the first "next round" is fetched on
 * demand, and only once the user has actually continued do we prefetch ahead.
 *
 * A batch that has been paid for is never thrown away either — if it is still
 * unused when the user restarts with the same settings, it is consumed instead
 * of buying another.
 */

type Status = 'setup' | 'loading' | 'playing' | 'finished' | 'error'

/**
 * 'new' rounds come from the model. 'review' rounds re-ask past mistakes from
 * quiz-history.json: no AI call, no prefetch, and nothing marked as seen.
 */
export type QuizMode = 'new' | 'review'

/** How far from the end of the batch to start fetching the next one. */
const PREFETCH_REMAINING = 2

/** A batch bought ahead, with the round it was drawn for and the selection it belongs to. */
interface Prefetched {
  questions: QuizQuestion[]
  config: QuestionRequest
  selection: QuestionRequest
}

interface QuizState {
  mode: QuizMode
  /** What the user picked; may hold RANDOM in either field. */
  selection: QuestionRequest | null
  config: QuestionRequest | null
  /** In review mode these are ReviewQuestions, each carrying its own subject and class. */
  questions: QuizQuestion[]
  index: number
  /** Chosen answer per question index; undefined until answered. */
  answers: Record<number, number>
  status: Status
  error: string | null
  prefetched: Prefetched | null
  prefetching: boolean
  /** Set once the user continues to a second round — the signal to prefetch. */
  continuedOnce: boolean
  /** Counts rounds, so a new one gets clean blackboards (useBoardStore). */
  round: number
  /** Rounds aim at the subject's next exam when it says what it covers. Off: as before exams existed. */
  examFocus: boolean

  start: (selection: QuestionRequest, examFocus?: boolean) => Promise<void>
  /** A round for one exam from the calendar, with the setup's difficulty and length. */
  practise: (exam: Exam) => Promise<void>
  /**
   * Android's quiz nudge: a 5-question round with the last setup, random where
   * there is none. Never interrupts a round, and leaves the saved setup alone.
   */
  startQuick: () => Promise<void>
  /** A round of past mistakes for this selection (RANDOM = any). Never an AI call. */
  startReview: (selection: QuestionRequest) => Promise<void>
  answer: (choice: number) => void
  next: () => void
  reset: () => void
  retry: () => Promise<void>
  continueRound: () => Promise<void>
  endRound: () => void
}

/**
 * A concrete request for this round, drawing fresh values if RANDOM was picked.
 * With exam focus on, the drawn subject's next exam (if it says what it
 * covers) narrows the questions to that; otherwise nothing changes.
 */
function resolveRequest(selection: QuestionRequest, examFocus: boolean): QuestionRequest {
  const { razred, predmet } = resolveSelection(selection.razred, selection.predmet)
  const exam = examFocus ? focusExam(useExamsStore.getState().exams, predmet, todayKey()) : undefined
  return {
    razred,
    predmet,
    tezavnost: selection.tezavnost,
    stevilo: selection.stevilo,
    ...(exam ? { fokus: exam.opis } : {})
  }
}

/** The exam's class if it has one, the setup's if that teaches the subject, any that does otherwise. */
function classFor(exam: Exam, saved: string): string {
  if (exam.razred) return exam.razred
  return RAZREDI.includes(saved) && subjectsFor(saved).includes(exam.predmet) ? saved : RANDOM
}

function sameSelection(a: QuestionRequest, b: QuestionRequest): boolean {
  return (
    a.razred === b.razred &&
    a.predmet === b.predmet &&
    a.tezavnost === b.tezavnost &&
    a.stevilo === b.stevilo
  )
}

/**
 * Log an answer to the quiz history. A wrong one is kept for review; a right
 * one clears it if it was an old mistake. Bookkeeping only — never blocks play.
 */
function recordAnswer(meta: QuizAnswerMeta | null, question: QuizQuestion, choice: number): void {
  if (!meta) return
  const { predmet, razred, tezavnost } = meta
  void window.api.questions
    .recordAnswer({ predmet, razred, tezavnost }, question, choice)
    .catch(() => {})
}

/** Commit the batch that is now on screen; unshown batches stay uncommitted. */
function markSeen(config: QuestionRequest, questions: QuizQuestion[]): void {
  if (questions.length === 0) return
  void window.api.questions.markSeen(config.predmet, questions).catch(() => {
    // Bookkeeping only — a failure here must not interrupt the quiz.
  })
}

export const useQuizStore = create<QuizState>((set, get) => {
  /**
   * A round of new questions. Already bought a batch for these exact settings?
   * It is used rather than paying for another and letting it rot.
   */
  async function play(selection: QuestionRequest, extra: Partial<QuizState>): Promise<void> {
    const { prefetched } = get()
    const examFocus = extra.examFocus ?? get().examFocus
    // A batch bought with a different focus would be off-topic.
    const ready =
      prefetched &&
      prefetched.questions.length > 0 &&
      sameSelection(prefetched.selection, selection) &&
      prefetched.config.fokus === resolveRequest(prefetched.config, examFocus).fokus
    const config = ready ? prefetched.config : resolveRequest(selection, examFocus)
    set({
      ...extra,
      round: get().round + 1,
      mode: 'new',
      selection,
      config,
      questions: ready ? prefetched.questions : [],
      prefetched: null,
      index: 0,
      answers: {},
      error: null,
      status: ready ? 'playing' : 'loading'
    })
    if (ready) return markSeen(config, prefetched.questions)

    try {
      const questions = await window.api.questions.generate(config)
      set({ questions, status: 'playing' })
      markSeen(config, questions)
      refreshUsage()
    } catch (error) {
      set({ status: 'error', error: ipcErrorMessage(error) })
    }
  }

  return {
    mode: 'new',
    selection: null,
    config: null,
    questions: [],
    index: 0,
    answers: {},
    status: 'setup',
    error: null,
    prefetched: null,
    prefetching: false,
    continuedOnce: false,
    round: 0,
    examFocus: true,

    start: (selection, examFocus = true) => play(selection, { examFocus }),

    practise: async (exam) => {
      const saved = loadQuizSelection()
      await play(
        { razred: classFor(exam, saved.razred), predmet: exam.predmet, tezavnost: saved.tezavnost, stevilo: saved.stevilo },
        { examFocus: true }
      )
    },

    startQuick: async () => {
      const { status } = get()
      if (status === 'loading' || status === 'playing') return
      const saved = loadQuizSelection()
      // A test this week comes first: the nudge's five questions practise for it.
      const today = todayKey()
      const soon = useExamsStore.getState().exams.find((exam) => {
        const days = daysUntil(exam.date, today)
        return exam.opis.trim() !== '' && days >= 0 && days <= 7
      })
      const selection = soon
        ? { razred: classFor(soon, saved.razred), predmet: soon.predmet, tezavnost: saved.tezavnost, stevilo: QUIZ_SIZE }
        : // '' is "not picked yet", which resolveSelection can't draw from.
          { ...saved, razred: saved.razred || RANDOM, predmet: saved.predmet || RANDOM, stevilo: QUIZ_SIZE }
      await play(selection, { examFocus: true })
    },

    answer: (choice) => {
      const { mode, config, index, answers, questions, selection, prefetched, prefetching, continuedOnce } =
        get()
      if (answers[index] !== undefined) return
      set({ answers: { ...answers, [index]: choice } })

      const question = questions[index]
      // A review question carries its own subject and class; a new one has the round's.
      if (question) recordAnswer(mode === 'review' ? (question as ReviewQuestion) : config, question, choice)

      // Reviews are local — there is nothing to fetch ahead.
      if (mode === 'review') return

      // Only fetch ahead once the user has shown they play more than one round.
      // Before that the fetch is a coin flip on ~1540 tokens.
      if (!continuedOnce || !selection || prefetched || prefetching) return

      const remaining = questions.length - (index + 1)
      if (remaining > PREFETCH_REMAINING) return

      const nextConfig = resolveRequest(selection, get().examFocus)
      set({ prefetching: true })
      void window.api.questions
        .generate(nextConfig)
        .then((batch) => {
          set({ prefetched: { questions: batch, config: nextConfig, selection }, prefetching: false })
          refreshUsage()
        })
        // A failed prefetch is not the user's problem — the next round is simply
        // fetched on demand instead.
        .catch(() => set({ prefetched: null, prefetching: false }))
    },

    next: () => {
      const { index, questions } = get()
      if (index + 1 < questions.length) {
        set({ index: index + 1 })
        return
      }
      set({ status: 'finished' })
    },

    startReview: async (selection) => {
      set({
        mode: 'review',
        round: get().round + 1,
        selection,
        status: 'loading',
        error: null,
        questions: [],
        index: 0,
        answers: {}
      })
      try {
        const questions = await window.api.questions.mistakes(
          { predmet: selection.predmet, razred: selection.razred },
          selection.stevilo
        )
        // Cleared from another round in the meantime: back to setup, nothing to ask.
        if (questions.length === 0) {
          set({ status: 'setup', mode: 'new' })
          return
        }
        set({ questions, status: 'playing' })
      } catch (error) {
        set({ status: 'error', error: ipcErrorMessage(error) })
      }
    },

    reset: () => set({ mode: 'new', status: 'setup', questions: [], index: 0, answers: {}, error: null }),

    /**
     * Stop part-way through and score what was actually answered.
     *
     * Answers are given in order, so the answered questions are always a prefix —
     * trimming to that length keeps the answer indices aligned and makes the
     * summary read "2 od 3" rather than "2 od 10". Any prefetched batch is left
     * alone: it is already paid for and can still be used.
     */
    endRound: () => {
      const { questions, answers } = get()
      const answered = questions.filter((_, position) => answers[position] !== undefined).length

      // Nothing answered yet, so there is no score worth showing.
      if (answered === 0) {
        set({ status: 'setup', questions: [], index: 0, answers: {}, error: null })
        return
      }

      set({ questions: questions.slice(0, answered), status: 'finished' })
    },

    retry: async () => {
      const { selection, mode } = get()
      if (!selection) return
      // A failed review retries the review — it must not quietly turn into an AI round.
      if (mode === 'review') await get().startReview(selection)
      else await get().start(selection, get().examFocus)
    },

    /**
     * Play another round. Instant when a batch was prefetched; otherwise fetched
     * now — which is the case for the first "next round", by design.
     */
    continueRound: async () => {
      const { selection } = get()
      if (selection) await play(selection, { continuedOnce: true })
    }
  }
})
