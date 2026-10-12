import { promises as fs } from 'node:fs'
import { basename, join } from 'node:path'
import { app, BrowserWindow, dialog, shell } from 'electron'
import { todayKey } from '@shared/date'
import { IPC } from '@shared/ipc'
import type { ExportResult, NoteExportKind } from '@shared/types'
import { remote } from './remote'

/**
 * Files written wherever the user picks in a native save dialog: the history
 * as Markdown (the cloud writes it, src/core/markdown.ts), and a note in the
 * format asked for (the renderer writes it, lib/noteExport.ts).
 */

/** Where the last export went, so "Show in folder" never needs a path from the renderer. */
let lastExport: string | null = null

export async function exportHistory(window: BrowserWindow | null): Promise<ExportResult> {
  const markdown = await remote<string>(IPC.exportMarkdown)

  const options = {
    title: 'Export history',
    defaultPath: join(app.getPath('documents'), `career-app-history-${todayKey()}.md`),
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  }
  const choice = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
  if (choice.canceled || !choice.filePath) return { saved: false, fileName: null }

  await fs.writeFile(choice.filePath, markdown, 'utf-8')
  lastExport = choice.filePath
  return { saved: true, fileName: basename(choice.filePath) }
}

const FILTERS: Record<NoteExportKind, { name: string; extensions: string[] }[]> = {
  md: [{ name: 'Markdown', extensions: ['md'] }],
  txt: [{ name: 'Text', extensions: ['txt'] }],
  docx: [{ name: 'Word document', extensions: ['docx'] }],
  pdf: [{ name: 'PDF', extensions: ['pdf'] }],
  file: []
}

/**
 * The renderer's HTML printed by Chromium, in a hidden window with scripts off.
 * The page's own CSP keeps it from loading anything; images arrive inline.
 */
async function htmlToPdf(html: string): Promise<Buffer> {
  const dir = await fs.mkdtemp(join(app.getPath('temp'), 'career-app-pdf-'))
  const file = join(dir, 'note.html')
  await fs.writeFile(file, html, 'utf-8')
  const window = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } })
  try {
    await window.loadFile(file)
    return await window.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      generateDocumentOutline: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;text-align:center;font:9px sans-serif;color:#888"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
    })
  } finally {
    window.destroy()
    await fs.rm(dir, { recursive: true, force: true })
  }
}

/** One note, already in its format; for PDF, the HTML to print. */
export async function exportNote(
  window: BrowserWindow | null,
  fileName: unknown,
  kind: unknown,
  data: unknown
): Promise<ExportResult> {
  if (typeof fileName !== 'string' || typeof data !== 'string' || !(typeof kind === 'string' && kind in FILTERS)) {
    throw new Error('Nothing to export.')
  }
  const format = kind as NoteExportKind
  const options = {
    title: 'Export note',
    defaultPath: join(app.getPath('documents'), basename(fileName)),
    filters: FILTERS[format]
  }
  const choice = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
  if (choice.canceled || !choice.filePath) return { saved: false, fileName: null }

  const bytes =
    format === 'pdf' ? await htmlToPdf(data) : Buffer.from(data, format === 'md' || format === 'txt' ? 'utf-8' : 'base64')
  await fs.writeFile(choice.filePath, bytes)
  lastExport = choice.filePath
  return { saved: true, fileName: basename(choice.filePath) }
}

/** Opens Explorer with the last exported file selected. */
export function revealLastExport(): void {
  if (lastExport) shell.showItemInFolder(lastExport)
}
