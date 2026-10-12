import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inlineMarkdown, splitMath } from './richText.ts'

test('maths between delimiters is split from the prose', () => {
  assert.deepEqual(splitMath('Rešitev je $x^2 = 4$, torej dve.'), [
    { kind: 'text', text: 'Rešitev je ' },
    { kind: 'math', tex: 'x^2 = 4', display: false },
    { kind: 'text', text: ', torej dve.' }
  ])
  assert.deepEqual(splitMath('$$\\frac{a}{b}$$'), [{ kind: 'math', tex: '\\frac{a}{b}', display: true }])
  assert.deepEqual(splitMath('\\(\\pi\\) in \\[e\\]'), [
    { kind: 'math', tex: '\\pi', display: false },
    { kind: 'text', text: ' in ' },
    { kind: 'math', tex: 'e', display: true }
  ])
})

test('an answer that is only LaTeX, without delimiters, is maths', () => {
  assert.deepEqual(splitMath('\\frac{\\sqrt{6} + \\sqrt{2}}{4}'), [
    { kind: 'math', tex: '\\frac{\\sqrt{6} + \\sqrt{2}}{4}', display: false }
  ])
  // Plain text, and a lone dollar sign, stay text.
  assert.deepEqual(splitMath('sin(75°) je pozitiven'), [{ kind: 'text', text: 'sin(75°) je pozitiven' }])
  assert.deepEqual(splitMath('Stane 5 $.'), [{ kind: 'text', text: 'Stane 5 $.' }])
})

test('a little markdown: bold, italic, code, but never the gap ___', () => {
  assert.deepEqual(inlineMarkdown('To je **pomembno** in *poudarjeno*, glej `x`.'), [
    { kind: 'plain', text: 'To je ' },
    { kind: 'bold', text: 'pomembno' },
    { kind: 'plain', text: ' in ' },
    { kind: 'italic', text: 'poudarjeno' },
    { kind: 'plain', text: ', glej ' },
    { kind: 'code', text: 'x' },
    { kind: 'plain', text: '.' }
  ])
  assert.deepEqual(inlineMarkdown('She ___ to school.'), [{ kind: 'plain', text: 'She ___ to school.' }])
  assert.deepEqual(inlineMarkdown('2 * 3 * 4'), [{ kind: 'plain', text: '2 * 3 * 4' }])
})
