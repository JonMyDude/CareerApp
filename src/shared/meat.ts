import { pickOptions } from './brand'
import type { GeoAttempt } from './geo'

/**
 * Meso: the cuts of beef, pork and chicken, in Slovene and English, and where
 * each sits on the animal (components/meat/AnimalDiagram.tsx draws them by
 * `id`). Pure, shared by the cloud and the renderer. Rounds are picked with
 * GeoFind's `pickTargets`, options with Brand's `pickOptions`.
 *
 * Butchers' names vary by region and shop; these are the common ones.
 */

export type MeatAnimal = 'cow' | 'pig' | 'chicken'
export const MEAT_ANIMALS: MeatAnimal[] = ['cow', 'pig', 'chicken']
export const MEAT_ANIMAL_LABELS: Record<MeatAnimal, string> = { cow: 'Govedo', pig: 'Prašič', chicken: 'Piščanec' }

/** "sl-en": a Slovene name, pick the English; "en-sl" the reverse; "map": a cut lit on the animal, pick its name. */
export type MeatQuestion = 'sl-en' | 'en-sl' | 'map'
export const MEAT_QUESTION_LABELS: Record<MeatQuestion, string> = {
  'sl-en': 'SLO → ANG',
  'en-sl': 'ANG → SLO',
  map: 'Na živali'
}

export interface MeatCut {
  /** Also the cut's shape in the drawing. */
  id: string
  sl: string
  en: string
}

export const MEAT_CUTS: Record<MeatAnimal, MeatCut[]> = {
  cow: [
    { id: 'vrat', sl: 'vrat', en: 'neck' },
    { id: 'plecka', sl: 'plečka', en: 'chuck (shoulder)' },
    { id: 'prsi', sl: 'prsi', en: 'brisket' },
    { id: 'visoki-hrbet', sl: 'visoki hrbet', en: 'rib (rib-eye)' },
    { id: 'ledja', sl: 'ledja (nizki hrbet)', en: 'sirloin (striploin)' },
    { id: 'pljucna', sl: 'pljučna pečenka', en: 'tenderloin (fillet)' },
    { id: 'ramstek', sl: 'ramstek', en: 'rump' },
    { id: 'stegno', sl: 'stegno', en: 'round (leg)' },
    { id: 'rebra', sl: 'rebra', en: 'short plate (short ribs)' },
    { id: 'potrebusina', sl: 'potrebušina', en: 'flank' },
    { id: 'goleno', sl: 'goleno', en: 'shank' },
    { id: 'rep', sl: 'rep', en: 'oxtail' }
  ],
  pig: [
    { id: 'glava', sl: 'glava', en: 'head' },
    { id: 'podbradek', sl: 'podbradek', en: 'jowl' },
    { id: 'vrat', sl: 'vrat', en: 'collar (neck)' },
    { id: 'plecka', sl: 'plečka', en: 'shoulder' },
    { id: 'hrbtna-slanina', sl: 'hrbtna slanina', en: 'back fat' },
    { id: 'ledja', sl: 'ledja (kare)', en: 'loin' },
    { id: 'pljucna', sl: 'pljučna pečenka', en: 'tenderloin' },
    { id: 'rebra', sl: 'rebrca', en: 'spare ribs' },
    { id: 'trebuh', sl: 'trebuh', en: 'belly' },
    { id: 'stegno', sl: 'stegno (šunka)', en: 'leg (ham)' },
    { id: 'kolenica', sl: 'kolenica', en: 'hock (knuckle)' },
    { id: 'parklji', sl: 'parklji', en: 'trotters' }
  ],
  chicken: [
    { id: 'vrat', sl: 'vrat', en: 'neck' },
    { id: 'prsi', sl: 'prsi (file)', en: 'breast' },
    { id: 'perutnica', sl: 'perutnica', en: 'wing' },
    { id: 'hrbet', sl: 'hrbet', en: 'back' },
    { id: 'bedro', sl: 'bedro', en: 'thigh' },
    { id: 'kraca', sl: 'krača (spodnje bedro)', en: 'drumstick' },
    { id: 'trtica', sl: 'trtica', en: "parson's nose" }
  ]
}

/** One question: the cut, what is shown, and four names to pick from. */
export interface MeatTarget {
  /** The history key: "sl-en:cow:vrat". */
  id: string
  animal: MeatAnimal
  cut: MeatCut
  /** The right option. */
  name: string
  /** The name shown ("map": none, the drawing asks). */
  prompt: string | null
  /** Four names in the answer's language, the right one among them, from the same animal. */
  options: string[]
}

export type MeatHistory = Record<string, GeoAttempt>

export const MEAT_ID = /^(?:sl-en|en-sl|map):(?:cow|pig|chicken):[a-z-]{1,30}$/

/** Every question of one type, for one animal or all of them, each with its own four options. */
export function meatTargets(animal: MeatAnimal | 'all', question: MeatQuestion): MeatTarget[] {
  const animals = animal === 'all' ? MEAT_ANIMALS : [animal]
  // The answer's language: English for "sl-en", Slovene otherwise.
  const answerOf = (cut: MeatCut): string => (question === 'sl-en' ? cut.en : cut.sl)
  return animals.flatMap((each) =>
    MEAT_CUTS[each].map((cut) => ({
      id: `${question}:${each}:${cut.id}`,
      animal: each,
      cut,
      name: answerOf(cut),
      prompt: question === 'sl-en' ? cut.sl : question === 'en-sl' ? cut.en : null,
      options: pickOptions(answerOf(cut), MEAT_CUTS[each].map(answerOf))
    }))
  )
}
