import { Buffer } from 'node:buffer'
import { IPC } from '@shared/ipc'
import type { MaturaAttempt, MaturaCatalog, MaturaHistory } from '@shared/matura'
import { createQueue } from '@shared/queue'
import { docs } from './docs'

/**
 * The Matura tab's cloud side.
 *
 * The papers themselves are static: scripts/matura cuts them into images and a
 * catalog, and `deploy` ships those as the Worker's assets under /matura/. Only
 * the API reads them (the Worker answers /matura/* itself with a 404), so they
 * stay behind the Access check like everything else.
 *
 * What the user scored lives in the "matura-history" document.
 */

/** The Worker's assets binding: `env.ASSETS`. */
export interface Assets {
  fetch(input: string): Promise<Response>
}

const ASSET = 'https://assets.local/matura/'
const IMAGE_PATH = /^img\/(?:slo|mat|ang|rac)\/\d{4}-[1-3]\/[0-9a-f]{16}\.webp$/

/** The assets answer any missing path with index.html, so check what actually came back. */
async function asset(assets: Assets, path: string, type: string): Promise<Response | null> {
  const response = await assets.fetch(ASSET + path)
  return response.ok && (response.headers.get('content-type') ?? '').startsWith(type) ? response : null
}

/**
 * The read-only content ops. They need no user data, so the Worker answers them
 * straight from its assets instead of going through the Durable Object.
 */
export const CONTENT_OPS: Record<string, (assets: Assets, args: unknown[]) => Promise<unknown>> = {
  [IPC.maturaCatalog]: async (assets) => {
    const response = await asset(assets, 'catalog.json', 'application/json')
    return response ? ((await response.json()) as MaturaCatalog) : null
  },
  [IPC.maturaImage]: async (assets, [path]) => {
    if (typeof path !== 'string' || !IMAGE_PATH.test(path)) throw new Error('No such image.')
    const response = await asset(assets, path, 'image/webp')
    if (!response) throw new Error('That image is missing from the cloud. Publish the papers again.')
    return { mime: 'image/webp', base64: Buffer.from(await response.arrayBuffer()).toString('base64') }
  }
}

/** subject-year-rok-pola-part-number, as scripts/matura names them. */
const TASK_ID = /^(?:slo|mat|ang|rac)-\d{4}-[1-3]-[1-3]-[1-3]-\d{1,2}$/

const queue = createQueue()

async function read(): Promise<MaturaHistory> {
  const raw = (await docs().read('matura-history')) as { tasks?: unknown } | null
  return raw?.tasks && typeof raw.tasks === 'object' ? (raw.tasks as MaturaHistory) : {}
}

export function maturaHistory(): Promise<MaturaHistory> {
  // Queued behind any pending score, so a round's last answer is counted.
  return queue(read)
}

/** One self-scored attempt. Whole points from 0 to the task's full marks. */
export function recordMatura(taskId: unknown, points: unknown, max: unknown): Promise<MaturaAttempt> {
  const valid =
    typeof taskId === 'string' &&
    TASK_ID.test(taskId) &&
    Number.isInteger(max) &&
    (max as number) >= 1 &&
    (max as number) <= 100 &&
    Number.isInteger(points) &&
    (points as number) >= 0 &&
    (points as number) <= (max as number)
  if (!valid) return Promise.reject(new Error('That score could not be recorded.'))

  return queue(async () => {
    const tasks = await read()
    const previous = tasks[taskId as string]
    const attempt: MaturaAttempt = {
      last: points as number,
      best: Math.max(points as number, previous?.best ?? 0),
      max: max as number,
      attempts: (previous?.attempts ?? 0) + 1,
      at: new Date().toISOString()
    }
    tasks[taskId as string] = attempt
    await docs().write('matura-history', { tasks })
    return attempt
  })
}

/** Forgets every score. Queued, so a score still on its way is wiped too rather than left over. */
export function resetMatura(): Promise<void> {
  return queue(() => docs().write('matura-history', { tasks: {} }))
}
