/**
 * What the quiz's AI writes, split for display: LaTeX maths (typeset by KaTeX
 * in components/RichText.tsx) and prose with a little Markdown. Pure, so the
 * splitting is tested (richText.test.ts).
 */

export type Segment = { kind: 'text'; text: string } | { kind: 'math'; tex: string; display: boolean }

/** $$…$$ and \[…\] stand on their own line; $…$ and \(…\) sit in the text. */
const MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g
/** A LaTeX command such as \frac or \sqrt. */
const COMMAND = /\\[a-zA-Z]{2,}/

export function splitMath(text: string): Segment[] {
  const segments: Segment[] = []
  let last = 0
  for (const match of text.matchAll(MATH)) {
    if (match.index > last) segments.push({ kind: 'text', text: text.slice(last, match.index) })
    const [, block, bracket, paren, inline] = match
    segments.push({ kind: 'math', tex: (block ?? bracket ?? paren ?? inline).trim(), display: Boolean(block ?? bracket) })
    last = match.index + match[0].length
  }
  if (segments.length === 0) {
    // No delimiters, but LaTeX all the same: an answer that is only a formula
    // ("\frac{\sqrt{6}+\sqrt{2}}{4}"), as older questions were written.
    return COMMAND.test(text) ? [{ kind: 'math', tex: text.trim(), display: false }] : [{ kind: 'text', text }]
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) })
  return segments
}

export type Inline = { kind: 'plain' | 'bold' | 'italic' | 'code'; text: string }

/**
 * **bold**, *italic* and `code`. Underscores stay literal: English questions
 * use "___" for the gap.
 */
const MARKDOWN = /\*\*(.+?)\*\*|`([^`]+)`|(?<![\w*])\*(?![\s*])(.+?)(?<![\s*])\*(?![\w*])/g

export function inlineMarkdown(text: string): Inline[] {
  const parts: Inline[] = []
  let last = 0
  for (const match of text.matchAll(MARKDOWN)) {
    if (match.index > last) parts.push({ kind: 'plain', text: text.slice(last, match.index) })
    const [, bold, code, italic] = match
    parts.push(
      bold !== undefined
        ? { kind: 'bold', text: bold }
        : code !== undefined
          ? { kind: 'code', text: code }
          : { kind: 'italic', text: italic }
    )
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ kind: 'plain', text: text.slice(last) })
  return parts
}
