import type {
  AttachmentChunk,
  DailyView,
  Exam,
  ExamInput,
  FocusSummary,
  Interest,
  InterestInput,
  InterestPatch,
  Note,
  NoteAttachment,
  NoteInput,
  QuestionRequest,
  QuizAnswerMeta,
  QuizQuestion,
  QuizStats,
  ReviewQuestion,
  SettingsInfo,
  SettingsPatch,
  UsageSummary,
  WritingFeedback
} from './types'
import type { BrandHistory } from './brand'
import type { MeatHistory } from './meat'
import type { GeoAttempt, GeoHistory } from './geo'
import type { MaturaAttempt, MaturaCatalog, MaturaHistory, MaturaMock, MaturaMockInput } from './matura'

/**
 * Channel names, in one place so the clients and the cloud cannot drift apart.
 * Data channels double as the cloud API's routes: POST /api/<channel>.
 */
export const IPC = {
  interestsList: 'interests:list',
  interestsCreate: 'interests:create',
  interestsUpdate: 'interests:update',
  interestsRemove: 'interests:remove',
  dailyGet: 'daily:get',
  dailyGenerate: 'daily:generate',
  dailyReroll: 'daily:reroll',
  dailySetDone: 'daily:set-done',
  dailyRemove: 'daily:remove',
  dailyExplain: 'daily:explain',
  dailySetNote: 'daily:set-note',
  questionsGenerate: 'questions:generate',
  questionsMarkSeen: 'questions:mark-seen',
  questionsRecordAnswer: 'questions:record-answer',
  questionsStats: 'questions:stats',
  questionsMistakes: 'questions:mistakes',
  usageGet: 'usage:get',
  examsList: 'exams:list',
  examsSave: 'exams:save',
  examsRemove: 'exams:remove',
  focusSummary: 'focus:summary',
  geoHistory: 'geo:history',
  geoRecord: 'geo:record',
  geoReset: 'geo:reset',
  brandHistory: 'brand:history',
  brandRecord: 'brand:record',
  brandReset: 'brand:reset',
  birdHistory: 'bird:history',
  birdRecord: 'bird:record',
  birdReset: 'bird:reset',
  flowerHistory: 'flower:history',
  flowerRecord: 'flower:record',
  flowerReset: 'flower:reset',
  meatHistory: 'meat:history',
  meatRecord: 'meat:record',
  meatReset: 'meat:reset',
  focusRecord: 'focus:record',
  /** Desktop only: a notification when a focus session ends. */
  focusAlarm: 'focus:alarm',
  notesList: 'notes:list',
  notesSave: 'notes:save',
  notesRemove: 'notes:remove',
  notesAttach: 'notes:attach',
  notesAttachChunk: 'notes:attach-chunk',
  notesAttachment: 'notes:attachment',
  notesDetach: 'notes:detach',
  notesAppend: 'notes:append',
  /** Desktop only: files on this PC linked from notes, and saving an exported note. */
  filesRemember: 'files:remember',
  filesOpen: 'files:open',
  filesReveal: 'files:reveal',
  filesSaveCopy: 'files:save-copy',
  notesExport: 'notes:export',
  /** Cloud: the Matura catalog and images, read from its static assets. */
  maturaCatalog: 'matura:catalog',
  maturaImage: 'matura:image',
  maturaHistory: 'matura:history',
  maturaRecord: 'matura:record',
  maturaReset: 'matura:reset',
  maturaMocks: 'matura:mocks',
  maturaRecordMock: 'matura:record-mock',
  maturaHint: 'matura:hint',
  maturaFeedback: 'matura:feedback',
  settingsGet: 'settings:get',
  settingsSetApiKey: 'settings:set-api-key',
  settingsUpdate: 'settings:update',
  frameSetTheme: 'frame:set-theme',
  exportHistory: 'export:history',
  exportReveal: 'export:reveal',
  /** Cloud: the history as Markdown text; each client saves it its own way. */
  exportMarkdown: 'export:markdown',
  /** Cloud: whether it holds any data yet, and a one-time upload of a desktop's files. */
  dataStatus: 'data:status',
  dataImport: 'data:import',
  /** Desktop only: where the cloud is and the credentials to reach it. */
  cloudGet: 'cloud:get',
  cloudSet: 'cloud:set',
  cloudUpload: 'cloud:upload',
  reminderTest: 'reminder:test',
  // Main → renderer events. The preload subscribes to these fixed names only.
  eventDailyChanged: 'event:daily-changed',
  eventNavigate: 'event:navigate'
} as const

/** Sends one channel's arguments and resolves with its result: IPC on the desktop, fetch elsewhere. */
export type Call = <T>(channel: string, ...args: unknown[]) => Promise<T>

/**
 * Every data operation, the same on every client. Each method calls one fixed
 * channel, so the renderer can call these and nothing else. There is no way to
 * READ the API key from here — by design.
 */
export function cloudMethods(call: Call) {
  return {
    interests: {
      list: () => call<Interest[]>(IPC.interestsList),
      create: (input: InterestInput) => call<Interest>(IPC.interestsCreate, input),
      update: (id: string, patch: InterestPatch) => call<Interest>(IPC.interestsUpdate, id, patch),
      remove: (id: string) => call<void>(IPC.interestsRemove, id)
    },
    daily: {
      /** Cached state only, never a network call. */
      get: () => call<DailyView>(IPC.dailyGet),
      /** Generates if today's suggestion isn't cached yet; otherwise returns the cache. */
      generate: () => call<DailyView>(IPC.dailyGenerate),
      /** Draws a different interest and adds another suggestion for today. */
      reroll: () => call<DailyView>(IPC.dailyReroll),
      setDone: (id: string, done: boolean) => call<DailyView>(IPC.dailySetDone, id, done),
      remove: (id: string) => call<DailyView>(IPC.dailyRemove, id),
      /** Cached after the first call — pass `force` to regenerate, which spends tokens again. */
      explain: (id: string, force = false) => call<DailyView>(IPC.dailyExplain, id, force),
      /** The user's one-line reflection on a suggestion; '' clears it. */
      setNote: (id: string, note: string) => call<DailyView>(IPC.dailySetNote, id, note)
    },
    questions: {
      /** Returns only questions that passed every validation rule in the spec. */
      generate: (request: QuestionRequest) => call<QuizQuestion[]>(IPC.questionsGenerate, request),
      /** Commit a batch to long-term memory once it is actually on screen. */
      markSeen: (predmet: string, questions: QuizQuestion[]) => call<void>(IPC.questionsMarkSeen, predmet, questions),
      /** Log an answer; a wrong one is kept for review, a right one clears it. */
      recordAnswer: (meta: QuizAnswerMeta, question: QuizQuestion, chosen: number) =>
        call<void>(IPC.questionsRecordAnswer, meta, question, chosen),
      /** Accuracy per subject, class and topic, from the answer log. Never an AI call. */
      stats: () => call<QuizStats>(IPC.questionsStats),
      /** Past mistakes to ask again. RANDOM (or '') means any subject or class. */
      mistakes: (filter: { predmet: string; razred: string }, limit: number) =>
        call<ReviewQuestion[]>(IPC.questionsMistakes, filter, limit)
    },
    notes: {
      /** Newest edit first. */
      list: () => call<Note[]>(IPC.notesList),
      /** Creates when `id` is null, otherwise overwrites that note. */
      save: (id: string | null, input: NoteInput) => call<Note>(IPC.notesSave, id, input),
      /** Also deletes the note's attachments. */
      remove: (id: string) => call<void>(IPC.notesRemove, id),
      /** Registers a file on a saved note; its chunks follow with `attachChunk`. */
      attach: (noteId: string, file: { name: string; mime: string; size: number }) =>
        call<NoteAttachment>(IPC.notesAttach, noteId, file),
      /** One ATTACHMENT_CHUNK_BYTES piece of the file, base64. */
      attachChunk: (id: string, index: number, data: string) => call<void>(IPC.notesAttachChunk, id, index, data),
      attachment: (id: string, index: number) => call<AttachmentChunk>(IPC.notesAttachment, id, index),
      detach: (id: string) => call<void>(IPC.notesDetach, id),
      /** Markdown added to the end of a note, or of the Inbox (id null), made if missing. */
      append: (id: string | null, markdown: string) => call<Note>(IPC.notesAppend, id, markdown)
    },
    exams: {
      /** Soonest first, past ones included. */
      list: () => call<Exam[]>(IPC.examsList),
      /** Adds when `id` is null, otherwise replaces that exam's details. */
      save: (id: string | null, input: ExamInput) => call<Exam>(IPC.examsSave, id, input),
      remove: (id: string) => call<void>(IPC.examsRemove, id)
    },
    geo: {
      /** GeoFind's progress, per place id. */
      history: () => call<GeoHistory>(IPC.geoHistory),
      /** One answer; returns that place's updated record. */
      record: (id: string, correct: boolean) => call<GeoAttempt>(IPC.geoRecord, id, correct),
      reset: () => call<void>(IPC.geoReset)
    },
    brand: {
      /** Brand's progress, per question id ("logo:audi", "car:audi:1"). */
      history: () => call<BrandHistory>(IPC.brandHistory),
      /** One answer; returns that question's updated record. */
      record: (id: string, correct: boolean) => call<GeoAttempt>(IPC.brandRecord, id, correct),
      reset: () => call<void>(IPC.brandReset)
    },
    /** Ptice and Rože: the same records as Brand's, in documents of their own. */
    bird: {
      history: () => call<BrandHistory>(IPC.birdHistory),
      record: (id: string, correct: boolean) => call<GeoAttempt>(IPC.birdRecord, id, correct),
      reset: () => call<void>(IPC.birdReset)
    },
    flower: {
      history: () => call<BrandHistory>(IPC.flowerHistory),
      record: (id: string, correct: boolean) => call<GeoAttempt>(IPC.flowerRecord, id, correct),
      reset: () => call<void>(IPC.flowerReset)
    },
    meat: {
      /** Meso's progress, per question id ("sl-en:cow:vrat"). */
      history: () => call<MeatHistory>(IPC.meatHistory),
      /** One answer; returns that question's updated record. */
      record: (id: string, correct: boolean) => call<GeoAttempt>(IPC.meatRecord, id, correct),
      reset: () => call<void>(IPC.meatReset)
    },
    focus: {
      summary: () => call<FocusSummary>(IPC.focusSummary),
      /** A finished session; returns the updated summary. */
      record: (subject: string, minutes: number) => call<FocusSummary>(IPC.focusRecord, subject, minutes)
    },
    usage: {
      /** Token totals for today. Never an AI call. */
      get: () => call<UsageSummary>(IPC.usageGet)
    },
    matura: {
      /** Every past-paper task in the cloud; null until some have been published. */
      catalog: () => call<MaturaCatalog | null>(IPC.maturaCatalog),
      /** One image, as base64: through the API, because an <img> can't carry the Access token. */
      image: (path: string) => call<{ mime: string; base64: string }>(IPC.maturaImage, path),
      history: () => call<MaturaHistory>(IPC.maturaHistory),
      /** Self-scored points for one task; returns its updated record. */
      record: (taskId: string, points: number, max: number) =>
        call<MaturaAttempt>(IPC.maturaRecord, taskId, points, max),
      /** Forgets every score and mock: the Napredek bars and "Ponovi zgrešene" start over. */
      reset: () => call<void>(IPC.maturaReset),
      /** Every mock exam handed in, oldest first. */
      mocks: () => call<MaturaMock[]>(IPC.maturaMocks),
      recordMock: (mock: MaturaMockInput) => call<MaturaMock>(IPC.maturaRecordMock, mock),
      /** Hints 1…level (1–3) for a task, never its answer. An AI call the first time only. */
      hint: (taskId: string, level: number) => call<string[]>(IPC.maturaHint, taskId, level),
      /** An essay assessed against its task's criteria. An AI call the first time for each text. */
      feedback: (taskId: string, text: string) => call<WritingFeedback>(IPC.maturaFeedback, taskId, text)
    },
    settings: {
      get: () => call<SettingsInfo>(IPC.settingsGet),
      /** Write-only: the key goes in, and nothing ever reads it back out. */
      setApiKey: (key: string) => call<void>(IPC.settingsSetApiKey, key),
      /** Validated where it is stored; rejects with a readable message if a value is refused. */
      update: (patch: SettingsPatch) => call<SettingsInfo>(IPC.settingsUpdate, patch)
    }
  }
}
