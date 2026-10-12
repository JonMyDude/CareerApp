import { useMemo } from 'react'
import { Box } from '@chakra-ui/react'
import katex from 'katex'
// Bundled, fonts included: the app fetches nothing but its own cloud.
import 'katex/dist/katex.min.css'
import { inlineMarkdown, splitMath } from '../lib/richText'

/**
 * Text the quiz's AI wrote: LaTeX maths typeset by KaTeX ($…$ inline, $$…$$
 * on its own line, or an answer that is only a formula), and a little
 * Markdown around it (**bold**, *italic*, `code`). Splitting is in lib/richText.
 */

function Formula({ tex, display }: { tex: string; display: boolean }): React.JSX.Element {
  // KaTeX escapes its input and runs no commands it doesn't trust, so its HTML
  // is safe to set. A formula it can't read shows as red source, not a crash.
  const html = useMemo(
    () => katex.renderToString(tex, { displayMode: display, throwOnError: false, errorColor: 'var(--app-danger)' }),
    [tex, display]
  )
  // A display formula wider than a phone scrolls sideways inside its card rather than spilling out of it.
  return display ? (
    <Box as="span" display="block" maxW="full" overflowX="auto" overflowY="hidden" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span dangerouslySetInnerHTML={{ __html: html }} />
  )
}

function Prose({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {inlineMarkdown(text).map((part, at) =>
        part.kind === 'bold' ? (
          <Box as="strong" key={at} fontWeight="700">
            {part.text}
          </Box>
        ) : part.kind === 'italic' ? (
          <Box as="em" key={at}>
            {part.text}
          </Box>
        ) : part.kind === 'code' ? (
          <Box
            as="code"
            key={at}
            px="1"
            borderRadius="4px"
            bg="app.surfaceHover"
            fontFamily="ui-monospace, Consolas, monospace"
            fontSize="0.9em"
          >
            {part.text}
          </Box>
        ) : (
          <span key={at}>{part.text}</span>
        )
      )}
    </>
  )
}

export default function RichText({ text }: { text: string }): React.JSX.Element {
  const segments = useMemo(() => splitMath(text), [text])
  // A text that is only a formula — most maths answers — gets full-size
  // fractions, as in a textbook, rather than the small in-line ones.
  const alone = segments.length === 1 && segments[0].kind === 'math'
  return (
    <>
      {segments.map((segment, at) =>
        segment.kind === 'math' ? (
          <Formula
            key={at}
            tex={alone && !segment.display ? `\\displaystyle ${segment.tex}` : segment.tex}
            display={segment.display}
          />
        ) : (
          <Prose key={at} text={segment.text} />
        )
      )}
    </>
  )
}
