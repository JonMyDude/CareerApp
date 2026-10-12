import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IPC } from '../shared/ipc.ts'
import type { MaturaAttempt, MaturaHistory } from '../shared/matura.ts'
import { memoryDocs, setDocs } from './docs.ts'
import { CONTENT_OPS, type Assets } from './matura.ts'
import { runOp } from './ops.ts'

test('scores are recorded per task, and malformed ones refused', async () => {
  setDocs(memoryDocs())
  const id = 'mat-2025-1-1-2-1'
  await runOp(IPC.maturaRecord, [id, 6, 10])
  const second = (await runOp(IPC.maturaRecord, [id, 4, 10])) as MaturaAttempt
  assert.deepEqual({ ...second, at: '' }, { last: 4, best: 6, max: 10, attempts: 2, at: '' })
  assert.deepEqual(Object.keys((await runOp(IPC.maturaHistory, [])) as MaturaHistory), [id])

  for (const args of [
    ['../etc', 1, 4],
    [id, 5, 4],
    [id, 1.5, 4],
    [id, 1, 0]
  ]) {
    await assert.rejects(runOp(IPC.maturaRecord, args), /could not be recorded/)
  }
})

test('content comes from the assets, and a missing file is not mistaken for one', async () => {
  // Like Workers static assets: anything missing gets the SPA's index.html, with 200.
  const files: Record<string, Response> = {
    '/matura/catalog.json': Response.json({ generatedAt: 'now', tasks: [] }),
    '/matura/img/mat/2025-1/0123456789abcdef.webp': new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'image/webp' }
    })
  }
  const assets: Assets = {
    fetch: async (input) =>
      files[new URL(input).pathname] ?? new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
  }

  assert.deepEqual(await CONTENT_OPS[IPC.maturaCatalog](assets, []), { generatedAt: 'now', tasks: [] })
  assert.deepEqual(await CONTENT_OPS[IPC.maturaImage](assets, ['img/mat/2025-1/0123456789abcdef.webp']), {
    mime: 'image/webp',
    base64: 'AQID'
  })
  await assert.rejects(CONTENT_OPS[IPC.maturaImage](assets, ['img/mat/2025-1/fedcba9876543210.webp']), /missing/)
  await assert.rejects(CONTENT_OPS[IPC.maturaImage](assets, ['../../worker.js']), /No such image/)
  // No catalog published yet.
  assert.equal(await CONTENT_OPS[IPC.maturaCatalog]({ fetch: async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) }, []), null)
})
