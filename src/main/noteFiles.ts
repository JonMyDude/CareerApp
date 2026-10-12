import { promises as fs } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import { IPC } from '@shared/ipc'
import type { AttachmentChunk, ExportResult, FileLink } from '@shared/types'
import { readRaw, updateRaw } from './config'
import { remote } from './remote'

/**
 * The desktop's half of notes: files on this PC a note links to, and the
 * note's attachments opened or saved from the cloud.
 *
 * Opening a file can run it, and notes sync from the cloud, so a path opens
 * without asking only when it was picked or dropped on this computer
 * (config.json → linkedFiles). Any other link — typed by hand, or added on
 * another device — asks first, in a native dialog the page can't answer for
 * you. Attachments land in the temp folder marked as downloaded from the
 * internet, so Windows warns before running one.
 */

/** Windows paths ignore case. */
const key = (path: string): string => path.toLowerCase()
const MAX_REMEMBERED = 5000
/** `attachment:<id>/<name>`: the name is only for show, the cloud's own is used. */
const ATTACHMENT_URL = /^attachment:([0-9a-f-]{36})(?:\/.*)?$/

async function rememberedPaths(): Promise<Set<string>> {
  const list = (await readRaw()).linkedFiles
  return new Set(Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [])
}

/** Paths from this PC's own file picker or a drop. Only the preload calls this, never the page. */
export async function rememberFiles(paths: unknown): Promise<FileLink[]> {
  const valid = Array.isArray(paths)
    ? paths.filter((path): path is string => typeof path === 'string' && isAbsolute(path))
    : []
  if (valid.length === 0) return []
  await updateRaw((raw) => {
    const list = new Set(
      Array.isArray(raw.linkedFiles) ? raw.linkedFiles.filter((item) => typeof item === 'string') : []
    )
    // Re-added last, so the oldest drop off first.
    for (const path of valid) {
      list.delete(key(path))
      list.add(key(path))
    }
    raw.linkedFiles = [...list].slice(-MAX_REMEMBERED)
  })
  return valid.map((path) => ({ name: basename(path), url: pathToFileURL(path).href }))
}

function pathOf(url: unknown): string {
  if (typeof url !== 'string' || !url.startsWith('file:')) throw new Error('That is not a link to a file.')
  return fileURLToPath(url)
}

/** Remembered, or the user says so now. Checked before the path is touched at all: a \\server path would reach out. */
async function trusted(window: BrowserWindow | null, path: string, verb: string): Promise<boolean> {
  if ((await rememberedPaths()).has(key(path))) return true
  const options = {
    type: 'warning' as const,
    buttons: [verb, 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    title: 'Linked file',
    message: `${verb} “${basename(path)}”?`,
    detail: `${path}\n\nThis link wasn't added on this computer. Only go ahead if you trust it.`
  }
  const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
  if (response !== 0) return false
  await rememberFiles([path])
  return true
}

async function mustExist(path: string): Promise<void> {
  const found = await fs.access(path).then(
    () => true,
    () => false
  )
  if (!found) throw new Error(`Couldn't find ${basename(path)}. It may have been moved, renamed or deleted.`)
}

/** Windows refuses these in a file name, and a name from the cloud must not climb out of its folder. */
function safeName(name: string): string {
  return (
    basename(name)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/[. ]+$/, '') || 'attachment'
  )
}

async function fetchAttachment(url: unknown): Promise<{ id: string; name: string; bytes: Buffer }> {
  const id = typeof url === 'string' ? ATTACHMENT_URL.exec(url)?.[1] : undefined
  if (!id) throw new Error('That is not a link to an attachment.')
  const first = await remote<AttachmentChunk>(IPC.notesAttachment, id, 0)
  const parts = [Buffer.from(first.data, 'base64')]
  for (let index = 1; index < first.chunks; index++) {
    parts.push(Buffer.from((await remote<AttachmentChunk>(IPC.notesAttachment, id, index)).data, 'base64'))
  }
  return { id, name: safeName(first.name), bytes: Buffer.concat(parts) }
}

/** The same mark a browser puts on a download, so Windows asks before running it. */
async function markFromInternet(path: string): Promise<void> {
  if (process.platform !== 'win32') return
  await fs.writeFile(`${path}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {})
}

/** A PC file, or an attachment fetched into the temp folder, in the app Windows picks for it. */
export async function openLink(window: BrowserWindow | null, url: unknown): Promise<void> {
  let path: string
  if (typeof url === 'string' && url.startsWith('attachment:')) {
    const attachment = await fetchAttachment(url)
    path = join(app.getPath('temp'), 'career-app', attachment.id, attachment.name)
    await fs.mkdir(dirname(path), { recursive: true })
    try {
      await fs.writeFile(path, attachment.bytes)
      await markFromInternet(path)
    } catch (error) {
      // Still open in another app from last time, which holds the file: open that copy.
      await mustExist(path).catch(() => {
        throw error
      })
    }
  } else {
    path = pathOf(url)
    if (!(await trusted(window, path, 'Open'))) return
    await mustExist(path)
  }
  const error = await shell.openPath(path)
  if (error) throw new Error(error)
}

/** Explorer, with the file selected. */
export async function revealLink(window: BrowserWindow | null, url: unknown): Promise<void> {
  const path = pathOf(url)
  if (!(await trusted(window, path, 'Show'))) return
  await mustExist(path)
  shell.showItemInFolder(path)
}

/** An attachment saved where the user picks. */
export async function saveAttachmentCopy(window: BrowserWindow | null, url: unknown): Promise<ExportResult> {
  const { name, bytes } = await fetchAttachment(url)
  const options = { title: 'Save a copy', defaultPath: join(app.getPath('downloads'), name) }
  const choice = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
  if (choice.canceled || !choice.filePath) return { saved: false, fileName: null }
  await fs.writeFile(choice.filePath, bytes)
  await markFromInternet(choice.filePath)
  return { saved: true, fileName: basename(choice.filePath) }
}
