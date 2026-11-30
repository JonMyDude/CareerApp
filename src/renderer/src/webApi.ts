import { todayKey } from '@shared/date'
import { cloudMethods, IPC, type Call } from '@shared/ipc'
import type { NoteExportKind } from '@shared/types'
import type { AppApi } from '../../preload'

/**
 * `window.api` for clients that talk to the cloud directly: the browser here,
 * and Android (androidApi.ts) with its own address and service token. The
 * desktop gets `window.api` from its preload script instead.
 */

interface Transport {
  /** The address of one API channel. */
  url: (channel: string) => Promise<string>
  headers: () => Promise<Record<string, string>>
  /** Shown when the request never got an answer. */
  unreachable: string
}

export function makeCall(transport: Transport): Call {
  return async <T>(channel: string, ...args: unknown[]): Promise<T> => {
    const url = await transport.url(channel)
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          ...(await transport.headers()),
          'content-type': 'application/json',
          // "Today" is this device's today; the cloud runs on UTC.
          'x-time-zone': Intl.DateTimeFormat().resolvedOptions().timeZone
        },
        body: JSON.stringify({ args })
      })
    } catch {
      throw new Error(transport.unreachable)
    }
    const body = (await response.json().catch(() => null)) as { result?: T; error?: string } | null
    // Access answers a refused request with its login page, not JSON; Android
    // follows that redirect, so it arrives as an ordinary 200 HTML page.
    if (!body) {
      throw new Error(
        (response.headers.get('content-type') ?? '').includes('text/html')
          ? 'Cloudflare Access refused this device. Check the service token in Settings → Cloud.'
          : `The cloud didn't answer as expected (HTTP ${response.status}). Check Settings → Cloud.`
      )
    }
    if (!response.ok) throw new Error(body.error ?? `The cloud answered HTTP ${response.status}.`)
    return body.result as T
  }
}

export const exportFileName = (): string => `career-app-history-${todayKey()}.md`

export const EXPORT_MIME: Record<NoteExportKind, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  file: 'application/octet-stream'
}

/** md and txt travel as text, everything else as base64. */
export function exportBytes(kind: NoteExportKind, data: string): BlobPart {
  return kind === 'md' || kind === 'txt' ? data : Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
}

/** Hands the browser a file to save. */
function download(fileName: string, data: BlobPart, type = 'text/markdown'): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * The browser's: this site's own origin, so Cloudflare Access's sign-in cookie
 * comes along and no token is needed.
 */
const webCall = makeCall({
  url: async (channel) => `/api/${encodeURIComponent(channel)}`,
  headers: async () => ({}),
  // An expired Access session answers with a cross-site redirect, which fetch
  // reports as a network error, just like being offline.
  unreachable: "Couldn't reach the cloud. If you've been away a while, reload the page to sign in again."
})

export const webApi: AppApi = {
  platform: 'web',
  ...cloudMethods(webCall),
  // The browser draws its own window frame.
  frame: { setTheme: async () => {} },
  export: {
    history: async () => {
      const fileName = exportFileName()
      download(fileName, await webCall<string>(IPC.exportMarkdown))
      return { saved: true, fileName }
    },
    // A download goes wherever the browser puts it; there is no folder to show.
    reveal: async () => {},
    note: async (fileName, kind, data) => {
      // Only the desktop prints PDFs; the Notes tab doesn't offer it here.
      if (kind === 'pdf') throw new Error('PDF export is in the desktop app.')
      download(fileName, exportBytes(kind, data), EXPORT_MIME[kind])
      return { saved: true, fileName }
    }
  },
  // No notifications in the browser; the Settings page hides the reminder.
  reminder: { test: async () => ({ shown: false }) },
  // The focus timer shows its end on the page itself.
  alarm: async () => {},
  on: { dailyChanged: () => () => {}, navigate: () => () => {} }
}
