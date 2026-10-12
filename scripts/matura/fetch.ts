import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * Downloads the poklicna matura papers and marking schemes from ric.si into
 * matura-data/pdf/, once, on this PC. The app itself never talks to ric.si —
 * CLAUDE.md allows it only its own cloud.
 *
 *   node scripts/matura/fetch.ts [mat] [slo] [ang]     (default: all three)
 *
 * Resumable: a file already on disk is skipped. One request at a time, with a
 * pause, so the server isn't hammered.
 */

const BASE = 'https://www.ric.si'

export const SUBJECT_PAGES = {
  slo: '/poklicna-matura/predmeti/prvi-predmet/slovenscina/',
  mat: '/poklicna-matura/predmeti/tretji-predmet/matematika/',
  ang: '/poklicna-matura/predmeti/tretji-predmet/anglescina/',
  rac: '/poklicna-matura/predmeti/drugi-predmet/racunalnistvo/'
} as const

export type Subject = keyof typeof SUBJECT_PAGES

const ROKI: Record<string, number> = { spomladanski: 1, jesenski: 2, zimski: 3 }

export const DATA_DIR = join(import.meta.dirname, '../../matura-data')
export const PDF_DIR = join(DATA_DIR, 'pdf')

export interface ManifestEntry {
  subject: Subject
  year: number
  /** 1 spomladanski, 2 jesenski, 3 zimski. */
  rok: number
  /** pola1…pola3, priloga1 or navodila. */
  role: string
  /** Relative to PDF_DIR. */
  file: string
  url: string
}

/** What a link in a sitting is, from its text; null for translations, forms and anything else. */
export function roleOf(text: string): string | null {
  if (/različica|obrazec/i.test(text)) return null
  if (/^navodila za ocenjevanje$/i.test(text)) return 'navodila'
  const priloga = /^priloga k IP ?(\d)$/i.exec(text)
  if (priloga) return `priloga${priloga[1]}`
  const pola = /^izpitna pola(?: (\d))?$/i.exec(text)
  if (pola) return `pola${pola[1] ?? 1}`
  return null
}

const clean = (html: string): string =>
  html
    .replace(/<span class="visually-hidden">[\s\S]*?<\/span>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&ndash;/g, '–')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Every Slovenian-language document of every sitting on one subject page. */
export function parseSubjectPage(subject: Subject, html: string): ManifestEntry[] {
  const entries: ManifestEntry[] = []
  for (const item of html.split('<li class="exam-item').slice(1)) {
    const name = /<div class="exam-name">\s*<span>([^<]+)<\/span>/.exec(item)?.[1] ?? ''
    // Usually "spomladanski izpitni rok 2025"; a few early ones lack "izpitni".
    const sitting = /(spomladanski|jesenski|zimski)(?: izpitni)? rok (\d{4})/i.exec(name)
    if (!sitting) {
      console.warn(`[fetch] ${subject}: skipped a sitting named "${name}"`)
      continue
    }
    const year = Number(sitting[2])
    const rok = ROKI[sitting[1].toLowerCase()]
    const seen = new Set<string>()
    for (const link of item.matchAll(/<a [^>]*href="(\/mma\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const role = roleOf(clean(link[2]))
      if (!role) continue
      // A sitting that lists the same paper twice keeps the first.
      if (seen.has(role)) {
        console.warn(`[fetch] ${subject} ${year}-${rok}: second "${role}" ignored`)
        continue
      }
      seen.add(role)
      entries.push({
        subject,
        year,
        rok,
        role,
        file: `${subject}/${year}-${rok}/${role}.pdf`,
        url: BASE + link[1].replace(/&amp;/g, '&')
      })
    }
  }
  return entries
}

async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url, {
    headers: { 'user-agent': 'career-app matura fetch (personal study)' }
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('not a PDF')
  return bytes
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function main(): Promise<void> {
  const wanted = process.argv.slice(2).filter((arg): arg is Subject => arg in SUBJECT_PAGES)
  const subjects = wanted.length > 0 ? wanted : (Object.keys(SUBJECT_PAGES) as Subject[])

  const manifest: ManifestEntry[] = []
  for (const subject of subjects) {
    const page = await fetch(BASE + SUBJECT_PAGES[subject])
    manifest.push(...parseSubjectPage(subject, await page.text()))
  }

  let fetched = 0
  let failed = 0
  for (const entry of manifest) {
    const target = join(PDF_DIR, entry.file)
    if (existsSync(target)) continue
    try {
      const bytes = await download(entry.url)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, bytes)
      fetched++
      console.log(`[fetch] ${entry.file} (${Math.round(bytes.length / 1024)} KB)`)
    } catch (error) {
      failed++
      console.error(`[fetch] ${entry.file} failed: ${(error as Error).message} — ${entry.url}`)
    }
    await pause(400)
  }

  // Merged with any other subjects fetched earlier, so `fetch mat` then `fetch slo` keeps both.
  const manifestPath = join(PDF_DIR, 'manifest.json')
  const previous: ManifestEntry[] = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as ManifestEntry[])
    : []
  const merged = [...previous.filter((entry) => !subjects.includes(entry.subject)), ...manifest]
  mkdirSync(PDF_DIR, { recursive: true })
  writeFileSync(manifestPath, JSON.stringify(merged, null, 2))
  console.log(
    `[fetch] ${manifest.length} documents listed, ${fetched} downloaded, ${failed} failed.`
  )
}

if (import.meta.main) await main()
