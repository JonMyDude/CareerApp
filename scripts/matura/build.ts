import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { createCanvas, type Canvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { MaturaCatalog, MaturaTask } from '../../src/shared/matura.ts'
import { DATA_DIR, PDF_DIR, SUBJECT_PAGES, type ManifestEntry, type Subject } from './fetch.ts'
import {
  contextPages,
  coverPoints,
  examMinutes,
  linesOf,
  segmentEssays,
  segmentNaloge,
  segmentNavodila,
  segmentPola,
  transcriptsOf,
  type Block,
  type PageText,
  type Region
} from './segment.ts'

/**
 * Turns the downloaded papers into what the app shows: one WebP per task region,
 * one per solution region, and matura-data/out/catalog.json. Also writes
 * matura-data/review.html, a contact sheet for checking the cuts.
 *
 *   node scripts/matura/build.ts [mat] [slo] [ang]     (default: all downloaded)
 *
 * Images are named by a hash of what they show, so a rerun only renders what
 * changed. Fix a bad cut in scripts/matura/overrides.json.
 */

const OUT_DIR = join(DATA_DIR, 'out')
const OVERRIDES = join(import.meta.dirname, 'overrides.json')

/** 144 dpi: sharp on a phone and a laptop, a few dozen KB per task. */
const SCALE = 2
/** The page margins, in PDF units: never printed on, so never cropped in. */
const MARGIN = 40
/** Bump to re-render every image after a change to the drawing code. */
const RENDER_VERSION = 2

const pdfjsRoot = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))

interface Pdf {
  file: string
  pages: PageText[]
  render: (page: number) => Promise<Canvas>
}

/**
 * How a page is turned to read it: the angle most of its text runs at. Some
 * navodila print a landscape table sideways on a portrait page, others carry
 * a /Rotate flag that would show their landscape table sideways; both read
 * upright at their text's angle. A page without text keeps its own rotation.
 */
function readingRotation(items: { str: string; transform: number[] }[], fallback: number): number {
  const weight = new Map<number, number>()
  for (const item of items) {
    if (!item.str.trim()) continue
    const angle =
      (Math.round(Math.atan2(item.transform[1], item.transform[0]) / (Math.PI / 2)) * 90 + 360) %
      360
    weight.set(angle, (weight.get(angle) ?? 0) + item.str.length)
  }
  return [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback
}

/**
 * A few 2004 papers embed a font whose codes are shifted down by 29:
 * "3RNOLFQD" is "Poklicna", a space comes out as \u0003. Real text never holds
 * control characters, so they give such an item away.
 */
const unshift = (text: string): string =>
  /[\u0001-\u001f]/.test(text)
    ? String.fromCharCode(...[...text].map((char) => char.charCodeAt(0) + 29))
    : text

export async function openPdf(file: string): Promise<Pdf> {
  const doc = await getDocument({
    data: new Uint8Array(readFileSync(join(PDF_DIR, file))),
    standardFontDataUrl: join(pdfjsRoot, 'standard_fonts') + '/',
    cMapUrl: join(pdfjsRoot, 'cmaps') + '/',
    wasmUrl: join(pdfjsRoot, 'wasm') + '/',
    verbosity: 0
  }).promise
  const pages: PageText[] = []
  const rotations: number[] = []
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number)
    const items = (await page.getTextContent()).items.flatMap((item) =>
      'str' in item ? [item] : []
    )
    const rotation = readingRotation(items, page.rotate)
    // Text positions as the page is read: x to the right, y up from its bottom edge.
    const viewport = page.getViewport({ scale: 1, rotation })
    rotations.push(rotation)
    pages.push({
      width: viewport.width,
      height: viewport.height,
      items: items.map((item) => {
        const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
        return { str: unshift(item.str), x, y: viewport.height - y, h: item.height, w: item.width }
      })
    })
  }
  return {
    file,
    pages,
    render: async (number) => {
      const page = await doc.getPage(number)
      const viewport = page.getViewport({ scale: SCALE, rotation: rotations[number - 1] })
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
      const context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas: canvas as never, canvasContext: context as never, viewport })
        .promise
      return canvas
    }
  }
}

/**
 * Cuts a region out of a rendered page, then drops the blank answer space:
 * blank rows at either end go, and a blank stretch inside is shortened.
 * Returns null when nothing is printed there at all.
 */
function cut(page: Canvas, region: Region): Canvas | null {
  const pageHeight = page.height / SCALE
  const x = Math.round(MARGIN * SCALE)
  const y = Math.max(0, Math.round((pageHeight - region.top) * SCALE))
  const width = page.width - 2 * x
  const height = Math.min(page.height, Math.round((pageHeight - region.bottom) * SCALE)) - y
  if (height <= 0) return null

  const { data } = page.getContext('2d').getImageData(x, y, width, height)
  const inked: boolean[] = []
  for (let row = 0; row < height; row++) {
    let ink = false
    for (let col = 0; col < width && !ink; col++) {
      const i = (row * width + col) * 4
      ink = data[i] + data[i + 1] + data[i + 2] < 3 * 225
    }
    inked.push(ink)
  }
  // A stray dot or a page rule is not content.
  if (inked.filter(Boolean).length < 8) return null
  const first = inked.indexOf(true)
  const last = inked.lastIndexOf(true)

  // Bands of printed rows, with blank gaps longer than MAX_GAP shortened to MAX_GAP.
  const MAX_GAP = 36
  const PAD = 10
  const bands: { from: number; to: number }[] = []
  let gap = 0
  for (let row = first; row <= last; row++) {
    if (inked[row]) gap = 0
    else if (++gap > MAX_GAP) continue
    const band = bands[bands.length - 1]
    if (band && band.to === row) band.to = row + 1
    else bands.push({ from: row, to: row + 1 })
  }
  const outHeight = bands.reduce((sum, band) => sum + band.to - band.from, 0) + 2 * PAD
  const out = createCanvas(width, outHeight)
  const context = out.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, outHeight)
  let at = PAD
  for (const band of bands) {
    const rows = band.to - band.from
    context.drawImage(page, x, y + band.from, width, rows, 0, at, width, rows)
    at += rows
  }
  return out
}

interface Job {
  pdf: Pdf
  region: Region
  /** Path under OUT_DIR, set once rendered (or found on disk). */
  path?: string
}

/** Renders every job, one page render per page, skipping images already on disk. */
async function renderJobs(jobs: Job[], dir: string): Promise<void> {
  const byPage = new Map<string, Job[]>()
  for (const job of jobs) {
    const name = createHash('sha1')
      .update(JSON.stringify([job.pdf.file, job.region, SCALE, MARGIN, RENDER_VERSION]))
      .digest('hex')
      .slice(0, 16)
    job.path = `img/${dir}/${name}.webp`
    if (existsSync(join(OUT_DIR, job.path))) continue
    const key = `${job.pdf.file}#${job.region.page}`
    byPage.set(key, [...(byPage.get(key) ?? []), job])
  }
  for (const pageJobs of byPage.values()) {
    const page = await pageJobs[0].pdf.render(pageJobs[0].region.page)
    for (const job of pageJobs) {
      const image = cut(page, job.region)
      if (!image) {
        job.path = undefined
        continue
      }
      mkdirSync(join(OUT_DIR, 'img', dir), { recursive: true })
      writeFileSync(join(OUT_DIR, job.path!), await image.encode('webp', 82))
    }
  }
}

interface Override {
  skip?: boolean
  points?: number
  /** The navodila block to use, when the navodila number the task differently. */
  rubric?: number
  regions?: Region[]
  solution?: Region[]
  /** Why; ignored. */
  note?: string
}

const overrides: Record<string, Override> = existsSync(OVERRIDES)
  ? (JSON.parse(readFileSync(OVERRIDES, 'utf8')) as Record<string, Override>)
  : {}

const warnings: string[] = []

interface Sitting {
  subject: Subject
  year: number
  rok: number
  docs: Map<string, ManifestEntry>
}

/** A task before its images exist. */
interface Draft {
  task: Omit<MaturaTask, 'images' | 'context' | 'solution'>
  images: Job[]
  context: Job[]
  solution: Job[]
}

const sumPoints = (blocks: Block[]): number | null =>
  blocks.every((block) => block.points !== null) && blocks.length > 0
    ? blocks.reduce((sum, block) => sum + (block.points ?? 0), 0)
    : null

/**
 * Matematika, Računalništvo and Slovenščina IP1: tasks numbered at the margin of pola 1, a
 * rubric per task in the navodila (Slovenščina's under "IZPITNA POLA 1", so
 * its part 1). Context is what comes before the first task: the maths formula
 * sheet, or the reading text, which early Slovenščina papers printed separately.
 */
async function draftNumbered(sitting: Sitting): Promise<Draft[]> {
  const { subject } = sitting
  const polaDoc = sitting.docs.get('pola1')
  const navodilaDoc = sitting.docs.get('navodila')
  if (!polaDoc || !navodilaDoc) {
    warnings.push(`${subject} ${sitting.year}-${sitting.rok}: missing pola or navodila`)
    return []
  }
  const pola = await openPdf(polaDoc.file)
  const navodila = await openPdf(navodilaDoc.file)
  const prilogaDoc = sitting.docs.get('priloga1')
  const priloga = prilogaDoc ? await openPdf(prilogaDoc.file) : null
  // Računalništvo is laid out like maths: two parts, numbered from 1 in each.
  const tasks = segmentPola(pola.pages, subject === 'mat' || subject === 'rac')
  const rubric = segmentNavodila(navodila.pages)
  const minutes = examMinutes(pola.pages)
  const context = priloga
    ? contextPages(priloga.pages, priloga.pages.length + 1, 1).map((region) => ({
        pdf: priloga,
        region
      }))
    : contextPages(pola.pages, tasks[0]?.regions[0]?.page ?? 1).map((region) => ({
        pdf: pola,
        region
      }))
  if (tasks.length === 0) warnings.push(`${subject} ${sitting.year}-${sitting.rok}: no tasks found`)
  // Računalništvo has nothing before its first task.
  if (context.length === 0 && subject !== 'rac')
    warnings.push(
      `${subject} ${sitting.year}-${sitting.rok}: no ${subject === 'mat' ? 'formula sheet' : 'reading text'} found`
    )

  const essays = subject === 'slo' ? await draftEssays(sitting, 'pola2', navodila) : []
  const drafts = tasks.map((block): Draft => {
    const id = `${subject}-${sitting.year}-${sitting.rok}-1-${block.part}-${block.number}`
    const number = overrides[id]?.rubric ?? block.number
    const solution = rubric.filter(
      (candidate) => candidate.part === block.part && candidate.number === number
    )
    const fromNavodila = sumPoints(solution)
    if (solution.length === 0) warnings.push(`${id}: no rubric found`)
    if (fromNavodila !== null && block.points !== null && fromNavodila !== block.points) {
      warnings.push(`${id}: pola says ${block.points} points, navodila ${fromNavodila}`)
    }
    const points = fromNavodila ?? block.points
    if (points === null) warnings.push(`${id}: points unknown`)
    return {
      task: {
        id,
        subject,
        year: sitting.year,
        rok: sitting.rok,
        pola: 1,
        part: block.part,
        number: block.number,
        kind: 'task',
        points: points ?? 0,
        minutes
      },
      images: block.regions.map((region) => ({ pdf: pola, region })),
      context,
      solution: solution.flatMap((candidate) =>
        candidate.regions.map((region) => ({ pdf: navodila, region }))
      )
    }
  })
  return [...drafts, ...essays]
}

const ESSAY_TITLES = {
  slo: ['Vodena interpretacija', 'Samostojna interpretacija'],
  ang: ['Krajši pisni sestavek', 'Daljši pisni sestavek']
} as const

/**
 * The essay pola (Slovenščina IP2, Angleščina's last): each prompt is a task
 * of its own for the essay menu, its solution the navodila's criteria for it.
 */
async function draftEssays(sitting: Sitting, role: string, navodila: Pdf): Promise<Draft[]> {
  const subject = sitting.subject as 'slo' | 'ang'
  const doc = sitting.docs.get(role)
  if (!doc) return []
  const polaNumber = Number(role.slice(4))
  const pola = await openPdf(doc.file)
  const prompts = segmentEssays(pola.pages)
  const criteria = segmentEssays(navodila.pages, polaNumber)
  // "60 minut (20 + 40)": Angleščina's two parts each have their own time; an
  // unreadable cover is left to the usual time of that part (see main).
  const split = /(\d+)\s*\+\s*(\d+)\s*\)/.exec(
    linesOf(pola.pages.slice(0, 1))
      .map((line) => line.text)
      .join(' ')
  )
  if (prompts.length === 0)
    warnings.push(`${subject} ${sitting.year}-${sitting.rok} ${role}: no essay prompts found`)
  return prompts.map((block) => {
    const id = `${subject}-${sitting.year}-${sitting.rok}-${polaNumber}-1-${block.number}`
    const solution = criteria.filter((candidate) => candidate.number === block.number)
    if (solution.length === 0) warnings.push(`${id}: no criteria found`)
    // Slovenščina's two prompts are alternatives, each worth the whole pola: 30 on
    // every cover that has text (the criteria's own numbers are per criterion).
    const points =
      subject === 'slo'
        ? (coverPoints(pola.pages) ?? 30)
        : (block.points ?? solution[0]?.points ?? null)
    if (points === null) warnings.push(`${id}: points unknown`)
    return {
      task: {
        id,
        subject,
        year: sitting.year,
        rok: sitting.rok,
        pola: polaNumber,
        part: 1,
        number: block.number,
        kind: 'essay',
        title: ESSAY_TITLES[subject][block.number - 1],
        points: points ?? 0,
        minutes: split ? Number(split[block.number]) : examMinutes(pola.pages)
      },
      images: block.regions.map((region) => ({ pdf: pola, region })),
      context: [],
      solution: solution.flatMap((candidate) =>
        candidate.regions.map((region) => ({ pdf: navodila, region }))
      )
    }
  })
}

/**
 * Angleščina: pola 1 is reading (and, until 2010, a language part B); since
 * 2024 pola 2 is listening; the last pola is always writing, which goes to the
 * essay menu. Tasks run "N. naloga" to the next; the navodila hold every pola's
 * answers, and the listening transcripts at the end.
 */
async function draftAng(sitting: Sitting): Promise<Draft[]> {
  const navodilaDoc = sitting.docs.get('navodila')
  const roles = ['pola1', 'pola2', 'pola3'].filter((role) => sitting.docs.has(role))
  if (!navodilaDoc || roles.length === 0) {
    warnings.push(`ang ${sitting.year}-${sitting.rok}: missing pola or navodila`)
    return []
  }
  const navodila = await openPdf(navodilaDoc.file)
  const rubric = segmentNaloge(navodila.pages, 0)
  const transcripts = transcriptsOf(navodila.pages)
  const drafts: Draft[] = []
  // The writing pola (the last) is left for the essay menu.
  for (const role of roles.slice(0, -1)) {
    const polaNumber = Number(role.slice(4))
    const pola = await openPdf(sitting.docs.get(role)!.file)
    const kind = polaNumber === 1 ? 'task' : 'listening'
    const minutes = examMinutes(pola.pages)
    const tasks = segmentNaloge(pola.pages, polaNumber)
    if (tasks.length === 0)
      warnings.push(`ang ${sitting.year}-${sitting.rok} ${role}: no tasks found`)
    for (const block of tasks) {
      const id = `ang-${sitting.year}-${sitting.rok}-${polaNumber}-${block.part}-${block.number}`
      const number = overrides[id]?.rubric ?? block.number
      const solution = rubric.filter(
        (candidate) =>
          candidate.pola === polaNumber &&
          candidate.part === block.part &&
          candidate.number === number
      )
      if (solution.length === 0) warnings.push(`${id}: no rubric found`)
      const points = sumPoints(solution)
      if (points === null) warnings.push(`${id}: points unknown`)
      const transcript = kind === 'listening' ? transcripts.get(block.number) : undefined
      if (kind === 'listening' && !transcript) warnings.push(`${id}: no transcript found`)
      drafts.push({
        task: {
          id,
          subject: 'ang',
          year: sitting.year,
          rok: sitting.rok,
          pola: polaNumber,
          part: block.part,
          number: block.number,
          kind,
          points: points ?? 0,
          minutes,
          ...(transcript ? { transcript } : {})
        },
        images: block.regions.map((region) => ({ pdf: pola, region })),
        context: [],
        solution: solution.flatMap((candidate) =>
          candidate.regions.map((region) => ({ pdf: navodila, region }))
        )
      })
    }
  }
  return [...drafts, ...(await draftEssays(sitting, roles[roles.length - 1], navodila))]
}

const DRAFTERS: Partial<Record<Subject, (sitting: Sitting) => Promise<Draft[]>>> = {
  mat: draftNumbered,
  slo: draftNumbered,
  ang: draftAng,
  rac: draftNumbered
}

/** Applies overrides.json: skip a task, fix its points, or replace a region list. */
function applyOverride(draft: Draft): Draft | null {
  const override = overrides[draft.task.id]
  if (!override) return draft
  if (override.skip) return null
  const pdfOf = (jobs: Job[]): Pdf | undefined => jobs[0]?.pdf
  return {
    task: { ...draft.task, points: override.points ?? draft.task.points },
    images:
      override.regions && pdfOf(draft.images)
        ? override.regions.map((region) => ({ pdf: pdfOf(draft.images)!, region }))
        : draft.images,
    context: draft.context,
    solution:
      override.solution && pdfOf(draft.solution)
        ? override.solution.map((region) => ({ pdf: pdfOf(draft.solution)!, region }))
        : draft.solution
  }
}

function writeReview(tasks: MaturaTask[]): void {
  const escape = (text: string): string =>
    text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
  const images = (paths: string[]): string =>
    paths.map((path) => `<img loading="lazy" src="out/${path}">`).join('') ||
    '<p class="missing">—</p>'
  let sitting = ''
  const rows = tasks.map((task) => {
    const key = `${task.subject} ${task.year}-${task.rok}`
    const heading = key !== sitting ? `<h2 id="${escape(key)}">${escape(key)}</h2>` : ''
    sitting = key
    return `${heading}<section><h3>${escape(task.id)} · ${task.points} točk · ${task.kind}</h3><div class="pair"><div>${images(task.images)}</div><div>${images(task.solution)}</div></div></section>`
  })
  const html = `<!doctype html><meta charset="utf-8"><title>Matura review</title>
<style>body{font:14px system-ui;margin:24px;background:#eee}section{background:#fff;margin:12px 0;padding:8px 12px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}img{width:100%;display:block;border-bottom:1px dashed #ccc}
.missing{color:#c00}h3{margin:4px 0;font-size:13px}ul{background:#fff3cd;padding:12px 28px}</style>
<h1>Matura review — ${tasks.length} tasks</h1>
<ul>${warnings.map((warning) => `<li>${escape(warning)}</li>`).join('') || '<li>No warnings.</li>'}</ul>
${rows.join('\n')}`
  writeFileSync(join(DATA_DIR, 'review.html'), html)
}

/** Deletes images no task refers to any more, e.g. after a cut was fixed. */
function removeStale(keep: Set<string>, subjects: Subject[]): number {
  let removed = 0
  for (const subject of subjects) {
    const root = join(OUT_DIR, 'img', subject)
    if (!existsSync(root)) continue
    for (const sittingDir of readdirSync(root)) {
      for (const file of readdirSync(join(root, sittingDir))) {
        const path = `img/${subject}/${sittingDir}/${file}`
        if (keep.has(path)) continue
        rmSync(join(OUT_DIR, path))
        removed++
      }
    }
  }
  return removed
}

async function main(): Promise<void> {
  const manifest = JSON.parse(
    readFileSync(join(PDF_DIR, 'manifest.json'), 'utf8')
  ) as ManifestEntry[]
  const wanted = process.argv.slice(2).filter((arg): arg is Subject => arg in SUBJECT_PAGES)
  const subjects = (
    wanted.length > 0 ? wanted : [...new Set(manifest.map((entry) => entry.subject))]
  ).filter((subject) => DRAFTERS[subject])

  const sittings = new Map<string, Sitting>()
  for (const entry of manifest) {
    if (!subjects.includes(entry.subject) || !existsSync(join(PDF_DIR, entry.file))) continue
    const key = `${entry.subject}-${entry.year}-${entry.rok}`
    const sitting = sittings.get(key) ?? {
      subject: entry.subject,
      year: entry.year,
      rok: entry.rok,
      docs: new Map()
    }
    sitting.docs.set(entry.role, entry)
    sittings.set(key, sitting)
  }

  const built: MaturaTask[] = []
  for (const sitting of [...sittings.values()].sort((a, b) => b.year - a.year || a.rok - b.rok)) {
    const drafts = (await DRAFTERS[sitting.subject]!(sitting))
      .map(applyOverride)
      .filter((draft): draft is Draft => draft !== null)
    const dir = `${sitting.subject}/${sitting.year}-${sitting.rok}`
    const jobs = drafts.flatMap((draft) => [...draft.images, ...draft.context, ...draft.solution])
    await renderJobs(jobs, dir)
    const paths = (list: Job[]): string[] => list.flatMap((job) => (job.path ? [job.path] : []))
    for (const draft of drafts) {
      const task: MaturaTask = {
        ...draft.task,
        images: paths(draft.images),
        context: paths(draft.context),
        solution: paths(draft.solution)
      }
      if (task.images.length === 0) warnings.push(`${task.id}: nothing printed in its region`)
      built.push(task)
    }
    console.log(`[build] ${dir}: ${drafts.length} tasks`)
  }

  // A cover the time couldn't be read from gets the usual time of the same pola
  // kind (an essay part has its own: Angleščina's A and B).
  const slot = (task: MaturaTask): string =>
    `${task.subject} ${task.kind} ${task.kind === 'essay' ? task.number : ''}`
  const counts = new Map<string, Map<number, number>>()
  for (const task of built) {
    if (!task.minutes) continue
    const own = counts.get(slot(task)) ?? new Map<number, number>()
    own.set(task.minutes, (own.get(task.minutes) ?? 0) + 1)
    counts.set(slot(task), own)
  }
  for (const task of built) {
    if (task.minutes === null)
      task.minutes = [...(counts.get(slot(task)) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  }

  // Merged with subjects built earlier, so `build mat` then `build slo` keeps both.
  const catalogPath = join(OUT_DIR, 'catalog.json')
  const previous = existsSync(catalogPath)
    ? (JSON.parse(readFileSync(catalogPath, 'utf8')) as MaturaCatalog).tasks
    : []
  const tasks = [
    ...previous.filter((task) => !subjects.includes(task.subject as Subject)),
    ...built
  ]
  mkdirSync(OUT_DIR, { recursive: true })
  const catalog: MaturaCatalog = { generatedAt: new Date().toISOString(), tasks }
  writeFileSync(catalogPath, JSON.stringify(catalog))

  const keep = new Set(tasks.flatMap((task) => [...task.images, ...task.context, ...task.solution]))
  const removed = removeStale(keep, subjects)
  writeReview(tasks)
  console.log(
    `[build] ${built.length} tasks (${subjects.join(', ')}), ${tasks.length} in the catalog, ${removed} stale images removed, ${warnings.length} warnings — see matura-data/review.html`
  )
}

if (import.meta.main) await main()
