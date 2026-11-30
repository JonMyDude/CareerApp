import type { GeoAttempt } from './geo'

/**
 * Brand: name the brand from its logo or a photo of one of its products. The
 * data (scripts/brand/build.ts) and the rules of a round, pure and shared by
 * the cloud and the renderer. Rounds are picked with GeoFind's `pickTargets`.
 */

/** One data file each in src/renderer/src/brand/. Cars are the Brand tab's; birds and flowers have tabs of their own. */
export const BRAND_CATEGORIES = ['cars', 'birds', 'flowers'] as const
export type BrandCategory = (typeof BRAND_CATEGORIES)[number]
export const BRAND_CATEGORY_LABELS: Record<BrandCategory, string> = { cars: 'Avtomobili', birds: 'Ptice', flowers: 'Rože' }

/**
 * "Samo znane": the species anyone should know, wherever they're from — by id
 * in <category>.json. A category without a list has no such switch.
 */
export const BRAND_ESSENTIAL: Partial<Record<BrandCategory, string[]>> = {
  birds: [
    'turdus-merula', 'parus-major', 'cyanistes-caeruleus', 'erithacus-rubecula', 'passer-domesticus', 'pica-pica',
    'corvus-cornix', 'sturnus-vulgaris', 'hirundo-rustica', 'dendrocopos-major', 'ardea-cinerea', 'ciconia-ciconia',
    'anas-platyrhynchos', 'cygnus-olor', 'cuculus-canorus', 'strix-aluco', 'alcedo-atthis', 'larus-michahellis'
  ],
  flowers: [
    'galanthus-nivalis', 'crocus-vernus', 'primula-vulgaris', 'taraxacum-officinale', 'bellis-perennis',
    'leucanthemum-vulgare', 'papaver-rhoeas', 'centaurea-cyanus', 'convallaria-majalis', 'viola-odorata',
    'trifolium-pratense', 'leontopodium-alpinum', 'helianthus-annuus', 'matricaria-chamomilla',
    'lavandula-angustifolia', 'rosa-canina', 'calendula-officinalis'
  ]
}

/** The category's data, cut to its known species when `essential` is on (and it has a list). */
export function essentialOnly(data: BrandData, category: BrandCategory, essential: boolean): BrandData {
  const ids = BRAND_ESSENTIAL[category]
  return essential && ids ? { brands: data.brands.filter((brand) => ids.includes(brand.id)) } : data
}

/** "logo": a logo; "car": a photo of the product. */
export type BrandQuestion = 'logo' | 'car'
export const BRAND_QUESTION_LABELS: Record<BrandQuestion, string> = { logo: 'Logo', car: 'Avto' }

/** src/renderer/src/brand/<category>.json, written by the build. Files are in <category>/. */
export interface BrandData {
  brands: { id: string; name: string; logo?: string; photos: { src: string; model: string }[] }[]
}

/** One line of attribution.json. */
export interface BrandCredit {
  /** "cars/audi-logo.webp" */
  file: string
  /** Its Commons page. */
  source: string
  author: string
  license: string
}

/** One question: the image, and the brand it belongs to. */
export interface BrandTarget {
  /** The history key: "logo:audi" or "car:audi:1". */
  id: string
  name: string
  /** The file name inside the category's folder. */
  image: string
  model?: string
  /** Four brand names, the right one among them, in the order shown. */
  options: string[]
}

/** Same record as GeoFind's, per question id. */
export type BrandHistory = Record<string, GeoAttempt>

export const BRAND_ID = /^(?:logo:[a-z0-9-]{1,40}|car:[a-z0-9-]{1,40}:\d{1,2})$/

/** `correct` and `count` others from `pool`, shuffled. */
export function pickOptions(correct: string, pool: string[], count = 3): string[] {
  const others = shuffle([...new Set(pool)].filter((name) => name !== correct)).slice(0, count)
  return shuffle([correct, ...others])
}

/** Every question one category can ask of one type, each with its own four options. */
export function brandTargets(data: BrandData, question: BrandQuestion): BrandTarget[] {
  const names = data.brands.map((brand) => brand.name)
  return data.brands.flatMap((brand) =>
    question === 'logo'
      ? brand.logo
        ? [{ id: `logo:${brand.id}`, name: brand.name, image: brand.logo, options: pickOptions(brand.name, names) }]
        : []
      : brand.photos.map((photo, n) => ({
          id: `car:${brand.id}:${n + 1}`,
          name: brand.name,
          image: photo.src,
          model: photo.model,
          options: pickOptions(brand.name, names)
        }))
  )
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
