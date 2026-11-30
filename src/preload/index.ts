import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { cloudMethods, IPC } from '@shared/ipc'
import type {
  CloudConnection,
  CloudInfo,
  ExportResult,
  FileLink,
  FrameColors,
  NoteExportKind,
  TestReminderResult,
  UploadResult
} from '@shared/types'

/**
 * The only surface the renderer gets. Nothing here exposes ipcRenderer itself,
 * so the UI can call these functions and nothing else.
 */
const api = {
  /** The browser and Android install their own `window.api` (renderer/src/installApi.ts). */
  platform: 'desktop' as 'desktop' | 'web' | 'android',
  ...cloudMethods((channel, ...args) => ipcRenderer.invoke(channel, ...args)),
  /** Desktop only: where the cloud is, and the one-time upload of this computer's old files. */
  cloud: {
    get: (): Promise<CloudInfo> => ipcRenderer.invoke(IPC.cloudGet),
    /** Saves the address and service token, then checks they work. */
    set: (connection: CloudConnection): Promise<CloudInfo> => ipcRenderer.invoke(IPC.cloudSet, connection),
    upload: (): Promise<UploadResult> => ipcRenderer.invoke(IPC.cloudUpload)
  },
  frame: {
    /** Recolour the window's caption buttons to match the app theme. */
    setTheme: (colors: FrameColors): Promise<void> =>
      ipcRenderer.invoke(IPC.frameSetTheme, colors)
  },
  export: {
    /** Opens a save dialog and writes the history as Markdown where the user picks. */
    history: (): Promise<ExportResult> => ipcRenderer.invoke(IPC.exportHistory),
    /** Shows the last exported file in Explorer. Takes no path — main remembers it. */
    reveal: (): Promise<void> => ipcRenderer.invoke(IPC.exportReveal),
    /** A note in a save dialog: `data` is text for md/txt, base64 for docx/file, HTML for pdf. */
    note: (fileName: string, kind: NoteExportKind, data: string): Promise<ExportResult> =>
      ipcRenderer.invoke(IPC.notesExport, fileName, kind, data)
  },
  /** Desktop only: files on this PC that notes link to, and notes' attachments. */
  files: {
    /**
     * Links for files the user picked or dropped. Only such files carry a path,
     * so this is how a path becomes one this PC opens without asking.
     */
    linksFor: (files: File[]): Promise<FileLink[]> =>
      ipcRenderer.invoke(IPC.filesRemember, files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
    /** A `file:` link, or an `attachment:` one fetched first. */
    open: (url: string): Promise<void> => ipcRenderer.invoke(IPC.filesOpen, url),
    /** Explorer with the file selected. `file:` links only. */
    reveal: (url: string): Promise<void> => ipcRenderer.invoke(IPC.filesReveal, url),
    /** An `attachment:` saved where the user picks. */
    saveCopy: (url: string): Promise<ExportResult> => ipcRenderer.invoke(IPC.filesSaveCopy, url)
  },
  /** A notification when a focus session ends; null cancels it. */
  alarm: (at: number | null, title: string, body: string): Promise<void> =>
    ipcRenderer.invoke(IPC.focusAlarm, at, title, body),
  reminder: {
    /**
     * Shows today's reminder now, as it would look. Never spends tokens. Android
     * also has the quiz nudge; the desktop has only the daily one.
     */
    test: (_kind?: 'daily' | 'quiz'): Promise<TestReminderResult> => ipcRenderer.invoke(IPC.reminderTest)
  },
  /**
   * Events from the main process, each on one fixed channel. Every subscribe
   * returns its unsubscribe. The raw IPC event object is never handed over.
   */
  on: {
    /** Today's suggestion changed outside the renderer (the reminder generated it). */
    dailyChanged: (callback: () => void): (() => void) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC.eventDailyChanged, listener)
      return () => ipcRenderer.removeListener(IPC.eventDailyChanged, listener)
    },
    /** Main wants a tab shown — e.g. a click on the reminder opens Daily. */
    navigate: (callback: (tab: string) => void): (() => void) => {
      const listener = (_event: unknown, tab: unknown): void => {
        if (typeof tab === 'string') callback(tab)
      }
      ipcRenderer.on(IPC.eventNavigate, listener)
      return () => ipcRenderer.removeListener(IPC.eventNavigate, listener)
    }
  }
}

/**
 * `cloud` exists on the desktop and Android; in the browser the page itself is
 * the cloud. `files` is the desktop's alone: a phone or a browser can't open a
 * file on this PC.
 */
export type AppApi = Omit<typeof api, 'cloud' | 'files'> & { cloud?: typeof api.cloud; files?: typeof api.files }

contextBridge.exposeInMainWorld('api', api)
