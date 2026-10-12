import { ATTACHMENT_CHUNK_BYTES, MAX_ATTACHMENT_BYTES, type FileLink } from '@shared/types'

/**
 * Files in notes. Two kinds of link live in a note's Markdown:
 *
 * - `attachment:<id>/<name>` — a copy stored in the cloud with the note, on
 *   every device. The name rides along so it is known without a fetch.
 * - `file:///C:/…` — a file on one PC, opened in place by the desktop app.
 */

const ATTACHMENT = /^attachment:([0-9a-f-]{36})(?:\/(.*))?$/

export const isAttachment = (url: string): boolean => ATTACHMENT.test(url)
export const isPcFile = (url: string): boolean => url.startsWith('file:')

/** The file name a link points to, from the link alone. */
export function fileNameOf(url: string): string {
  const named = ATTACHMENT.exec(url)?.[2] ?? (isPcFile(url) ? url.split('/').pop() : '')
  try {
    return decodeURIComponent(named ?? '') || 'file'
  } catch {
    return named || 'file'
  }
}

/** `file:///C:/My%20Docs/a.pdf` → `C:\My Docs\a.pdf`, and `file://server/share/…` → `\\server\share\…`. */
export function pcPath(url: string): string {
  const { host, pathname } = new URL(url)
  const path = decodeURIComponent(pathname).replace(/\//g, '\\')
  return host ? `\\\\${host}${path}` : path.replace(/^\\([A-Za-z]:)/, '$1')
}

/** Brackets and backslashes would end a link's text early. */
const linkText = (text: string): string => text.replace(/[\\[\]]/g, '\\$&')

/** Encoded, parentheses too: an unmatched one would end the link early. */
const attachmentUrl = (id: string, name: string): string =>
  `attachment:${id}/${encodeURIComponent(name).replace(/[()]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`

/** Pictures a note shows inline. */
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  avif: 'image/avif'
}

const imageType = (name: string): string | undefined => IMAGE_TYPES[name.split('.').pop()?.toLowerCase() ?? '']

export const isImage = (name: string): boolean => imageType(name) !== undefined

/** Markdown for links to PC files, inline. */
export const pcFileMarkdown = (links: FileLink[]): string =>
  links.map((link) => `[${linkText(link.name)}](${link.url.replace(/[()]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)})`).join(' ')

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = String(reader.result)
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read the file."))
    reader.readAsDataURL(blob)
  })
}

/**
 * Uploads a copy of `file` to a saved note, a chunk at a time, and returns
 * the Markdown that shows it: an image block for a picture, a link otherwise.
 */
export async function uploadAttachment(noteId: string, file: File): Promise<string> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`${file.name} is too big to attach (max ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB).`)
  }
  const attachment = await window.api.notes.attach(noteId, { name: file.name, mime: file.type, size: file.size })
  try {
    for (let index = 0; index < attachment.chunks; index++) {
      const start = index * ATTACHMENT_CHUNK_BYTES
      await window.api.notes.attachChunk(
        attachment.id,
        index,
        await base64Of(file.slice(start, start + ATTACHMENT_CHUNK_BYTES))
      )
    }
  } catch (error) {
    // Half a file is no use to anyone.
    void window.api.notes.detach(attachment.id).catch(() => {})
    throw error
  }
  const url = attachmentUrl(attachment.id, attachment.name)
  // An image's alt text is its width ratio to Crepe's image block.
  return isImage(attachment.name) ? `![1.00](${url})` : `[${linkText(attachment.name)}](${url})`
}

interface Fetched {
  name: string
  mime: string
  base64: string
}

/** Each attachment is fetched once per session: images re-render often. */
const cache = new Map<string, Promise<Fetched>>()

export function fetchAttachment(url: string): Promise<Fetched> {
  const id = ATTACHMENT.exec(url)?.[1]
  if (!id) return Promise.reject(new Error('That is not an attachment.'))
  let hit = cache.get(id)
  if (!hit) {
    hit = (async () => {
      const first = await window.api.notes.attachment(id, 0)
      const parts = [first.data]
      for (let index = 1; index < first.chunks; index++) parts.push((await window.api.notes.attachment(id, index)).data)
      // Every full chunk is unpadded base64 (ATTACHMENT_CHUNK_BYTES), so they join.
      return { name: first.name, mime: first.mime, base64: parts.join('') }
    })()
    cache.set(id, hit)
    // A failed fetch can be tried again.
    hit.catch(() => cache.delete(id))
  }
  return hit
}

/** For an <img>: the page's CSP allows data: images, not blob: ones. */
export async function attachmentDataUrl(url: string): Promise<string> {
  const { name, mime, base64 } = await fetchAttachment(url)
  // A browser that didn't know the type sent none; the extension tells.
  return `data:${mime.startsWith('image/') ? mime : (imageType(name) ?? mime)};base64,${base64}`
}

/**
 * Opens a file link: on the desktop in the app Windows picks for it; elsewhere
 * an attachment is handed over to save or share, and a PC file can't open.
 */
export async function openFileLink(url: string): Promise<void> {
  if (window.api.files) return window.api.files.open(url)
  if (isPcFile(url)) throw new Error('This file is on a PC. Open it from the desktop app.')
  const { name, base64 } = await fetchAttachment(url)
  await window.api.export.note(name, 'file', base64)
}

/* ---------- Reading a note's Markdown ---------- */

const TASK = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/gm
const FILE_LINK = /(!?)\[((?:\\.|[^\]\\])*)\]\(<?((?:attachment|file):[^)\s>]+)>?(?:\s+"[^"]*")?\)/g

/** Ticked and total checkboxes. */
export function taskCount(markdown: string): { done: number; total: number } {
  let done = 0
  let total = 0
  for (const match of markdown.matchAll(TASK)) {
    total++
    if (match[1] !== ' ') done++
  }
  return { done, total }
}

export interface NoteFile {
  url: string
  name: string
  kind: 'attachment' | 'pc'
}

/** Every attachment and PC file a note links to, once each, in order. */
export function noteFiles(markdown: string): NoteFile[] {
  const seen = new Map<string, NoteFile>()
  for (const [, , text, url] of markdown.matchAll(FILE_LINK)) {
    if (seen.has(url)) continue
    // An image's alt text is its size ratio, not a name.
    const name = /^\d+(\.\d+)?$/.test(text) || !text ? fileNameOf(url) : text.replace(/\\(.)/g, '$1')
    seen.set(url, { url, name, kind: isAttachment(url) ? 'attachment' : 'pc' })
  }
  return [...seen.values()]
}

/**
 * Markdown as plain text: for the list's preview, search, the word count and
 * the .txt export. Checkboxes become ☐ / ☑, links their text, images go.
 */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(
      /^(\s*)(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s*/gm,
      (_, indent: string, mark: string) => `${indent}${mark === ' ' ? '☐' : '☑'} `
    )
    .replace(/^(\s*)[-*+]\s+/gm, '$1• ')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*$/gm, '')
    .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/gm, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Lowercase, accents gone: "sola" finds "Šola". */
export const searchable = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
