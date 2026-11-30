/**
 * The Matura calculator: an expression as a flat list of tokens plus a cursor,
 * the keypad's editing rules, and the maths. Pure, so all of it is tested
 * without a screen (calc.test.ts).
 *
 * A structure — an exponent, a root, a function's argument, brackets — goes in
 * as its opener and ")" together, with the cursor between them, the way
 * Duolingo's keypad fills in a box. The list is therefore always balanced, and
 * the display draws exponents and radicals as real superscripts and overlines
 * straight from it (components/Calculator.tsx).
 *
 * Tokens: digits, "." (shown as a comma), + − × ÷, the postfix % and !, π and e,
 * the openers below, "," between a root's index and its radicand (and a
 * logarithm's base and its argument), and ")".
 */

export const OPENERS = [
  '(',
  'pow(',
  'sqrt(',
  'root(',
  'sin(',
  'cos(',
  'tan(',
  'asin(',
  'acos(',
  'atan(',
  'ln(',
  'log(',
  /** A logarithm with a base of your own: logₐx, base first. */
  'logb('
] as const
export type Opener = (typeof OPENERS)[number]

export const isOpener = (token: string | undefined): token is Opener =>
  token !== undefined && (OPENERS as readonly string[]).includes(token)

const isDigit = (token: string | undefined): boolean =>
  token !== undefined && token.length === 1 && token >= '0' && token <= '9'

export interface Expr {
  tokens: string[]
  /** 0…tokens.length: the gap the next key goes into. */
  cursor: number
}

export const EMPTY_EXPR: Expr = { tokens: [], cursor: 0 }

export type Angle = 'deg' | 'rad'

/* ---------- Editing ---------- */

/** Where the group opened at `tokens[opener]` ends, and the "," of a two-box group (ⁿ√, logₐ). */
export function groupAt(tokens: string[], opener: number): { end: number; comma: number | null } {
  let depth = 0
  let comma: number | null = null
  for (let at = opener + 1; at < tokens.length; at++) {
    const token = tokens[at]
    if (isOpener(token)) depth++
    else if (token === ',' && depth === 0) comma = at
    else if (token === ')') {
      if (depth === 0) return { end: at, comma }
      depth--
    }
  }
  // Only reachable for a list these edits didn't build.
  return { end: tokens.length, comma }
}

/** Groups with two boxes: ⁿ√ (index, radicand) and logₐ (base, argument). */
const TWO_BOXES = new Set<string>(['root(', 'logb('])

/** A key at the cursor. A group goes in whole, with the cursor inside it; ")" steps out of one. */
export function insert(expr: Expr, token: string): Expr {
  if (token === ')') return stepOut(expr)
  const added = TWO_BOXES.has(token) ? [token, ',', ')'] : isOpener(token) ? [token, ')'] : [token]
  const { tokens, cursor } = expr
  return { tokens: [...tokens.slice(0, cursor), ...added, ...tokens.slice(cursor)], cursor: cursor + 1 }
}

/** Out of the group the cursor is in: from the first box of ⁿ√ or logₐ into the second, otherwise past ")". */
function stepOut(expr: Expr): Expr {
  const { tokens, cursor } = expr
  let depth = 0
  for (let at = cursor; at < tokens.length; at++) {
    const token = tokens[at]
    if (isOpener(token)) depth++
    else if (token === ')' && depth > 0) depth--
    else if ((token === ')' || token === ',') && depth === 0) return { tokens, cursor: at + 1 }
  }
  return expr
}

/**
 * Deletes what is left of the cursor. A group is only ever deleted whole and
 * empty: at the start of a filled one the cursor steps out instead, and just
 * after ")" or "," it steps in. So nothing is ever left half-built.
 */
export function backspace(expr: Expr): Expr {
  const { tokens, cursor } = expr
  if (cursor === 0) return expr
  const before = tokens[cursor - 1]
  if (before === ')' || before === ',') return { tokens, cursor: cursor - 1 }
  if (isOpener(before)) {
    const { end } = groupAt(tokens, cursor - 1)
    const empty = tokens.slice(cursor, end).every((token) => token === ',')
    if (!empty) return { tokens, cursor: cursor - 1 }
    return { tokens: [...tokens.slice(0, cursor - 1), ...tokens.slice(end + 1)], cursor: cursor - 1 }
  }
  return { tokens: [...tokens.slice(0, cursor - 1), ...tokens.slice(cursor)], cursor: cursor - 1 }
}

export const moveLeft = (expr: Expr): Expr => ({ ...expr, cursor: Math.max(0, expr.cursor - 1) })

export const moveRight = (expr: Expr): Expr => ({ ...expr, cursor: Math.min(expr.tokens.length, expr.cursor + 1) })

/* ---------- Maths ---------- */

/** A calculation that has no answer; the message is shown under the expression. */
export class CalcError extends Error {}

function fail(message: string): never {
  throw new CalcError(message)
}

/** Binary noise around zero, e.g. sin 180° = 1,2·10⁻¹⁶, which a calculator shows as 0. */
const snap = (value: number): number => (Math.abs(value) < 1e-12 ? 0 : value)

function factorial(x: number): number {
  const n = Math.round(x)
  if (Math.abs(x - n) > 1e-9 || n < 0 || n > 170) fail('n! je definiran za cela števila od 0 do 170.')
  let value = 1
  for (let k = 2; k <= n; k++) value *= k
  return value
}

function power(base: number, exponent: number): number {
  if (base === 0 && exponent < 0) fail('Deljenje z 0 ni definirano.')
  const value = base ** exponent
  if (Number.isNaN(value)) fail('Ni realno število (za lih koren uporabi ⁿ√).')
  return value
}

/** The n-th root; an odd root of a negative number is real (³√−8 = −2). */
function root(radicand: number, degree: number): number {
  if (degree === 0) fail('Koren stopnje 0 ni definiran.')
  if (radicand >= 0) return radicand ** (1 / degree)
  if (Number.isInteger(degree) && Math.abs(degree) % 2 === 1) return -((-radicand) ** (1 / degree))
  return fail('Sod koren negativnega števila ni realno število.')
}

/** logₐx. The base must be positive and not 1, as in school: log₁ x has no value. */
function logarithm(x: number, base: number): number {
  if (x <= 0) fail('Logaritem je definiran le za pozitivna števila.')
  if (base <= 0 || base === 1) fail('Osnova logaritma mora biti pozitivna in različna od 1.')
  const value = Math.log(x) / Math.log(base)
  // The division leaves binary noise (log₃ 81 = 4,000000000000001): a whole answer stays whole.
  const whole = Math.round(value)
  return Math.abs(value - whole) < 1e-12 * Math.max(1, Math.abs(value)) ? whole : value
}

/**
 * The value of an expression, by recursive descent. Weakest first: + −, then
 * × ÷ and implied multiplication (2π, 3(4), 2 sin 30), then a sign, then what
 * follows a value (an exponent, %, !). So −2² = −4, and 50 % = 0,5.
 */
export function evaluate(tokens: string[], angle: Angle): number {
  let at = 0
  const peek = (): string | undefined => tokens[at]
  const radians = (x: number): number => (angle === 'deg' ? (x * Math.PI) / 180 : x)
  const fromRadians = (x: number): number => (angle === 'deg' ? (x * 180) / Math.PI : x)
  /** What may stand right after a value and multiply it. */
  const startsValue = (token: string | undefined): boolean =>
    isDigit(token) || token === '.' || token === 'π' || token === 'e' || (isOpener(token) && token !== 'pow(')

  function closeGroup(): void {
    if (peek() === ')') at++
    else if (at < tokens.length) fail('Izraz ni pravilno zapisan.')
  }

  function sum(): number {
    let value = product()
    while (peek() === '+' || peek() === '−') {
      const plus = tokens[at++] === '+'
      const right = product()
      const result = plus ? value + right : value - right
      // 0,1 + 0,2 − 0,3 leaves 5,6·10⁻¹⁷ of binary noise; a calculator shows 0.
      value = Math.abs(result) < Math.max(Math.abs(value), Math.abs(right)) * 1e-12 ? 0 : result
    }
    return value
  }

  function product(): number {
    let value = signed()
    for (;;) {
      const token = peek()
      if (token === '×' || token === '÷') {
        at++
        const right = signed()
        if (token === '÷' && right === 0) fail('Deljenje z 0 ni definirano.')
        value = token === '×' ? value * right : value / right
      } else if (startsValue(token)) {
        value *= signed()
      } else {
        return value
      }
    }
  }

  function signed(): number {
    if (peek() === '−') {
      at++
      return -signed()
    }
    if (peek() === '+') {
      at++
      return signed()
    }
    return postfix()
  }

  function postfix(): number {
    let value = primary()
    for (;;) {
      const token = peek()
      if (token === 'pow(') {
        at++
        const exponent = sum()
        closeGroup()
        value = power(value, exponent)
      } else if (token === '%') {
        at++
        value /= 100
      } else if (token === '!') {
        at++
        value = factorial(value)
      } else {
        return value
      }
    }
  }

  function number(): number {
    let text = ''
    while (isDigit(peek()) || peek() === '.') text += tokens[at++]
    if (text === '.' || text.indexOf('.') !== text.lastIndexOf('.')) fail('Število ni pravilno zapisano.')
    return Number(text)
  }

  function primary(): number {
    const token = peek()
    if (isDigit(token) || token === '.') return number()
    if (token === undefined || token === ')' || token === ',') return fail('Račun ni dokončan.')
    at++
    if (token === 'π') return Math.PI
    if (token === 'e') return Math.E
    if (token === 'pow(') return fail('Potenca potrebuje osnovo.')
    if (!isOpener(token)) return fail('Izraz ni pravilno zapisan.')
    if (token === 'root(') {
      const degree = sum()
      if (peek() === ',') at++
      const radicand = sum()
      closeGroup()
      return root(radicand, degree)
    }
    if (token === 'logb(') {
      const base = sum()
      if (peek() === ',') at++
      const x = sum()
      closeGroup()
      return logarithm(x, base)
    }
    const x = sum()
    closeGroup()
    return apply(token, x)
  }

  function apply(fn: Opener, x: number): number {
    switch (fn) {
      case 'sqrt(':
        if (x < 0) fail('Koren negativnega števila ni realno število.')
        return Math.sqrt(x)
      case 'sin(':
        return snap(Math.sin(radians(x)))
      case 'cos(':
        return snap(Math.cos(radians(x)))
      case 'tan(':
        if (snap(Math.cos(radians(x))) === 0) fail('Tangens pri tem kotu ni definiran.')
        return snap(Math.tan(radians(x)))
      case 'asin(':
      case 'acos(':
        if (x < -1 || x > 1) fail('Vrednost mora biti med −1 in 1.')
        return fromRadians(fn === 'asin(' ? Math.asin(x) : Math.acos(x))
      case 'atan(':
        return fromRadians(Math.atan(x))
      case 'ln(':
      case 'log(':
        if (x <= 0) fail('Logaritem je definiran le za pozitivna števila.')
        return fn === 'ln(' ? Math.log(x) : Math.log10(x)
      default:
        // "(": brackets only group.
        return x
    }
  }

  if (tokens.length === 0) fail('Vpiši račun.')
  const value = sum()
  if (at < tokens.length) fail('Izraz ni pravilno zapisan.')
  if (Number.isNaN(value)) fail('Rezultat ni realno število.')
  if (!Number.isFinite(value)) fail('Rezultat je prevelik.')
  // No "−0".
  return value === 0 ? 0 : value
}

/* ---------- Showing a result ---------- */

/** 12 significant digits drop the binary noise (0,1 + 0,2 = 0,3); sl-SI writes a decimal comma and a real minus. */
const DIGITS = new Intl.NumberFormat('sl-SI', { maximumSignificantDigits: 12, useGrouping: false })

/** A result for the display, with a power of ten once it is huge or tiny: 1,5 · 10¹³. */
export function formatResult(value: number): { mantissa: string; exponent: number | null } {
  const magnitude = Math.abs(value)
  if (magnitude !== 0 && (magnitude >= 1e12 || magnitude < 1e-9)) {
    const [mantissa, exponent] = value.toExponential(11).split('e')
    return { mantissa: DIGITS.format(Number(mantissa)), exponent: Number(exponent) }
  }
  return { mantissa: DIGITS.format(value), exponent: null }
}

/** A result as tokens again, so the next operator can carry on from it. */
export function resultTokens(value: number): string[] {
  const { mantissa, exponent } = formatResult(value)
  // sl-SI's minus is already the "−" token; only the comma needs turning back.
  const digits = [...mantissa].map((char) => (char === ',' ? '.' : char))
  if (exponent === null) return digits
  const power = [...String(exponent)].map((char) => (char === '-' ? '−' : char))
  return [...digits, '×', '1', '0', 'pow(', ...power, ')']
}
