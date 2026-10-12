import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IPC } from '../shared/ipc.ts'
import { ATTACHMENT_CHUNK_BYTES, type AttachmentChunk, type DailyView, type Interest, type Note, type NoteAttachment, type SettingsInfo } from '../shared/types.ts'
import { memoryDocs, setDocs } from './docs.ts'
import { runOp } from './ops.ts'

/** Gemini, faked: every call returns the same suggestion and counts tokens. */
function fakeGemini(): { calls: string[] } {
  const calls: string[] = []
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push(String(url))
    assert.equal((init?.headers as Record<string, string>)['x-goog-api-key'], 'test-key')
    return Response.json({
      candidates: [{ content: { parts: [{ text: 'Read one chapter of the Rust book.' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 }
    })
  }) as typeof fetch
  return { calls }
}

test('the cloud operations, end to end on in-memory storage', async () => {
  const store = memoryDocs()
  setDocs(store)
  const gemini = fakeGemini()

  // No key yet: Daily says so instead of calling out.
  const interest = await runOp(IPC.interestsCreate, [{ title: 'Rust', importance: 3 }]) as Interest
  assert.equal(((await runOp(IPC.dailyGet, [])) as DailyView).state, 'no-api-key')

  await runOp(IPC.settingsSetApiKey, ['test-key'])
  const settings = (await runOp(IPC.settingsGet, [])) as SettingsInfo
  assert.equal(settings.hasApiKey, true)
  assert.ok(!JSON.stringify(settings).includes('test-key'), 'settings:get must never return the key')

  const view = (await runOp(IPC.dailyGenerate, [])) as DailyView
  assert.equal(view.today?.interestId, interest.id)
  assert.equal(view.today?.suggestion, 'Read one chapter of the Rust book.')
  assert.deepEqual(view.drawn, [interest.id])
  assert.equal(gemini.calls.length, 1)

  // Cached for the day: a second generate makes no call.
  await runOp(IPC.dailyGenerate, [])
  assert.equal(gemini.calls.length, 1)

  const done = (await runOp(IPC.dailySetDone, [view.today!.id, true])) as DailyView
  assert.equal(done.today?.done, true)
  assert.match(String(await runOp(IPC.exportMarkdown, [])), /Read one chapter of the Rust book\./)

  // The import never overwrites: the cloud has data now.
  await assert.rejects(runOp(IPC.dataImport, [{ interests: { version: 1, interests: [] } }]), /already has data/)
  await assert.rejects(runOp('no:such-op', []), /Unknown operation/)
})

test('a first upload fills an empty cloud, and a key already there wins', async () => {
  const store = memoryDocs()
  setDocs(store)
  await runOp(IPC.settingsSetApiKey, ['cloud-key'])

  const interests = { version: 1, interests: [{ id: 'a', title: 'Go', notes: '', importance: 2, createdAt: '', updatedAt: '' }] }
  const result = (await runOp(IPC.dataImport, [
    { interests, settings: { geminiApiKey: 'desktop-key', model: 'gemini-x' }, bogus: { x: 1 } }
  ])) as { imported: string[] }

  assert.deepEqual(result.imported, ['interests', 'settings'])
  assert.equal(((await runOp(IPC.interestsList, [])) as Interest[])[0].title, 'Go')
  assert.equal((store.store.get('settings') as Record<string, unknown>).geminiApiKey, 'cloud-key')
  assert.equal((store.store.get('settings') as Record<string, unknown>).model, 'gemini-x')
  assert.equal(store.store.has('bogus'), false)
})

test('matura:reset forgets every score', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.maturaRecord, ['mat-2024-1-1-1-3', 2, 4])
  await runOp(IPC.maturaRecord, ['slo-2023-2-1-1-1', 5, 5])
  assert.equal(Object.keys((await runOp(IPC.maturaHistory, [])) as object).length, 2)

  await runOp(IPC.maturaReset, [])
  assert.deepEqual(await runOp(IPC.maturaHistory, []), {})
})

test('daily suggestions switched off: nothing is generated, until they are on again', async () => {
  setDocs(memoryDocs())
  const gemini = fakeGemini()
  await runOp(IPC.interestsCreate, [{ title: 'Rust', importance: 3 }])
  await runOp(IPC.settingsSetApiKey, ['test-key'])

  await runOp(IPC.settingsUpdate, [{ dailyEnabled: false }])
  assert.equal(((await runOp(IPC.settingsGet, [])) as SettingsInfo).dailyEnabled, false)
  assert.equal(((await runOp(IPC.dailyGenerate, [])) as DailyView).state, 'off')
  assert.equal(((await runOp(IPC.dailyReroll, [])) as DailyView).state, 'off')
  assert.equal(gemini.calls.length, 0)

  await runOp(IPC.settingsUpdate, [{ dailyEnabled: true }])
  assert.equal(((await runOp(IPC.dailyGenerate, [])) as DailyView).state, 'ready')
  assert.equal(gemini.calls.length, 1)
})

test('notes: save, pin, list newest first, attachments in chunks, remove', async () => {
  const store = memoryDocs()
  setDocs(store)
  const first = (await runOp(IPC.notesSave, [null, { title: 'Rust', body: '- [ ] ownership' }])) as Note
  const second = (await runOp(IPC.notesSave, [null, { title: '', body: '' }])) as Note
  await new Promise((resolve) => setTimeout(resolve, 2))
  const edited = (await runOp(IPC.notesSave, [first.id, { title: 'Rust', body: '- [x] ownership' }])) as Note
  assert.equal(edited.id, first.id)
  assert.equal(edited.pinned, false)
  assert.deepEqual(((await runOp(IPC.notesList, [])) as Note[]).map((note) => note.id), [first.id, second.id])

  // Pinning alone is not an edit: the order stays.
  const pinned = (await runOp(IPC.notesSave, [second.id, { title: '', body: '', pinned: true }])) as Note
  assert.equal(pinned.pinned, true)
  assert.equal(pinned.updatedAt, second.updatedAt)
  await assert.rejects(runOp(IPC.notesSave, ['gone', { title: 'x', body: '' }]), /no longer exists/)

  // 1.5 chunks: the second one is short.
  const bytes = Buffer.alloc(ATTACHMENT_CHUNK_BYTES * 1.5, 7)
  const attachment = (await runOp(IPC.notesAttach, [first.id, { name: 'a.bin', mime: 'x', size: bytes.length }])) as NoteAttachment
  assert.equal(attachment.chunks, 2)
  assert.equal(attachment.mime, 'application/octet-stream')
  await assert.rejects(runOp(IPC.notesAttachment, [attachment.id, 1]), /didn't finish uploading/)
  for (let index = 0; index < attachment.chunks; index++) {
    const part = bytes.subarray(index * ATTACHMENT_CHUNK_BYTES, (index + 1) * ATTACHMENT_CHUNK_BYTES)
    await runOp(IPC.notesAttachChunk, [attachment.id, index, part.toString('base64')])
  }
  await assert.rejects(runOp(IPC.notesAttachChunk, [attachment.id, 2, 'AAAA']), /refused/)
  await assert.rejects(runOp(IPC.notesAttachChunk, [attachment.id, 0, 'not base64!']), /refused/)
  const chunks = await Promise.all([0, 1].map((index) => runOp(IPC.notesAttachment, [attachment.id, index]) as Promise<AttachmentChunk>))
  assert.ok(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk.data, 'base64'))).equals(bytes))
  await assert.rejects(runOp(IPC.notesAttach, ['gone', { name: 'b', mime: 'x', size: 1 }]), /no longer exists/)
  await assert.rejects(runOp(IPC.notesAttach, [first.id, { name: 'big', mime: 'x', size: 26 * 1024 * 1024 }]), /too big/)

  // Deleting the note takes its attachment's chunks with it.
  await runOp(IPC.notesRemove, [first.id])
  assert.deepEqual(((await runOp(IPC.notesList, [])) as Note[]).map((note) => note.id), [second.id])
  assert.ok(![...store.store.keys()].some((key) => key.startsWith('note-file:')))
  await assert.rejects(runOp(IPC.notesAttachment, [attachment.id, 0]), /no longer exists/)
})
