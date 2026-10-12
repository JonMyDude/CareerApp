import { useEffect, useState } from 'react'
import { RANDOM } from '@shared/curriculum'
import type { QuizStats } from '@shared/types'

/**
 * The answer log's stats, re-read whenever `key` changes; null skips the read.
 * Never an AI call.
 */
export function useQuizStats(key: string | null): QuizStats | null {
  const [stats, setStats] = useState<QuizStats | null>(null)
  useEffect(() => {
    if (key === null) return
    let current = true
    window.api.questions
      .stats()
      .then((next) => current && setStats(next))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [key])
  return stats
}

/** Open mistakes matching a class and subject; RANDOM or '' matches anything. */
export function countMistakes(stats: QuizStats | null, razred: string, predmet: string): number {
  if (!stats) return 0
  const any = (value: string): boolean => !value || value === RANDOM
  return stats.mistakes
    .filter((row) => (any(predmet) || row.predmet === predmet) && (any(razred) || row.razred === razred))
    .reduce((total, row) => total + row.count, 0)
}

/** "83 %" — Slovenian puts a space before the sign. */
export function percent(correct: number, answered: number): string {
  return answered === 0 ? '–' : `${Math.round((correct / answered) * 100)} %`
}

/** Slovenian picks a form by the last two digits: one (1), two (2), few (3–4), other (5+, 0). */
const plural = new Intl.PluralRules('sl')
type Forms = Record<'one' | 'two' | 'few' | 'other', string>
const form = (count: number, forms: Forms): string => forms[plural.select(count) as keyof Forms]

/** "napaka" is feminine: 1 odprta, 2 odprti, 3–4 odprte, 5+ odprtih. */
export const odprtih = (count: number): string =>
  form(count, { one: 'odprta', two: 'odprti', few: 'odprte', other: 'odprtih' })

/** The noun that goes with odprtih(): 1 napaka, 2 napaki, 3–4 napake, 5+ napak. */
export const napak = (count: number): string => form(count, { one: 'napaka', two: 'napaki', few: 'napake', other: 'napak' })

/** 1 točka, 2 točki, 3–4 točke, 5+ točk. */
export const tock = (count: number): string => form(count, { one: 'točka', two: 'točki', few: 'točke', other: 'točk' })

/** 1 naloga, 2 nalogi, 3–4 naloge, 5+ nalog. */
export const nalog = (count: number): string => form(count, { one: 'naloga', two: 'nalogi', few: 'naloge', other: 'nalog' })

/** 1 odgovor, 2 odgovora, 3–4 odgovori, 5+ odgovorov. */
export const odgovorov = (count: number): string =>
  form(count, { one: 'odgovor', two: 'odgovora', few: 'odgovori', other: 'odgovorov' })
