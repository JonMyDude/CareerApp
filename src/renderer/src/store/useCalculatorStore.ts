import { create } from 'zustand'
import {
  backspace,
  CalcError,
  EMPTY_EXPR,
  evaluate,
  insert,
  moveLeft,
  moveRight,
  resultTokens,
  type Angle,
  type Expr
} from '@shared/calc'

/**
 * The Matura calculator (components/Calculator.tsx). The expression lives here
 * rather than in the panel, so it survives closing the panel and moving on to
 * the next task. Scientific mode and DEG/RAD are kept like the quiz setup is.
 */

/** A keypad key: a token to insert, or one of these commands. */
export type CalcKey = string

const PREFS_KEY = 'career-app:calculator'

/** With "inv" on, these keys mean their inverse. */
const INVERSE: Record<string, CalcKey> = {
  'sin(': 'asin(',
  'cos(': 'acos(',
  'tan(': 'atan(',
  'ln(': 'eˣ',
  'log(': '10ˣ'
}

/** After "=", these carry on from the answer; anything else starts a new calculation. */
const CONTINUES = new Set(['+', '−', '×', '÷', '%', '!', 'pow('])
/** These edit the calculation that was just worked out. */
const EDITS = new Set(['⌫', '←', '→'])

function loadPrefs(): { scientific: boolean; angle: Angle } {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as { scientific?: unknown; angle?: unknown } | null
    return { scientific: saved?.scientific === true, angle: saved?.angle === 'rad' ? 'rad' : 'deg' }
  } catch {
    return { scientific: false, angle: 'deg' }
  }
}

function savePrefs(prefs: { scientific: boolean; angle: Angle }): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Only a convenience.
  }
}

function apply(expr: Expr, key: CalcKey): Expr {
  switch (key) {
    case '⌫':
      return backspace(expr)
    case '←':
      return moveLeft(expr)
    case '→':
      return moveRight(expr)
    case 'eˣ':
      return insert(insert(expr, 'e'), 'pow(')
    case '10ˣ':
      return insert(insert(insert(expr, '1'), '0'), 'pow(')
    default:
      return insert(expr, key)
  }
}

interface CalculatorState {
  open: boolean
  scientific: boolean
  angle: Angle
  /** "inv": the next function key means its inverse. */
  inverse: boolean
  expr: Expr
  /** Set by "=": the answer, or why there is none. */
  result: { value: number } | { error: string } | null
  /** The phone sheet's height, so the page can make room for it; 0 when closed. */
  sheetHeight: number

  setOpen: (open: boolean) => void
  setScientific: (scientific: boolean) => void
  toggleAngle: () => void
  toggleInverse: () => void
  /** A keypad key, "=" or "clear". */
  press: (key: CalcKey) => void
  /** A click in the display: the cursor to that gap. Like ← →, it reopens a worked-out calculation. */
  setCursor: (cursor: number) => void
  setSheetHeight: (height: number) => void
}

export const useCalculatorStore = create<CalculatorState>((set, get) => ({
  ...loadPrefs(),
  open: false,
  inverse: false,
  expr: EMPTY_EXPR,
  result: null,
  sheetHeight: 0,

  setOpen: (open) => set({ open }),

  setScientific: (scientific) => {
    set({ scientific })
    savePrefs({ scientific, angle: get().angle })
  },

  toggleAngle: () => {
    const angle = get().angle === 'deg' ? 'rad' : 'deg'
    set({ angle })
    savePrefs({ scientific: get().scientific, angle })
  },

  toggleInverse: () => set({ inverse: !get().inverse }),

  press: (pressed) => {
    const { expr, result, angle, inverse } = get()
    if (pressed === '=') {
      if (expr.tokens.length === 0) return
      try {
        set({ result: { value: evaluate(expr.tokens, angle) } })
      } catch (error) {
        set({ result: { error: error instanceof CalcError ? error.message : 'Tega ni mogoče izračunati.' } })
      }
      return
    }
    if (pressed === 'clear') {
      set({ expr: EMPTY_EXPR, result: null })
      return
    }

    const key = inverse ? (INVERSE[pressed] ?? pressed) : pressed
    // Like a phone calculator: after "=", an operator carries the answer on and
    // a number starts afresh. After an error, keys fix the calculation.
    let start = expr
    if (result && 'value' in result && !EDITS.has(key)) {
      if (CONTINUES.has(key)) {
        const tokens = resultTokens(result.value)
        start = { tokens, cursor: tokens.length }
      } else {
        start = EMPTY_EXPR
      }
    }
    set({ expr: apply(start, key), result: null, inverse: inverse && !(pressed in INVERSE) })
  },

  setCursor: (cursor) => {
    const { expr } = get()
    set({ expr: { ...expr, cursor: Math.max(0, Math.min(expr.tokens.length, cursor)) }, result: null })
  },

  setSheetHeight: (sheetHeight) => set({ sheetHeight })
}))
