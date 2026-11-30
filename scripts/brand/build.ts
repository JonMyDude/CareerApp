import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { BRAND_CATEGORIES, type BrandCategory, type BrandCredit, type BrandData } from '../../src/shared/brand.ts'

/**
 * Builds the Brand tab's images into src/renderer/src/brand/, run on this PC:
 *
 *   npm run brand:build                    (every category)
 *   npm run brand:build -- birds flowers   (just these; the others' files and credits stay)
 *
 * The app ships these files and never fetches an image itself — CLAUDE.md
 * allows it only its own cloud. Every file comes from Wikimedia Commons and is
 * kept only if Commons reports a free licence; the credits go to
 * attribution.json. Downloads are cached in the temp folder, so a rerun is
 * quick; delete it there for fresh files.
 *
 * Each category's list is scripts/brand/<category>.json, edited by hand:
 *   { id, name, logo?: "File:….svg", photos: [{ file: "File:….jpg", model }] }
 */

const CACHE = join(tmpdir(), 'career-app-brand')
const OUT = join(import.meta.dirname, '../../src/renderer/src/brand')
const API = 'https://commons.wikimedia.org/w/api.php'
const HEADERS = { 'user-agent': 'career-app-brand-build/1.0 (personal study app)' }
/** Fetched at one of Commons' own thumbnail steps (SVGs come rasterised), then fitted into `box`. */
const LOGO = { fetch: 330, box: 256 }
const PHOTO = { fetch: 960, box: 640 }
/** PD, CC0, CC BY, CC BY-SA. Not NC, ND, GFDL-only or "fair use". */
const FREE = /^(public domain|pd\b|cc0|cc[ -]by(-sa)?(?![ -]?n[cd]))/i

interface Source {
  id: string
  name: string
  logo?: string
  photos: { file: string; model: string }[]
}

interface Info {
  url: string
  page: string
  license: string
  author: string
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

async function get(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: HEADERS })
    if (response.ok) return response
    if (attempt === 6 || (response.status !== 429 && response.status < 500)) {
      throw new Error(`${response.status} ${url}`)
    }
    await sleep(3000 * attempt)
  }
}

const plain = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

/** Commons' answer for each file, 50 at a time: a thumbnail `width` wide if free, or why not. */
async function lookup(titles: string[], width: number): Promise<Map<string, Info | string>> {
  const found = new Map<string, Info | string>()
  for (let at = 0; at < titles.length; at += 50) {
    const batch = titles.slice(at, at + 50)
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      redirects: '1',
      prop: 'imageinfo',
      iiprop: 'url|extmetadata',
      iiurlwidth: String(width),
      iiextmetadatafilter: 'LicenseShortName|Artist|Credit',
      titles: batch.join('|')
    })
    const data = (await (await get(`${API}?${params}`)).json()) as {
      query: {
        normalized?: { from: string; to: string }[]
        redirects?: { from: string; to: string }[]
        pages: {
          title: string
          imageinfo?: {
            thumburl?: string
            url: string
            descriptionurl: string
            extmetadata?: Record<string, { value: string }>
          }[]
        }[]
      }
    }
    const renamed = new Map<string, string>()
    for (const { from, to } of [...(data.query.normalized ?? []), ...(data.query.redirects ?? [])]) {
      renamed.set(from, to)
    }
    const pages = new Map(data.query.pages.map((page) => [page.title, page]))
    for (const title of batch) {
      let name = title
      while (renamed.has(name)) name = renamed.get(name)!
      const info = pages.get(name)?.imageinfo?.[0]
      if (!info) {
        found.set(title, 'not on Commons')
        continue
      }
      const meta = info.extmetadata ?? {}
      const license = plain(meta.LicenseShortName?.value ?? '')
      if (!FREE.test(license)) {
        found.set(title, `not free (${license || 'no licence'})`)
        continue
      }
      found.set(title, {
        url: info.thumburl ?? info.url,
        page: info.descriptionurl,
        license,
        author: plain(meta.Artist?.value ?? meta.Credit?.value ?? '') || 'unknown'
      })
    }
  }
  return found
}

async function download(url: string): Promise<Buffer> {
  mkdirSync(CACHE, { recursive: true })
  const file = join(CACHE, createHash('sha1').update(url).digest('hex'))
  if (existsSync(file)) return readFileSync(file)
  await sleep(500)
  const data = Buffer.from(await (await get(url)).arrayBuffer())
  writeFileSync(file, data)
  return data
}

/** Fitted into a `box` square (never enlarged), as WebP. Logos keep their transparency. */
async function webp(data: Buffer, box: number): Promise<Buffer> {
  const image = await loadImage(data)
  const scale = Math.min(1, box / image.width, box / image.height)
  const canvas = createCanvas(Math.round(image.width * scale), Math.round(image.height * scale))
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.encode('webp', 75)
}

const asked = process.argv.slice(2)
const unknown = asked.filter((name) => !(BRAND_CATEGORIES as readonly string[]).includes(name))
if (unknown.length > 0) {
  throw new Error(`Not a category: ${unknown.join(', ')}. Categories: ${BRAND_CATEGORIES.join(', ')}`)
}
const categories = asked.length > 0 ? (asked as BrandCategory[]) : [...BRAND_CATEGORIES]

// The credits of the categories not rebuilt now are kept as they are.
const ATTRIBUTION = join(OUT, 'attribution.json')
const credits: BrandCredit[] = (
  existsSync(ATTRIBUTION) ? (JSON.parse(readFileSync(ATTRIBUTION, 'utf8')) as BrandCredit[]) : []
).filter((credit) => !categories.some((category) => credit.file.startsWith(`${category}/`)))

for (const category of categories) {
  const sources = JSON.parse(readFileSync(join(import.meta.dirname, `${category}.json`), 'utf8')) as Source[]
  const logos = await lookup(sources.flatMap((brand) => (brand.logo ? [brand.logo] : [])), LOGO.fetch)
  const photos = await lookup(sources.flatMap((brand) => brand.photos.map((photo) => photo.file)), PHOTO.fetch)

  const dir = join(OUT, category)
  // Emptied rather than removed: Windows won't delete a folder something has open.
  mkdirSync(dir, { recursive: true })
  for (const file of readdirSync(dir)) rmSync(join(dir, file))
  const skipped: string[] = []
  const data: BrandData = { brands: [] }

  /** Writes one file if it is free and downloads; true if it did. */
  async function keep(title: string, info: Info | string | undefined, name: string, box: number): Promise<boolean> {
    if (typeof info !== 'object') {
      skipped.push(`${title}: ${info ?? 'not looked up'}`)
      return false
    }
    try {
      writeFileSync(join(dir, name), await webp(await download(info.url), box))
    } catch (error) {
      skipped.push(`${title}: ${(error as Error).message}`)
      return false
    }
    credits.push({ file: `${category}/${name}`, source: info.page, author: info.author, license: info.license })
    return true
  }

  for (const source of sources) {
    const brand: BrandData['brands'][number] = { id: source.id, name: source.name, photos: [] }
    if (source.logo && (await keep(source.logo, logos.get(source.logo), `${source.id}-logo.webp`, LOGO.box))) {
      brand.logo = `${source.id}-logo.webp`
    }
    for (const [n, photo] of source.photos.entries()) {
      const name = `${source.id}-${n + 1}.webp`
      if (await keep(photo.file, photos.get(photo.file), name, PHOTO.box)) {
        brand.photos.push({ src: name, model: photo.model })
      }
    }
    if (brand.logo || brand.photos.length > 0) data.brands.push(brand)
    else skipped.push(`${source.name}: nothing free, left out`)
  }

  writeFileSync(join(OUT, `${category}.json`), JSON.stringify(data, null, 1) + '\n')
  const logoCount = data.brands.filter((brand) => brand.logo).length
  const photoCount = data.brands.reduce((sum, brand) => sum + brand.photos.length, 0)
  console.log(`${category}: ${data.brands.length} brands, ${logoCount} logos, ${photoCount} photos`)
  for (const line of skipped) console.log(`  skipped ${line}`)
}

credits.sort((a, b) => a.file.localeCompare(b.file))
writeFileSync(ATTRIBUTION, JSON.stringify(credits, null, 1) + '\n')
console.log(`attribution.json: ${credits.length} credits`)
