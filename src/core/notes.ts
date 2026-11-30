import { randomUUID } from 'node:crypto'
import { createQueue } from '@shared/queue'
import {
  ATTACHMENT_CHUNK_BYTES,
  MAX_ATTACHMENT_BYTES,
  MAX_NOTE_LENGTH,
  MAX_NOTES_BYTES,
  MAX_TITLE_LENGTH,
  INBOX_TITLE,
  type AttachmentChunk,
  type Note,
  type NoteAttachment,
  type NoteInput
} from '@shared/types'
import { docs } from './docs'

/**
 * Notes: one document, the bodies in Markdown. No AI call.
 *
 * Attached files are too big for that document, so each is kept in chunks of
 * its own (`note-file:<id>:<n>`, base64 just as it arrived) and listed in the
 * `note-attachments` document. Clients send and fetch one chunk per request:
 * each stays under a Durable Object value's 2 MB, and small enough for the
 * Worker to pass along well inside the free plan's CPU time.
 */

/** One queue for both documents: deleting a note touches its attachments too. */
const queue = createQueue()

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

function isNote(value: unknown): value is Note {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v.id === 'string' && typeof v.title === 'string' && typeof v.body === 'string'
}

async function readNotes(): Promise<Note[]> {
  const parsed = (await docs().read('notes')) as { notes?: unknown } | null
  const notes = Array.isArray(parsed?.notes) ? parsed.notes.filter(isNote) : []
  // Notes from before pinning existed.
  for (const note of notes) note.pinned = note.pinned === true
  return notes
}

async function writeNotes(notes: Note[]): Promise<void> {
  const json = JSON.stringify({ notes })
  // V8 stores a string with any character past Latin-1 at two bytes a character.
  if (json.length * (/[^\u0000-ÿ]/.test(json) ? 2 : 1) > MAX_NOTES_BYTES) {
    throw new Error('Notes are full: together they hold about 2 MB of text. Delete some, or shorten the longest.')
  }
  await docs().write('notes', { notes })
}

/** Newest edit first. */
export async function listNotes(): Promise<Note[]> {
  return (await readNotes()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

function cleanText(value: unknown, max: number, what: string): string {
  const text = typeof value === 'string' ? value : ''
  if (text.length > max) throw new Error(`${what} is too long (max ${max.toLocaleString('en')} characters).`)
  return text
}

/** Creates a note when `id` is null, otherwise overwrites that note's text. Empty notes are fine. */
export function saveNote(id: unknown, input: NoteInput): Promise<Note> {
  return queue(async () => {
    const notes = await readNotes()
    const title = cleanText(input?.title, MAX_TITLE_LENGTH, 'Title').trim()
    const body = cleanText(input?.body, MAX_NOTE_LENGTH, 'Note')
    const now = new Date().toISOString()

    let note = notes.find((item) => item.id === id)
    if (id !== null && !note) throw new Error('That note no longer exists.')
    if (!note) {
      note = { id: randomUUID(), title, body, pinned: false, createdAt: now, updatedAt: now }
      notes.push(note)
    } else if (note.title !== title || note.body !== body) {
      // Pinning alone doesn't count as an edit.
      Object.assign(note, { title, body, updatedAt: now })
    }
    if (input?.pinned !== undefined) note.pinned = input.pinned === true
    await writeNotes(notes)
    return note
  })
}

/**
 * Adds a block of Markdown to the end of a note: the given one, or (id null)
 * the Inbox, made if there isn't one. Server-side, so it can't race an editor.
 */
export function appendToNote(id: unknown, markdown: unknown): Promise<Note> {
  return queue(async () => {
    const text = typeof markdown === 'string' ? markdown.trim() : ''
    if (!text) throw new Error('Nothing to save.')
    const notes = await readNotes()
    let note = id === null ? notes.find((item) => item.title === INBOX_TITLE) : notes.find((item) => item.id === id)
    if (id !== null && !note) throw new Error('That note no longer exists.')
    const now = new Date().toISOString()
    if (!note) {
      note = { id: randomUUID(), title: INBOX_TITLE, body: '', pinned: false, createdAt: now, updatedAt: now }
      notes.push(note)
    }
    const body = note.body.trimEnd()
    const next = body ? `${body}\n\n${text}\n` : `${text}\n`
    if (next.length > MAX_NOTE_LENGTH) throw new Error(`${note.title || 'That note'} is full. Pick another note.`)
    Object.assign(note, { body: next, updatedAt: now })
    await writeNotes(notes)
    return note
  })
}

export function removeNote(id: unknown): Promise<void> {
  return queue(async () => {
    const notes = await readNotes()
    await writeNotes(notes.filter((note) => note.id !== id))
    const attachments = await readAttachments()
    for (const attachment of attachments.filter((item) => item.noteId === id)) await dropChunks(attachment)
    await docs().write('note-attachments', { attachments: attachments.filter((item) => item.noteId !== id) })
  })
}

/* ---------- Attachments ---------- */

async function readAttachments(): Promise<NoteAttachment[]> {
  const parsed = (await docs().read('note-attachments')) as { attachments?: unknown } | null
  return Array.isArray(parsed?.attachments) ? (parsed.attachments as NoteAttachment[]) : []
}

const chunkKey = (id: string, index: number): string => `note-file:${id}:${index}`

async function dropChunks(attachment: NoteAttachment): Promise<void> {
  for (let index = 0; index < attachment.chunks; index++) await docs().remove(chunkKey(attachment.id, index))
}

async function findAttachment(id: unknown): Promise<NoteAttachment> {
  const attachment = (await readAttachments()).find((item) => item.id === id)
  if (!attachment) throw new Error('That attachment no longer exists.')
  return attachment
}

/** Registers a file before its chunks arrive. The note must already be saved. */
export function createAttachment(noteId: unknown, file: unknown): Promise<NoteAttachment> {
  return queue(async () => {
    if (typeof noteId !== 'string' || !(await readNotes()).some((note) => note.id === noteId)) {
      throw new Error('That note no longer exists.')
    }
    const { name, mime, size } = (file ?? {}) as Record<string, unknown>
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 200) : ''
    if (!cleanName) throw new Error('A file needs a name.')
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 0) throw new Error('Invalid file size.')
    if (size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`${cleanName} is too big to attach (max ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB).`)
    }
    const attachment: NoteAttachment = {
      id: randomUUID(),
      noteId,
      name: cleanName,
      mime: typeof mime === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream',
      size,
      chunks: Math.max(1, Math.ceil(size / ATTACHMENT_CHUNK_BYTES)),
      createdAt: new Date().toISOString()
    }
    const attachments = await readAttachments()
    attachments.push(attachment)
    await docs().write('note-attachments', { attachments })
    return attachment
  })
}

export function putAttachmentChunk(id: unknown, index: unknown, data: unknown): Promise<void> {
  return queue(async () => {
    const attachment = await findAttachment(id)
    const valid =
      typeof index === 'number' &&
      Number.isInteger(index) &&
      index >= 0 &&
      index < attachment.chunks &&
      typeof data === 'string' &&
      data.length <= Math.ceil(ATTACHMENT_CHUNK_BYTES / 3) * 4 &&
      BASE64.test(data)
    if (!valid) throw new Error('That part of the file was refused.')
    await docs().write(chunkKey(attachment.id, index), data)
  })
}

export async function getAttachmentChunk(id: unknown, index: unknown): Promise<AttachmentChunk> {
  const attachment = await findAttachment(id)
  const data = Number.isInteger(index) ? await docs().read(chunkKey(attachment.id, index as number)) : null
  if (typeof data !== 'string') throw new Error(`${attachment.name} didn't finish uploading. Attach it again.`)
  return { ...attachment, data }
}

export function removeAttachment(id: unknown): Promise<void> {
  return queue(async () => {
    const attachments = await readAttachments()
    const attachment = attachments.find((item) => item.id === id)
    if (!attachment) return
    await dropChunks(attachment)
    await docs().write('note-attachments', { attachments: attachments.filter((item) => item !== attachment) })
  })
}
