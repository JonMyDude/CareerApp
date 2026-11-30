import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IPC } from '../shared/ipc.ts'
import type { MaturaMock } from '../shared/matura.ts'
import { ATTACHMENT_CHUNK_BYTES, type AttachmentChunk, type DailyView, type Exam, type FocusSummary, type Interest, type Note, type NoteAttachment, type SettingsInfo, type WritingFeedback } from '../shared/types.ts'
import { setAssets } from './matura.ts'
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

test('exams: add, edit, validate, list soonest first, remove', async () => {
  setDocs(memoryDocs())
  const later = (await runOp(IPC.examsSave, [null, { date: '2026-12-01', predmet: 'Matematika', razred: '', opis: ' odvodi ' }])) as Exam
  const sooner = (await runOp(IPC.examsSave, [null, { date: '2026-11-01', predmet: 'Fizika', razred: '2. letnik gimnazije', opis: '' }])) as Exam
  assert.equal(later.opis, 'odvodi')
  assert.deepEqual(((await runOp(IPC.examsList, [])) as Exam[]).map((exam) => exam.id), [sooner.id, later.id])

  const moved = (await runOp(IPC.examsSave, [later.id, { date: '2026-10-20', predmet: 'Matematika', razred: '', opis: 'integrali' }])) as Exam
  assert.equal(moved.id, later.id)
  assert.equal(((await runOp(IPC.examsList, [])) as Exam[])[0].opis, 'integrali')

  await assert.rejects(runOp(IPC.examsSave, [null, { date: '2026-02-30', predmet: 'Matematika', razred: '', opis: '' }]), /datum/)
  await assert.rejects(runOp(IPC.examsSave, [null, { date: '2026-10-20', predmet: 'Alkimija', razred: '', opis: '' }]), /predmet/)
  await assert.rejects(runOp(IPC.examsSave, ['gone', { date: '2026-10-20', predmet: 'Matematika', razred: '', opis: '' }]), /ni več/)

  await runOp(IPC.examsRemove, [sooner.id])
  assert.deepEqual(((await runOp(IPC.examsList, [])) as Exam[]).map((exam) => exam.id), [later.id])
})

test('an exam focus reaches the prompt only when there is one', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.settingsSetApiKey, ['test-key'])
  const prompts: string[] = []
  globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { systemInstruction: { parts: { text: string }[] }; contents: { parts: { text: string }[] }[] }
    prompts.push(body.systemInstruction.parts[0].text + '\n---\n' + body.contents[0].parts[0].text)
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify([{ vprasanje: `V${prompts.length}?`, odgovori: ['a', 'b', 'c', 'd'], pravilen: 0, razlaga: 'r', tema: 't' }]) }] } }]
    })
  }) as typeof fetch
  const request = { predmet: 'Matematika', razred: '2. letnik gimnazije', tezavnost: 2, stevilo: 1 }
  await runOp(IPC.questionsGenerate, [request])
  await runOp(IPC.questionsGenerate, [{ ...request, fokus: 'logaritmi' }])
  assert.ok(!prompts[0].includes('FOKUS') && !prompts[0].includes('fokus:'), 'no exam: the prompt is as before')
  assert.ok(prompts[1].includes('FOKUS') && prompts[1].includes('fokus: "logaritmi"'))
})

test('mock exams: recorded with validation, listed, wiped with the progress', async () => {
  setDocs(memoryDocs())
  const mock = { subject: 'mat', sitting: '2019-1', pola: 1, points: 40, max: 60, minutes: 75, limit: 90 }
  const saved = (await runOp(IPC.maturaRecordMock, [mock])) as MaturaMock
  assert.equal(saved.points, 40)
  assert.ok(saved.id && saved.at)
  await assert.rejects(runOp(IPC.maturaRecordMock, [{ ...mock, points: 61 }]), /ni bilo mogoče/)
  await assert.rejects(runOp(IPC.maturaRecordMock, [{ ...mock, sitting: '2019' }]), /ni bilo mogoče/)
  assert.equal(((await runOp(IPC.maturaMocks, [])) as MaturaMock[]).length, 1)
  await runOp(IPC.maturaReset, [])
  assert.deepEqual(await runOp(IPC.maturaMocks, []), [])
})

test('focus sessions add up per subject for today and the week', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.focusRecord, ['Matematika', 25])
  await runOp(IPC.focusRecord, ['Fizika', 45])
  const summary = (await runOp(IPC.focusRecord, ['Matematika', 25])) as FocusSummary
  assert.equal(summary.today, 95)
  assert.deepEqual(summary.week, [
    { subject: 'Matematika', minutes: 50 },
    { subject: 'Fizika', minutes: 45 }
  ])
  await assert.rejects(runOp(IPC.focusRecord, ['Matematika', 0]), /could not be recorded/)
})

test('save to notes: the Inbox is made once, then appended to; any note can be picked', async () => {
  setDocs(memoryDocs())
  const first = (await runOp(IPC.notesAppend, [null, '**Q1**'])) as Note
  const again = (await runOp(IPC.notesAppend, [null, '**Q2**'])) as Note
  assert.equal(first.title, 'Inbox')
  assert.equal(again.id, first.id)
  assert.equal(again.body, '**Q1**\n\n**Q2**\n')
  const other = (await runOp(IPC.notesSave, [null, { title: 'Rust', body: 'start' }])) as Note
  assert.equal(((await runOp(IPC.notesAppend, [other.id, 'more'])) as Note).body, 'start\n\nmore\n')
  await assert.rejects(runOp(IPC.notesAppend, ['gone', 'x']), /no longer exists/)
  await assert.rejects(runOp(IPC.notesAppend, [null, '  ']), /Nothing to save/)
})

test('the Matura tutor: hints a level at a time and essay feedback, each paid for once', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.settingsSetApiKey, ['test-key'])
  const catalog = {
    generatedAt: '',
    tasks: [
      { id: 'mat-2019-1-1-1-1', subject: 'mat', year: 2019, rok: 1, pola: 1, part: 1, number: 1, kind: 'task', points: 2, minutes: 90, images: ['img/mat/2019-1/0123456789abcdef.webp'], context: [], solution: ['img/mat/2019-1/fedcba9876543210.webp'] },
      { id: 'slo-2019-1-1-1-1', subject: 'slo', year: 2019, rok: 1, pola: 1, part: 1, number: 1, kind: 'essay', title: 'Esej', points: 50, minutes: 120, images: ['img/slo/2019-1/0123456789abcdef.webp'], context: [], solution: ['img/slo/2019-1/fedcba9876543210.webp'] }
    ]
  }
  setAssets({
    fetch: async (url: string) =>
      url.endsWith('catalog.json')
        ? Response.json(catalog)
        : new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/webp' } })
  })
  const calls: { images: number; text: string }[] = []
  globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { contents: { parts: { text?: string; inlineData?: unknown }[] }[] }
    const parts = body.contents[0].parts
    calls.push({ images: parts.filter((part) => part.inlineData).length, text: parts.map((part) => part.text ?? '').join(' ') })
    const reply = parts.some((part) => part.text?.startsWith('Dijakovo besedilo'))
      ? JSON.stringify({ points: 70, max: 50, criteria: [{ name: 'Vsebina', points: 30, max: 20, comment: 'c' }], strengths: ['a'], improvements: ['b'], comments: [], summary: 's' })
      : `namig ${calls.length}`
    return Response.json({ candidates: [{ content: { parts: [{ text: reply }] } }] })
  }) as typeof fetch

  assert.deepEqual(await runOp(IPC.maturaHint, ['mat-2019-1-1-1-1', 1]), ['namig 1'])
  assert.deepEqual(await runOp(IPC.maturaHint, ['mat-2019-1-1-1-1', 2]), ['namig 1', 'namig 2'])
  assert.deepEqual(await runOp(IPC.maturaHint, ['mat-2019-1-1-1-1', 1]), ['namig 1'], 'cached')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].images, 2, 'the task and its navodila go along')
  assert.match(calls[1].text, /Prejšnji namigi: \["namig 1"\]/)
  await assert.rejects(runOp(IPC.maturaHint, ['mat-2019-1-1-1-1', 4]), /Ni takega/)

  const essay = 'Besedilo eseja. '.repeat(30)
  const feedback = (await runOp(IPC.maturaFeedback, ['slo-2019-1-1-1-1', essay])) as WritingFeedback
  assert.equal(feedback.max, 50)
  assert.equal(feedback.points, 50, 'never more than the maximum')
  assert.equal(feedback.criteria[0].points, 20)
  await runOp(IPC.maturaFeedback, ['slo-2019-1-1-1-1', essay])
  assert.equal(calls.length, 3, 'the same text is assessed once')
  await assert.rejects(runOp(IPC.maturaFeedback, ['mat-2019-1-1-1-1', essay]), /pisne sestavke/)
  await assert.rejects(runOp(IPC.maturaFeedback, ['slo-2019-1-1-1-1', 'prekratko']), /prekratko/)
  setAssets(undefined)
})

test('GeoFind progress: answers counted per place, ids checked, forgettable', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.geoRecord, ['n123', false])
  const attempt = (await runOp(IPC.geoRecord, ['n123', true])) as { attempts: number; correct: number; last: boolean }
  assert.deepEqual([attempt.attempts, attempt.correct, attempt.last], [2, 1, true])
  await runOp(IPC.geoRecord, ['cSI', true])
  assert.deepEqual(Object.keys((await runOp(IPC.geoHistory, [])) as object).sort(), ['cSI', 'n123'])
  await assert.rejects(runOp(IPC.geoRecord, ['../x', true]), /ni bilo mogoče/)
  await assert.rejects(runOp(IPC.geoRecord, ['n1', 'yes']), /ni bilo mogoče/)
  await runOp(IPC.geoReset, [])
  assert.deepEqual(await runOp(IPC.geoHistory, []), {})
})

test('Brand progress: answers counted per question, ids checked, forgettable', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.brandRecord, ['logo:audi', false])
  const attempt = (await runOp(IPC.brandRecord, ['logo:audi', true])) as { attempts: number; correct: number; last: boolean }
  assert.deepEqual([attempt.attempts, attempt.correct, attempt.last], [2, 1, true])
  await runOp(IPC.brandRecord, ['car:audi:1', false])
  assert.deepEqual(Object.keys((await runOp(IPC.brandHistory, [])) as object).sort(), ['car:audi:1', 'logo:audi'])
  await assert.rejects(runOp(IPC.brandRecord, ['../x', true]), /ni bilo mogoče/)
  await assert.rejects(runOp(IPC.brandRecord, ['car:audi', true]), /ni bilo mogoče/)
  await runOp(IPC.brandReset, [])
  assert.deepEqual(await runOp(IPC.brandHistory, []), {})
})

test('Meso progress: answers counted per question, ids checked, forgettable', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.meatRecord, ['sl-en:cow:vrat', false])
  const attempt = (await runOp(IPC.meatRecord, ['sl-en:cow:vrat', true])) as { attempts: number; correct: number; last: boolean }
  assert.deepEqual([attempt.attempts, attempt.correct, attempt.last], [2, 1, true])
  await runOp(IPC.meatRecord, ['map:pig:trebuh', false])
  assert.deepEqual(Object.keys((await runOp(IPC.meatHistory, [])) as object).sort(), ['map:pig:trebuh', 'sl-en:cow:vrat'])
  await assert.rejects(runOp(IPC.meatRecord, ['../x', true]), /ni bilo mogoče/)
  await assert.rejects(runOp(IPC.meatRecord, ['sl-en:horse:vrat', true]), /ni bilo mogoče/)
  await runOp(IPC.meatReset, [])
  assert.deepEqual(await runOp(IPC.meatHistory, []), {})
})

test('Ptice and Rože keep their progress apart from Brand and each other', async () => {
  setDocs(memoryDocs())
  await runOp(IPC.birdRecord, ['car:turdus-merula:1', true])
  await runOp(IPC.flowerRecord, ['car:bellis-perennis:1', false])
  assert.deepEqual(Object.keys((await runOp(IPC.birdHistory, [])) as object), ['car:turdus-merula:1'])
  assert.deepEqual(Object.keys((await runOp(IPC.flowerHistory, [])) as object), ['car:bellis-perennis:1'])
  assert.deepEqual(await runOp(IPC.brandHistory, []), {})
  await runOp(IPC.birdReset, [])
  assert.deepEqual(await runOp(IPC.birdHistory, []), {})
  assert.equal(Object.keys((await runOp(IPC.flowerHistory, [])) as object).length, 1)
})
