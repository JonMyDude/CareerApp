import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  backspace,
  CalcError,
  EMPTY_EXPR,
  evaluate,
  formatResult,
  insert,
  resultTokens,
  type Expr
} from './calc.ts'

/** Types keys in order, as the keypad would. */
const type = (...keys: string[]): Expr => keys.reduce(insert, EMPTY_EXPR)
const value = (keys: string[], angle: 'deg' | 'rad' = 'deg'): number => evaluate(type(...keys).tokens, angle)
const shown = (keys: string[], angle: 'deg' | 'rad' = 'deg'): string => formatResult(value(keys, angle)).mantissa
const fails = (keys: string[], pattern: RegExp): void =>
  assert.throws(() => value(keys), (error: unknown) => error instanceof CalcError && pattern.test(error.message))

test('order of operations, implied multiplication and the sign', () => {
  assert.equal(value(['2', '+', '3', '×', '4']), 14)
  assert.equal(value(['1', '0', '−', '4', '÷', '2']), 8)
  assert.equal(value(['3', '(', '4', ')']), 12)
  assert.equal(shown(['2', 'sin(', '3', '0', ')']), '1')
  assert.equal(shown(['2', 'π']), '6,28318530718')
  // −2² is −(2²); (−2)² is 4.
  assert.equal(value(['−', '2', 'pow(', '2', ')']), -4)
  assert.equal(value(['(', '−', '2', ')', 'pow(', '2', ')']), 4)
})

test('powers, roots, percent and factorial', () => {
  assert.equal(value(['2', 'pow(', '1', '0', ')']), 1024)
  assert.equal(value(['sqrt(', '8', '1', ')']), 9)
  // ⁿ√: the index first, then ")" steps into the radicand.
  assert.equal(value(['root(', '3', ')', '−', '8', ')']), -2)
  assert.equal(shown(['root(', '3', ')', '2', '7', ')']), '3')
  assert.equal(value(['5', '0', '%']), 0.5)
  assert.equal(value(['2', '0', '0', '×', '1', '0', '%']), 20)
  assert.equal(value(['5', '!']), 120)
})

test('trig in degrees and radians, logarithms', () => {
  assert.equal(shown(['sin(', '3', '0', ')']), '0,5')
  assert.equal(value(['cos(', '9', '0', ')']), 0)
  assert.equal(value(['sin(', 'π', ')'], 'rad'), 0)
  assert.equal(shown(['asin(', '0', '.', '5', ')']), '30')
  assert.equal(shown(['atan(', '1', ')'], 'rad'), '0,785398163397')
  assert.equal(value(['log(', '1', '0', '0', '0', ')']), 3)
  assert.equal(shown(['e', 'pow(', 'ln(', '5', ')', ')']), '5')
})

test('binary noise is not shown', () => {
  assert.equal(value(['0', '.', '1', '+', '0', '.', '2', '−', '0', '.', '3']), 0)
  assert.equal(shown(['0', '.', '1', '+', '0', '.', '2']), '0,3')
})

test('impossible calculations say why', () => {
  fails(['1', '÷', '0'], /Deljenje z 0/)
  fails(['sqrt(', '−', '4', ')'], /negativnega/)
  fails(['root(', '2', ')', '−', '4', ')'], /Sod koren/)
  fails(['tan(', '9', '0', ')'], /Tangens/)
  fails(['2', '.', '5', '!'], /n!/)
  fails(['asin(', '2', ')'], /med −1 in 1/)
  fails(['ln(', '0', ')'], /Logaritem/)
  fails(['pow(', '2', ')'], /osnovo/)
  fails(['2', '+'], /ni dokončan/)
  fails(['1', '.', '2', '.', '3'], /Število/)
  assert.throws(() => evaluate([], 'deg'), CalcError)
})

test('groups go in whole, ")" steps out, and backspace never leaves one half-built', () => {
  assert.deepEqual(type('sqrt('), { tokens: ['sqrt(', ')'], cursor: 1 })
  assert.deepEqual(type('root('), { tokens: ['root(', ',', ')'], cursor: 1 })
  assert.deepEqual(type('2', 'pow(', '3', ')'), { tokens: ['2', 'pow(', '3', ')'], cursor: 4 })
  // Outside any group, ")" does nothing.
  assert.deepEqual(type('2', ')'), { tokens: ['2'], cursor: 1 })

  // An empty group goes in one press.
  assert.deepEqual(backspace(type('2', 'sqrt(')), { tokens: ['2'], cursor: 1 })
  assert.deepEqual(backspace(type('root(')), EMPTY_EXPR)
  // Just after ")" steps in; at the start of a filled group steps out.
  const filled = type('(', '2', ')')
  assert.deepEqual(backspace(filled), { tokens: ['(', '2', ')'], cursor: 2 })
  assert.deepEqual(backspace({ ...filled, cursor: 1 }), { tokens: ['(', '2', ')'], cursor: 0 })
  // From the radicand back into the index.
  assert.deepEqual(backspace(type('root(', '3', ')')), { tokens: ['root(', '3', ',', ')'], cursor: 2 })
})

test('results read in Slovenian, and carry on as tokens', () => {
  assert.deepEqual(formatResult(-1.5), { mantissa: '−1,5', exponent: null })
  assert.deepEqual(formatResult(1.5e13), { mantissa: '1,5', exponent: 13 })
  assert.deepEqual(formatResult(2e-10), { mantissa: '2', exponent: -10 })
  assert.deepEqual(resultTokens(-1.5), ['−', '1', '.', '5'])
  assert.deepEqual(resultTokens(2e-10), ['2', '×', '1', '0', 'pow(', '−', '1', '0', ')'])
  assert.equal(evaluate(resultTokens(1.5e13), 'deg'), 1.5e13)
})

test('logₐ: the base box first, then the argument; whole answers stay whole', () => {
  // Like ⁿ√: one key, two boxes, and ")" steps from the base into the argument.
  assert.deepEqual(type('logb('), { tokens: ['logb(', ',', ')'], cursor: 1 })
  assert.deepEqual(backspace(type('logb(')), EMPTY_EXPR)
  assert.equal(value(['logb(', '2', ')', '8', ')']), 3)
  assert.equal(value(['logb(', '3', ')', '8', '1', ')']), 4)
  assert.equal(value(['logb(', '1', '0', ')', '1', '0', '0', '0', ')']), 3)
  assert.equal(value(['logb(', '.', '5', ')', '8', ')']), -3)
  assert.equal(shown(['logb(', '2', ')', '1', '0', ')']), '3,32192809489')
  // Implied multiplication, and a base that is itself a calculation.
  assert.equal(value(['2', 'logb(', '5', ')', '1', '2', '5', ')']), 6)
  assert.equal(value(['logb(', '1', '+', '1', ')', '1', '6', ')']), 4)
  fails(['logb(', '1', ')', '5', ')'], /Osnova/)
  fails(['logb(', '−', '2', ')', '4', ')'], /Osnova/)
  fails(['logb(', '2', ')', '0', ')'], /pozitivna števila/)
  fails(['logb(', ')', '8', ')'], /ni dokončan/)
})
