import type { MeatAnimal, MeatQuestion, MeatTarget } from '@shared/meat'
import { createRoundStore, type RoundSetup } from './roundStore'

/** Meso: a round of cuts to name. The questions come from shared/meat.ts; the round and progress are a round store. */

export interface MeatSetup extends RoundSetup {
  animal: MeatAnimal | 'all'
  question: MeatQuestion
}

export const useMeatStore = createRoundStore<MeatSetup, MeatTarget>({
  setupKey: 'career-app:meat-setup',
  defaults: { animal: 'cow', question: 'sl-en', count: 10, mode: 'random' },
  api: () => window.api.meat
})
