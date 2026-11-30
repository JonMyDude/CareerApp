import type { BrandCategory, BrandQuestion, BrandTarget } from '@shared/brand'
import { createRoundStore, type RoundAnswer, type RoundSetup } from './roundStore'

/**
 * Brand: a round of logos or photos to name. The tab builds the questions from
 * the bundled data; the round and the progress are a round store (roundStore.ts).
 */

export interface BrandSetup extends RoundSetup {
  category: BrandCategory
  question: BrandQuestion
  /** "Samo znane": only the species on the category's known list (Ptice, Rože). */
  essential: boolean
}

export type BrandAnswer = RoundAnswer<BrandTarget>

export const useBrandStore = createRoundStore<BrandSetup, BrandTarget>({
  setupKey: 'career-app:brand-setup',
  defaults: { category: 'cars', question: 'logo', count: 10, mode: 'random', essential: false },
  api: () => window.api.brand
})

/** Ptice and Rože: Brand's photo questions on a category of their own, with their own progress. */
export const useBirdStore = createRoundStore<BrandSetup, BrandTarget>({
  setupKey: 'career-app:bird-setup',
  defaults: { category: 'birds', question: 'car', count: 10, mode: 'random', essential: false },
  api: () => window.api.bird
})

export const useFlowerStore = createRoundStore<BrandSetup, BrandTarget>({
  setupKey: 'career-app:flower-setup',
  defaults: { category: 'flowers', question: 'car', count: 10, mode: 'random', essential: false },
  api: () => window.api.flower
})

export type ImageQuizStore = typeof useBrandStore
