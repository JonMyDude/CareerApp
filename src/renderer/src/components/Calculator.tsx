import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Box, Button, Flex, Grid, IconButton, Portal, Text } from '@chakra-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { LuArrowLeft, LuArrowRight, LuDelete, LuX } from 'react-icons/lu'
import { evaluate, formatResult, groupAt, isOpener, type Angle, type Expr } from '@shared/calc'
import SegmentedControl from './SegmentedControl'
import { useBackToClose } from '../lib/backButton'
import { isActivatableButton, isTypingTarget } from '../lib/hotkeys'
import { useCalculatorStore, type CalcKey } from '../store/useCalculatorStore'
import { useNavStore, type TabId } from '../store/useNavStore'
import { fadeUp } from '../theme/motion'
import { iconButton } from '../theme/styles'

/**
 * The calculator of Matura's maths tasks and the quiz's Matematika questions:
 * Duolingo Math's keypad, plus a scientific mode. A bottom sheet on a phone, a
 * floating card on a wide screen. The expression and the maths are in
 * @shared/calc; the state, one calculator shared by both tabs, in useCalculatorStore.
 *
 * Rendered in a portal and only while its own tab is on screen: every tab
 * stays mounted, so a fixed panel would otherwise float over the others.
 */

/* ---------- The expression ---------- */

const FUNCTION_NAMES: Record<string, string> = {
  'sin(': 'sin',
  'cos(': 'cos',
  'tan(': 'tan',
  'asin(': 'sin⁻¹',
  'acos(': 'cos⁻¹',
  'atan(': 'tan⁻¹',
  'ln(': 'ln',
  'log(': 'log'
}

const OPERATORS = new Set(['+', '−', '×', '÷'])

function Caret(): React.JSX.Element {
  return (
    <Box
      as="span"
      data-caret
      display="inline-block"
      w="2px"
      h="1.1em"
      mx="1px"
      bg="app.accent"
      borderRadius="1px"
      verticalAlign="-0.18em"
      css={{ animation: 'app-blink 1.1s steps(1) infinite' }}
    />
  )
}

/** An empty group's box, waiting to be filled. A click on it puts the cursor in it. */
function Slot({ gap }: { gap: number }): React.JSX.Element {
  return (
    <Box
      as="span"
      data-gap={`${gap},${gap}`}
      display="inline-block"
      w="0.62em"
      h="0.82em"
      mx="0.06em"
      borderWidth="1.5px"
      borderStyle="dashed"
      borderColor="app.textFaint"
      borderRadius="3px"
      verticalAlign="-0.06em"
    />
  )
}

/** A radical: √ with an overline over what's under it. */
function Radical({
  index,
  gap,
  children
}: {
  index?: React.ReactNode
  /** The gaps either side of the √ sign, for clicks: "before,after". */
  gap: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Box as="span" display="inline-flex" alignItems="flex-start" mx="0.04em">
      {index && (
        <Box as="span" fontSize="0.55em" lineHeight="1" mt="-0.1em" mr="-0.3em">
          {index}
        </Box>
      )}
      <Box as="span" lineHeight="1.15" data-gap={gap}>
        √
      </Box>
      <Box as="span" lineHeight="1.15" borderTopWidth="0.07em" borderColor="currentColor" pt="0.05em" px="0.05em">
        {children}
      </Box>
    </Box>
  )
}

/**
 * Draws the tokens the way they'd be written: exponents raised, roots under a
 * radical, a logarithm's base lowered, a dashed box for an empty group. The caret sits in the gap the
 * cursor names, inside or outside a group.
 */
function Expression({ expr, caret }: { expr: Expr; caret: boolean }): React.JSX.Element {
  const { tokens, cursor } = expr

  function range(from: number, to: number, inGroup: boolean): React.ReactNode[] {
    const out: React.ReactNode[] = []
    let at = from
    for (;;) {
      if (caret && at === cursor) out.push(<Caret key="caret" />)
      if (at >= to) break
      const token = tokens[at]
      if (!isOpener(token)) {
        // A sign hugs its number: "(−2)", but "3 − 2".
        const before = tokens[at - 1]
        const sign = token === '−' && (before === undefined || before === ',' || isOpener(before) || OPERATORS.has(before))
        out.push(
          <Box as="span" key={at} mx={OPERATORS.has(token) && !sign ? '0.14em' : undefined} data-gap={`${at},${at + 1}`}>
            {token === '.' ? ',' : token}
          </Box>
        )
        at++
        continue
      }
      const { end, comma } = groupAt(tokens, at)
      if (token === 'pow(') {
        out.push(
          <Box as="span" key={at} display="inline-block" fontSize="0.62em" transform="translateY(-0.62em)">
            {range(at + 1, end, true)}
          </Box>
        )
      } else if (token === 'sqrt(') {
        out.push(
          <Radical key={at} gap={`${at},${at + 1}`}>
            {range(at + 1, end, true)}
          </Radical>
        )
      } else if (token === 'root(' && comma !== null) {
        out.push(
          <Radical key={at} gap={`${at},${at + 1}`} index={range(at + 1, comma, true)}>
            {range(comma + 1, end, true)}
          </Radical>
        )
      } else if (token === 'logb(' && comma !== null) {
        out.push(
          <Box as="span" key={at}>
            <span data-gap={`${at},${at + 1}`}>log</span>
            <Box as="span" display="inline-block" fontSize="0.62em" transform="translateY(0.35em)" mr="0.06em">
              {range(at + 1, comma, true)}
            </Box>
            <span data-gap={`${comma},${comma + 1}`}>(</span>
            {range(comma + 1, end, true)}
            <span data-gap={`${end},${end + 1}`}>)</span>
          </Box>
        )
      } else {
        out.push(
          <Box as="span" key={at}>
            <span data-gap={`${at},${at + 1}`}>{FUNCTION_NAMES[token] ?? ''}(</span>
            {range(at + 1, end, true)}
            <span data-gap={`${end},${end + 1}`}>)</span>
          </Box>
        )
      }
      at = end + 1
    }
    if (inGroup && from === to) out.push(<Slot key="slot" gap={from} />)
    return out
  }

  return <>{range(0, tokens.length, false)}</>
}

/** 1,5 · 10¹³ */
function NumberText({ value }: { value: number }): React.JSX.Element {
  const { mantissa, exponent } = formatResult(value)
  if (exponent === null) return <>{mantissa}</>
  return (
    <>
      {mantissa} · 10
      <Box as="sup" fontSize="0.6em">
        {String(exponent).replace('-', '−')}
      </Box>
    </>
  )
}

/**
 * The gap a click in the display means: the left half of a character puts the
 * cursor before it, the right half after it; anywhere else, at the end.
 */
function clickedGap(event: React.MouseEvent<HTMLElement>, length: number): number {
  const piece = (event.target as HTMLElement).closest<HTMLElement>('[data-gap]')
  if (!piece || !event.currentTarget.contains(piece)) return length
  const [before, after] = (piece.dataset.gap ?? '').split(',').map(Number)
  const rect = piece.getBoundingClientRect()
  return event.clientX < rect.left + rect.width / 2 ? before : after
}

/** Worth a live answer: something more than a number on its own. */
const calculates = (tokens: string[]): boolean =>
  tokens.some((token, at) => !(/^[\d.]$/.test(token) || (token === '−' && at === 0)))

function Display(): React.JSX.Element {
  const expr = useCalculatorStore((state) => state.expr)
  const result = useCalculatorStore((state) => state.result)
  const angle = useCalculatorStore((state) => state.angle)
  const press = useCalculatorStore((state) => state.press)
  const setCursor = useCalculatorStore((state) => state.setCursor)
  const line = useRef<HTMLDivElement>(null)

  const preview = useMemo(() => {
    if (result || !calculates(expr.tokens)) return null
    try {
      return evaluate(expr.tokens, angle)
    } catch {
      return null
    }
  }, [expr, angle, result])

  // A long calculation scrolls sideways to keep the caret in view.
  useEffect(() => {
    line.current?.querySelector('[data-caret]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [expr])

  return (
    <Box
      position="relative"
      bg="app.surfaceSubtle"
      borderWidth="1px"
      borderColor="app.border"
      borderRadius="12px"
      px="3.5"
      py="2.5"
      mb="3"
    >
      {(expr.tokens.length > 0 || result) && (
        <Button
          type="button"
          aria-label="Počisti vse"
          title="Počisti vse"
          position="absolute"
          top="1.5"
          right="1.5"
          h="26px"
          minW="30px"
          px="2"
          fontSize="13px"
          fontWeight="700"
          {...iconButton}
          // Like a key, it never takes focus, so Enter can't press it as well as "=".
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => press('clear')}
          data-calc-clear
        >
          C
        </Button>
      )}
      <Box
        ref={line}
        overflowX="auto"
        overflowY="hidden"
        whiteSpace="nowrap"
        fontSize="26px"
        fontWeight="600"
        lineHeight="1.5"
        minH="39px"
        pt="1"
        // Room for the clear button; the line scrolls under nothing.
        pr="8"
        cursor="text"
        onClick={(event) => setCursor(clickedGap(event, expr.tokens.length))}
        color={result ? 'app.textMuted' : 'app.text'}
        css={{ scrollbarWidth: 'none' }}
        aria-live="off"
        data-calc-expression
      >
        <Expression expr={expr} caret={!result} />
      </Box>
      <Text
        textAlign="right"
        minH="26px"
        fontVariantNumeric="tabular-nums"
        aria-live="polite"
        data-calc-result
        {...(result && 'error' in result
          ? { fontSize: '13px', color: 'app.danger', pt: '1' }
          : result
            ? { fontSize: '26px', fontWeight: '800', color: 'app.text' }
            : { fontSize: '16px', color: 'app.textFaint' })}
      >
        {result && 'error' in result ? (
          result.error
        ) : result ? (
          <>
            = <NumberText value={result.value} />
          </>
        ) : preview !== null ? (
          <NumberText value={preview} />
        ) : null}
      </Text>
    </Box>
  )
}

/* ---------- The keypad ---------- */

type Look = 'digit' | 'fn' | 'op' | 'equals'

interface KeyDef {
  key: CalcKey
  label: React.ReactNode
  /** Its aria-label and tooltip. */
  name: string
  look: Look
  /** inv while it's on. */
  active?: boolean
  /** Columns it takes, when more than one. */
  span?: number
}

/** Every look is a theme colour with a darker 3px edge under it that presses in. */
const LOOKS = {
  digit: {
    bg: 'app.surface',
    color: 'app.text',
    borderWidth: '1px',
    borderColor: 'app.border',
    boxShadow: '0 3px 0 var(--app-border-strong)'
  },
  fn: { bg: 'app.surfaceHover', color: 'app.text', boxShadow: '0 3px 0 var(--app-border-strong)' },
  op: {
    bg: 'app.accent',
    color: 'app.accentFg',
    boxShadow: '0 3px 0 color-mix(in srgb, var(--app-accent) 62%, black)'
  },
  equals: {
    bg: 'app.streak',
    color: 'app.accentFg',
    boxShadow: '0 3px 0 color-mix(in srgb, var(--app-streak) 62%, black)'
  }
} as const satisfies Record<Look, object>

const Sup = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <Box as="sup" fontSize="0.6em" ml="0.05em">
    {children}
  </Box>
)

const Sub = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <Box as="sub" fontSize="0.6em" ml="0.05em">
    {children}
  </Box>
)

const digit = (value: string): KeyDef => ({ key: value, label: value, name: value, look: 'digit' })

/** Duolingo's layout. */
const BASIC: KeyDef[] = [
  { key: 'pow(', label: <>x<Sup>■</Sup></>, name: 'Potenca', look: 'fn' },
  { key: 'sqrt(', label: '√', name: 'Kvadratni koren', look: 'fn' },
  { key: 'root(', label: <><Sup>n</Sup>√</>, name: 'N-ti koren', look: 'fn' },
  { key: '←', label: <LuArrowLeft />, name: 'Levo', look: 'fn' },
  { key: '→', label: <LuArrowRight />, name: 'Desno', look: 'fn' },
  digit('7'),
  digit('8'),
  digit('9'),
  { key: '(', label: '(', name: 'Oklepaj', look: 'op' },
  { key: ')', label: ')', name: 'Zaklepaj', look: 'op' },
  digit('4'),
  digit('5'),
  digit('6'),
  { key: '×', label: '×', name: 'Krat', look: 'op' },
  { key: '÷', label: '÷', name: 'Deljeno', look: 'op' },
  digit('1'),
  digit('2'),
  digit('3'),
  { key: '+', label: '+', name: 'Plus', look: 'op' },
  { key: '−', label: '−', name: 'Minus', look: 'op' },
  digit('0'),
  { key: '.', label: ',', name: 'Decimalna vejica', look: 'digit' },
  { key: '⌫', label: <LuDelete />, name: 'Briši (drži za brisanje vsega)', look: 'digit' },
  { key: '%', label: '%', name: 'Odstotek', look: 'op' },
  { key: '=', label: '=', name: 'Je enako', look: 'equals' }
]

/**
 * The two rows scientific mode adds on top, six keys wide (DEG/RAD takes two).
 * "inv" turns the functions into their inverses.
 */
function scientificKeys(inverse: boolean, angle: Angle): KeyDef[] {
  return [
    { key: 'inv', label: 'inv', name: 'Inverzne funkcije', look: 'fn', active: inverse },
    { key: 'sin(', label: inverse ? 'sin⁻¹' : 'sin', name: inverse ? 'Arkus sinus' : 'Sinus', look: 'fn' },
    { key: 'cos(', label: inverse ? 'cos⁻¹' : 'cos', name: inverse ? 'Arkus kosinus' : 'Kosinus', look: 'fn' },
    { key: 'tan(', label: inverse ? 'tan⁻¹' : 'tan', name: inverse ? 'Arkus tangens' : 'Tangens', look: 'fn' },
    {
      key: 'angle',
      label: angle === 'deg' ? 'DEG' : 'RAD',
      name: angle === 'deg' ? 'Stopinje — preklopi na radiane' : 'Radiani — preklopi na stopinje',
      look: 'fn',
      span: 2
    },
    { key: 'ln(', label: inverse ? <>e<Sup>x</Sup></> : 'ln', name: inverse ? 'e na potenco' : 'Naravni logaritem', look: 'fn' },
    { key: 'log(', label: inverse ? <>10<Sup>x</Sup></> : 'log', name: inverse ? '10 na potenco' : 'Desetiški logaritem', look: 'fn' },
    { key: 'logb(', label: <>log<Sub>■</Sub></>, name: 'Logaritem s poljubno osnovo', look: 'fn' },
    { key: 'π', label: 'π', name: 'Pi', look: 'fn' },
    { key: 'e', label: 'e', name: 'Eulerjevo število', look: 'fn' },
    { key: '!', label: 'n!', name: 'Fakulteta', look: 'fn' }
  ]
}

const LONG_PRESS_MS = 500

function Key({
  def,
  height,
  onPress
}: {
  def: KeyDef
  height: { base: string; md: string }
  onPress: (key: CalcKey) => void
}): React.JSX.Element {
  const timer = useRef<number | null>(null)
  const longPressed = useRef(false)
  const stopTimer = (): void => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }
  // Holding ⌫ clears everything.
  const holdToClear =
    def.key === '⌫'
      ? {
          onPointerDown: () => {
            longPressed.current = false
            stopTimer()
            timer.current = window.setTimeout(() => {
              longPressed.current = true
              onPress('clear')
            }, LONG_PRESS_MS)
          },
          onPointerUp: stopTimer,
          onPointerLeave: stopTimer,
          onPointerCancel: stopTimer
        }
      : {}

  return (
    <Button
      type="button"
      aria-label={def.name}
      title={def.name}
      aria-pressed={def.active}
      h={height}
      gridColumn={def.span ? `span ${def.span}` : undefined}
      minW="0"
      px="0"
      // x■ and ⁿ√ are two pieces each; the Button's own gap would split them.
      gap="0"
      fontSize="20px"
      fontWeight="700"
      borderRadius="12px"
      transition="transform 60ms ease, box-shadow 60ms ease, filter 120ms ease"
      {...LOOKS[def.look]}
      {...(def.active ? { bg: 'app.accentSubtle', color: 'app.accent' } : {})}
      _hover={{ filter: 'brightness(1.07)' }}
      _active={{ transform: 'translateY(3px)', boxShadow: 'none' }}
      // A key never takes focus, so Enter can't press it as well as "=".
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (longPressed.current) {
          longPressed.current = false
          return
        }
        onPress(def.key)
      }}
      css={{ touchAction: 'manipulation', userSelect: 'none', WebkitTouchCallout: 'none' }}
      {...holdToClear}
    >
      {def.label}
    </Button>
  )
}

/* ---------- The panel ---------- */

/** A Box that is itself the motion element, so it can be fixed in place and animate. */
const MotionBox = motion.create(Box)

function Panel({ onClose }: { onClose: () => void }): React.JSX.Element {
  const scientific = useCalculatorStore((state) => state.scientific)
  const inverse = useCalculatorStore((state) => state.inverse)
  const angle = useCalculatorStore((state) => state.angle)
  const { setScientific, toggleAngle, toggleInverse, press, setSheetHeight } = useCalculatorStore.getState()
  const sheet = useRef<HTMLDivElement>(null)

  // The page makes room for the sheet (MaturaTab), so the task scrolls clear of it.
  useEffect(() => {
    const element = sheet.current
    if (!element) return
    const observer = new ResizeObserver(() => setSheetHeight(element.offsetHeight))
    observer.observe(element)
    return () => {
      observer.disconnect()
      setSheetHeight(0)
    }
  }, [setSheetHeight])

  const onPress = (key: CalcKey): void => {
    if (key === 'inv') toggleInverse()
    else if (key === 'angle') toggleAngle()
    else press(key)
  }

  return (
    // The root itself animates: AnimatePresence only waits for an exit on its child's own motion element.
    <MotionBox
      ref={sheet}
      role="dialog"
      aria-label="Računalo"
      position="fixed"
      zIndex="40"
      left={{ base: '0', md: 'auto' }}
      right={{ base: '0', md: '6' }}
      bottom={{ base: '0', md: '6' }}
      w={{ base: 'auto', md: '360px' }}
      data-calculator
      variants={fadeUp}
      initial="hidden"
      animate="shown"
      exit="exit"
    >
      <Box
        bg="app.surface"
        borderWidth="1px"
        borderColor="app.border"
        borderRadius={{ base: '20px 20px 0 0', md: '16px' }}
        boxShadow="app"
        px="3"
        pt="2.5"
        pb={{ base: 'calc(12px + env(safe-area-inset-bottom))', md: '3' }}
      >
        <Flex align="center" justify="space-between" gap="2" mb="2.5">
          <SegmentedControl
            label="Način računala"
            value={scientific ? 'sci' : 'basic'}
            options={[
              { value: 'basic', label: 'Navadno' },
              { value: 'sci', label: 'Znanstveno' }
            ]}
            onChange={(mode) => setScientific(mode === 'sci')}
            h="34px"
          />
          <IconButton aria-label="Zapri računalo" title="Zapri (Esc)" size="sm" {...iconButton} onClick={onClose}>
            <LuX />
          </IconButton>
        </Flex>

        <Display />

        {scientific && (
          <Grid templateColumns="repeat(6, 1fr)" gap="1.5" mb="1.5">
            {scientificKeys(inverse, angle).map((def) => (
              <Key key={def.key} def={def} height={{ base: '40px', md: '34px' }} onPress={onPress} />
            ))}
          </Grid>
        )}
        <Grid templateColumns="repeat(5, 1fr)" gap="1.5">
          {BASIC.map((def) => (
            <Key key={def.key} def={def} height={{ base: '50px', md: '42px' }} onPress={onPress} />
          ))}
        </Grid>
      </Box>
    </MotionBox>
  )
}

/** The desktop keyboard, while the panel is open. */
const KEYBOARD: Record<string, CalcKey> = {
  '.': '.',
  ',': '.',
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
  '^': 'pow(',
  '(': '(',
  ')': ')',
  '%': '%',
  '!': '!',
  '=': '=',
  Enter: '=',
  Backspace: '⌫',
  Delete: 'clear',
  ArrowLeft: '←',
  ArrowRight: '→'
}

/** `tab`: the tab this calculator belongs to (Matura, the quiz); it shows only there. */
export default function Calculator({ tab }: { tab: TabId }): React.JSX.Element {
  const open = useCalculatorStore((state) => state.open)
  const onItsTab = useNavStore((state) => state.tab === tab)
  const visible = open && onItsTab
  const close = useCallback(() => useCalculatorStore.getState().setOpen(false), [])

  useBackToClose(visible, close)

  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.altKey || event.metaKey || isTypingTarget(event.target)) return
      // A calculator button reached with Tab presses itself on Enter. Anywhere
      // else, Enter is "=", even on the focused Računalo button that opened it.
      const ownButton =
        isActivatableButton(event.target) && (event.target as HTMLElement).closest('[data-calculator]') !== null
      if ((event.key === 'Enter' || event.key === ' ') && ownButton) return
      const key = event.key === 'Escape' ? 'close' : /^\d$/.test(event.key) ? event.key : KEYBOARD[event.key]
      if (!key) return
      event.preventDefault()
      // The tab's own keys (Enter reveals or moves on, a digit scores or answers)
      // and the board's Esc must not act on the same press.
      event.stopImmediatePropagation()
      if (key === 'close') close()
      else useCalculatorStore.getState().press(key)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [visible, close])

  return (
    <Portal>
      <AnimatePresence>{visible && <Panel key="calculator" onClose={close} />}</AnimatePresence>
    </Portal>
  )
}
