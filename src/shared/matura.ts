/**
 * The Matura tab: real past poklicna matura tasks, cut from Ric's published
 * papers by scripts/matura and served from the cloud. Pure, shared by the
 * ingest scripts, the cloud and the renderer.
 */

export type MaturaSubject = 'slo' | 'mat' | 'ang' | 'rac'

/** 'essay' tasks live in their own menu; the rest are drawn into rounds. */
export type MaturaKind = 'task' | 'listening' | 'essay'

export interface MaturaTask {
  /** e.g. "mat-2025-1-1-2-1": subject, year, rok, pola, part, number. */
  id: string
  subject: MaturaSubject
  year: number
  /** 1 spomladanski, 2 jesenski, 3 zimski. */
  rok: number
  pola: number
  /** Maths has two parts; everything else has one. */
  part: number
  number: number
  kind: MaturaKind
  title?: string
  /** Full marks. */
  points: number
  /** Writing time of the whole pola, from its cover. */
  minutes: number | null
  /** Image paths under /matura/, top to bottom. */
  images: string[]
  /** Shown on demand: the maths formula sheet, the Slovenščina reading text. */
  context: string[]
  /** The navodila za ocenjevanje for this task. */
  solution: string[]
  /** Angleščina listening: what the recording says. */
  transcript?: string
}

export interface MaturaCatalog {
  generatedAt: string
  tasks: MaturaTask[]
}

export const SUBJECT_LABELS: Record<MaturaSubject, string> = {
  slo: 'Slovenščina',
  mat: 'Matematika',
  ang: 'Angleščina',
  rac: 'Računalništvo'
}

export const ROK_LABELS: Record<number, string> = {
  1: 'spomladanski rok',
  2: 'jesenski rok',
  3: 'zimski rok'
}

/** "2. del · naloga 1" or "naloga 7"; Angleščina's listening pola says so. */
export function taskLabel(task: MaturaTask): string {
  const naloga = `${task.kind === 'listening' ? 'slušno razumevanje · ' : ''}naloga ${task.number}`
  return task.part > 1 ? `${task.part}. del · ${naloga}` : naloga
}

/** "Matematika · spomladanski rok 2019" */
export function sittingLabel(task: Pick<MaturaTask, 'subject' | 'year' | 'rok'>): string {
  return `${SUBJECT_LABELS[task.subject]} · ${ROK_LABELS[task.rok]} ${task.year}`
}

/** One task's record in the history: scores are whole points, `max` as it was when scored. */
export interface MaturaAttempt {
  last: number
  best: number
  max: number
  attempts: number
  /** ISO 8601, the last attempt. */
  at: string
}

export type MaturaHistory = Record<string, MaturaAttempt>

export type MaturaMode = 'random' | 'pola' | 'missed'

export interface MaturaParams {
  subject: MaturaSubject
  /** 0 = every pola. */
  pola: number
  yearFrom: number
  yearTo: number
  /** 0 = every rok. */
  rok: number
  count: number
  mode: MaturaMode
  /** Cela pola: "2019-1" (year-rok). */
  sitting: string
}

export const sittingKey = (task: Pick<MaturaTask, 'year' | 'rok'>): string => `${task.year}-${task.rok}`

/** Every non-essay task the setup's filters allow. The sitting only matters for "Cela pola". */
export function filterTasks(tasks: MaturaTask[], params: MaturaParams): MaturaTask[] {
  return tasks.filter(
    (task) =>
      task.kind !== 'essay' &&
      task.subject === params.subject &&
      (params.pola === 0 || task.pola === params.pola) &&
      (params.mode === 'pola'
        ? sittingKey(task) === params.sitting
        : task.year >= params.yearFrom && task.year <= params.yearTo && (params.rok === 0 || task.rok === params.rok))
  )
}

/** Answered, but not for full marks the last time. */
export const isMissed = (attempt: MaturaAttempt | undefined): boolean =>
  attempt !== undefined && attempt.last < attempt.max

/**
 * The tasks for a round.
 *   - random: tasks never attempted first, in random order; once every task in
 *     the filter has been seen, the least recently attempted. Nothing repeats
 *     until the whole filtered set has cycled, whatever the filter.
 *   - missed: tasks last scored below full marks, the oldest first.
 *   - pola: one sitting, in exam order; `count` doesn't apply.
 */
export function pickTasks(tasks: MaturaTask[], history: MaturaHistory, params: MaturaParams): MaturaTask[] {
  const pool = filterTasks(tasks, params)
  const lastAt = (task: MaturaTask): string => history[task.id]?.at ?? ''

  if (params.mode === 'pola') {
    return [...pool].sort((a, b) => a.pola - b.pola || a.part - b.part || a.number - b.number)
  }
  if (params.mode === 'missed') {
    return pool
      .filter((task) => isMissed(history[task.id]))
      .sort((a, b) => lastAt(a).localeCompare(lastAt(b)))
      .slice(0, params.count)
  }

  const fresh = pool.filter((task) => !history[task.id])
  for (let i = fresh.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[fresh[i], fresh[j]] = [fresh[j], fresh[i]]
  }
  const seen = pool.filter((task) => history[task.id]).sort((a, b) => lastAt(a).localeCompare(lastAt(b)))
  return [...fresh, ...seen].slice(0, params.count)
}

/* ---------- Mock exams ---------- */

/** A handed-in mock exam: a whole sitting (or one pola of it) under the real time limit. */
export interface MaturaMock {
  id: string
  subject: MaturaSubject
  /** sittingKey, "2019-1". */
  sitting: string
  /** 0 when every pola of the sitting was written. */
  pola: number
  points: number
  max: number
  /** Minutes taken to hand in, and the minutes allowed. */
  minutes: number
  limit: number
  /** ISO 8601, when it was scored. */
  at: string
}

export type MaturaMockInput = Omit<MaturaMock, 'id' | 'at'>

export type Grade = 1 | 2 | 3 | 4 | 5

export const GRADE_LABELS: Record<Grade, string> = {
  1: 'nezadostno',
  2: 'zadostno',
  3: 'dobro',
  4: 'prav dobro',
  5: 'odlično'
}

/**
 * A mock's grade from its share of the points, on the scale most Slovenian
 * schools use: 50, 63, 76 and 89 %. Only an estimate — the Državni izpitni
 * center sets the real thresholds per subject and sitting, and the final grade
 * combines every pola (and, for some subjects, the school part).
 */
export function mockGrade(points: number, max: number): Grade {
  const share = max > 0 ? (points / max) * 100 : 0
  return share >= 89 ? 5 : share >= 76 ? 4 : share >= 63 ? 3 : share >= 50 ? 2 : 1
}

/** The time a mock allows: each pola's writing time, once. */
export function mockLimit(tasks: MaturaTask[]): number {
  const perPola = new Map(tasks.map((task) => [`${sittingKey(task)}-${task.pola}`, task.minutes ?? 0]))
  return [...perPola.values()].reduce((sum, minutes) => sum + minutes, 0)
}
