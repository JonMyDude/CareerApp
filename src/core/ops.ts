import { IPC } from '@shared/ipc'
import type {
  InterestInput,
  InterestPatch,
  NoteInput,
  QuestionRequest,
  QuizQuestion,
  SettingsPatch
} from '@shared/types'
import {
  explainEntry,
  generateDaily,
  getDaily,
  removeEntry,
  rerollDaily,
  setEntryDone,
  setEntryNote
} from './daily'
import { BRAND_ID } from '@shared/brand'
import { MEAT_ID } from '@shared/meat'
import { historyDoc } from './history'
import { DOC_NAMES, docs } from './docs'
import { listExams, removeExam, saveExam } from './exams'
import { focusSummary, recordFocus } from './focus'
import { geoHistory, recordGeo, resetGeo } from './geo'
import { createInterest, listInterests, removeInterest, updateInterest } from './interests'
import { exportMarkdown } from './markdown'
import {
  appendToNote,
  createAttachment,
  getAttachmentChunk,
  listNotes,
  putAttachmentChunk,
  removeAttachment,
  removeNote,
  saveNote
} from './notes'
import { maturaHistory, maturaMocks, recordMatura, recordMock, resetMatura } from './matura'
import { generateQuestions, markQuestionsSeen } from './questions'
import { getMistakes, getQuizStats, recordAnswer } from './quizHistory'
import { getSettingsInfo, updateSettings, writeApiKey } from './settings'
import { maturaHint, writingFeedback } from './tutor'
import { getUsage } from './usage'

/**
 * Every operation a client may ask for, by channel name. Each is a narrow,
 * named operation — no client can read an arbitrary document or run code.
 * Arguments arrive as JSON, so every function validates what it takes.
 */
type Op = (...args: never[]) => Promise<unknown>

// The quiz tabs' progress, a document each. Ptice and Rože use Brand's question ids.
const brand = historyDoc('brand-history', BRAND_ID)
const birds = historyDoc('bird-history', BRAND_ID)
const flowers = historyDoc('flower-history', BRAND_ID)
const meat = historyDoc('meat-history', MEAT_ID)

const OPS: Record<string, Op> = {
  [IPC.interestsList]: () => listInterests(),
  [IPC.interestsCreate]: (input: InterestInput) => createInterest(input),
  [IPC.interestsUpdate]: (id: string, patch: InterestPatch) => updateInterest(id, patch),
  [IPC.interestsRemove]: (id: string) => removeInterest(id),

  [IPC.dailyGet]: () => getDaily(),
  [IPC.dailyGenerate]: () => generateDaily(),
  [IPC.dailyReroll]: () => rerollDaily(),
  [IPC.dailySetDone]: (id: string, done: boolean) => setEntryDone(id, done === true),
  [IPC.dailyRemove]: (id: string) => removeEntry(id),
  [IPC.dailyExplain]: (id: string, force: boolean) => explainEntry(id, force === true),
  [IPC.dailySetNote]: (id: string, note: string) => setEntryNote(id, note),

  [IPC.questionsGenerate]: (request: QuestionRequest) => generateQuestions(request),
  [IPC.questionsMarkSeen]: (predmet: string, questions: QuizQuestion[]) =>
    markQuestionsSeen(predmet, Array.isArray(questions) ? questions : []),
  // Arguments are validated inside quizHistory; malformed ones are refused.
  [IPC.questionsRecordAnswer]: (meta: unknown, question: unknown, chosen: unknown) =>
    recordAnswer(meta, question, chosen),
  [IPC.questionsStats]: () => getQuizStats(),
  [IPC.questionsMistakes]: (filter: unknown, limit: unknown) => getMistakes(filter, limit),

  [IPC.usageGet]: () => getUsage(),

  // Arguments are validated inside exams.ts.
  [IPC.examsList]: () => listExams(),
  [IPC.examsSave]: (id: unknown, input: unknown) => saveExam(id, input),
  [IPC.examsRemove]: (id: unknown) => removeExam(id),

  [IPC.focusSummary]: () => focusSummary(),
  [IPC.geoHistory]: () => geoHistory(),
  [IPC.geoRecord]: (id: unknown, correct: unknown) => recordGeo(id, correct),
  [IPC.geoReset]: () => resetGeo(),
  [IPC.brandHistory]: () => brand.history(),
  [IPC.brandRecord]: (id: unknown, correct: unknown) => brand.record(id, correct),
  [IPC.brandReset]: () => brand.reset(),
  [IPC.birdHistory]: () => birds.history(),
  [IPC.birdRecord]: (id: unknown, correct: unknown) => birds.record(id, correct),
  [IPC.birdReset]: () => birds.reset(),
  [IPC.flowerHistory]: () => flowers.history(),
  [IPC.flowerRecord]: (id: unknown, correct: unknown) => flowers.record(id, correct),
  [IPC.flowerReset]: () => flowers.reset(),
  [IPC.meatHistory]: () => meat.history(),
  [IPC.meatRecord]: (id: unknown, correct: unknown) => meat.record(id, correct),
  [IPC.meatReset]: () => meat.reset(),
  [IPC.focusRecord]: (subject: unknown, minutes: unknown) => recordFocus(subject, minutes),

  // Arguments are validated inside notes.ts.
  [IPC.notesList]: () => listNotes(),
  [IPC.notesSave]: (id: unknown, input: NoteInput) => saveNote(id, input),
  [IPC.notesRemove]: (id: unknown) => removeNote(id),
  [IPC.notesAttach]: (noteId: unknown, file: unknown) => createAttachment(noteId, file),
  [IPC.notesAttachChunk]: (id: unknown, index: unknown, data: unknown) => putAttachmentChunk(id, index, data),
  [IPC.notesAttachment]: (id: unknown, index: unknown) => getAttachmentChunk(id, index),
  [IPC.notesDetach]: (id: unknown) => removeAttachment(id),
  [IPC.notesAppend]: (id: unknown, markdown: unknown) => appendToNote(id, markdown),

  [IPC.maturaHistory]: () => maturaHistory(),
  // Arguments are validated inside matura.ts; malformed ones are refused.
  [IPC.maturaRecord]: (taskId: unknown, points: unknown, max: unknown) => recordMatura(taskId, points, max),
  [IPC.maturaReset]: () => resetMatura(),
  [IPC.maturaMocks]: () => maturaMocks(),
  [IPC.maturaRecordMock]: (mock: unknown) => recordMock(mock),
  // AI calls, cached in tutor.ts; arguments are validated there.
  [IPC.maturaHint]: (taskId: unknown, level: unknown) => maturaHint(taskId, level),
  [IPC.maturaFeedback]: (taskId: unknown, text: unknown) => writingFeedback(taskId, text),

  // Reports only WHETHER a key exists — the key itself never leaves the cloud.
  [IPC.settingsGet]: () => getSettingsInfo(),
  [IPC.settingsSetApiKey]: (key: string) => writeApiKey(key),
  [IPC.settingsUpdate]: async (patch: SettingsPatch) => {
    await updateSettings(patch)
    return getSettingsInfo()
  },

  [IPC.exportMarkdown]: () => exportMarkdown(),
  [IPC.dataStatus]: () => dataStatus(),
  [IPC.dataImport]: (files: unknown) => importData(files)
}

export async function runOp(channel: string, args: unknown[]): Promise<unknown> {
  const op = OPS[channel]
  if (!op) throw new Error(`Unknown operation: ${channel}`)
  return (op as (...args: unknown[]) => Promise<unknown>)(...(Array.isArray(args) ? args : []))
}

/** The documents that make up "your data" — settings alone don't count. */
const DATA_DOCS = DOC_NAMES.filter((name) => name !== 'settings')

async function dataStatus(): Promise<{ hasData: boolean }> {
  const present = await Promise.all(DATA_DOCS.map((name) => docs().read(name)))
  return { hasData: present.some((doc) => doc !== null) }
}

/**
 * The one-time upload of a desktop's JSON files. Refused once the cloud holds
 * any data, so it can never overwrite what is already there. Settings are
 * merged: a key or model already saved in the cloud wins.
 */
async function importData(files: unknown): Promise<{ imported: string[] }> {
  if (!files || typeof files !== 'object') throw new Error('Nothing to import.')
  if ((await dataStatus()).hasData) {
    throw new Error('The cloud already has data, so nothing was uploaded.')
  }

  const source = files as Record<string, unknown>
  const imported: string[] = []
  for (const name of DOC_NAMES) {
    const doc = source[name]
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) continue
    if (name === 'settings') {
      const current = ((await docs().read('settings')) ?? {}) as Record<string, unknown>
      const merged = { ...current }
      for (const key of ['geminiApiKey', 'model', 'dailyTokenBudget']) {
        const value = (doc as Record<string, unknown>)[key]
        if (merged[key] === undefined && value !== undefined) merged[key] = value
      }
      await docs().write('settings', merged)
    } else {
      await docs().write(name, doc)
    }
    imported.push(name)
  }
  return { imported }
}
