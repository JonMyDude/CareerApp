import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, chakra, Flex, IconButton, Portal, Text } from '@chakra-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import {
  LuCalculator,
  LuEraser,
  LuMaximize2,
  LuMinus,
  LuPenLine,
  LuPlus,
  LuRedo2,
  LuTrash2,
  LuUndo2,
  LuX
} from 'react-icons/lu'
import {
  boundsOf,
  CHALK_COLORS,
  chalkColors,
  clampScale,
  drawBoard,
  drawStroke,
  fitView,
  gridStyle,
  toBoard,
  zoomAt,
  type ChalkColor,
  type Stroke,
  type View
} from '../lib/board'
import { useBackToClose } from '../lib/backButton'
import { isTypingTarget } from '../lib/hotkeys'
import { canRedo, canUndo, strokesOf, useBoardStore } from '../store/useBoardStore'
import { useCalculatorStore } from '../store/useCalculatorStore'
import { useNavStore, type TabId } from '../store/useNavStore'
import { popIn } from '../theme/motion'
import { card, iconButton, kicker } from '../theme/styles'

/**
 * The Matura blackboard: a card under "Ta krog" with a preview of the task's
 * board, and the board itself fullscreen once it's tapped. An endless squared
 * board: draw with the S Pen (or a finger, or the mouse), pan, pinch to zoom.
 *
 * Input:
 *   - pen: draws, with pressure; its side button held erases. Once a pen has
 *     touched the board, fingers stop drawing, so a resting palm can't scribble.
 *   - finger: draws until a pen is seen, pans after. Two fingers pinch-zoom and pan.
 *   - mouse: left draws, middle pans, Ctrl+wheel (or a trackpad pinch) zooms,
 *     the wheel pans.
 * Geometry and ink are in lib/board.ts; the boards, per task, in useBoardStore.
 */

/** Line widths on screen, thin and thick. */
const WIDTHS = { pen: [3, 6], eraser: [24, 48] } as const
/** The S Pen's side button, and a pen's eraser end: either one erases while held. */
const ERASE_BUTTONS = 2 | 32

const CHALK_NAMES: Record<ChalkColor, string> = {
  white: 'Bela kreda',
  yellow: 'Rumena kreda',
  blue: 'Modra kreda',
  pink: 'Roza kreda'
}

/** A Box that is itself the motion element, so it can be fixed in place and animate. */
const MotionBox = motion.create(Box)

function useElementSize(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

/** The task's drawing, fitted into the card. */
function Thumbnail({ strokes }: { strokes: Stroke[] }): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height } = useElementSize(frame)
  const view = useMemo(
    () => (strokes.length === 0 ? { x: 0, y: 0, scale: 0.5 } : fitView(boundsOf(strokes), width, height, 0, 12)),
    [strokes, width, height]
  )

  useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx || width === 0) return
    const ratio = window.devicePixelRatio || 1
    element.width = Math.round(width * ratio)
    element.height = Math.round(height * ratio)
    drawBoard(ctx, strokes, chalkColors(), view, ratio)
  }, [strokes, view, width, height])

  return (
    <Box ref={frame} position="relative" h="120px" borderRadius="10px" overflow="hidden" bgColor="app.board" style={gridStyle(view)}>
      <chakra.canvas ref={canvas} display="block" w="full" h="full" />
      {strokes.length === 0 && (
        <Flex
          position="absolute"
          inset="0"
          align="center"
          justify="center"
          gap="2"
          fontSize="13px"
          fontWeight="600"
          color="var(--app-chalk-white)"
          opacity={0.7}
        >
          <LuPenLine /> Odpri in riši
        </Flex>
      )}
    </Box>
  )
}

/** A floating group of tools over the board. */
function Pill({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Flex
      align="center"
      gap="0.5"
      p="1"
      bg="app.surface"
      borderWidth="1px"
      borderColor="app.border"
      borderRadius="full"
      boxShadow="app"
      pointerEvents="auto"
    >
      {children}
    </Flex>
  )
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children
}: {
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <IconButton
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      size="sm"
      {...iconButton}
      borderRadius="full"
      color={active ? 'app.accent' : 'app.textMuted'}
      bg={active ? 'app.accentSubtle' : 'transparent'}
      _hover={{ bg: active ? 'app.accentSubtle' : 'app.surfaceHover', color: active ? 'app.accent' : 'app.text' }}
      onClick={onClick}
    >
      {children}
    </IconButton>
  )
}

function Fullscreen({
  boardId,
  calculator,
  onClose
}: {
  boardId: string
  calculator: boolean
  onClose: () => void
}): React.JSX.Element {
  const board = useBoardStore((state) => state.boards[boardId])
  const strokes = strokesOf(board)
  const tool = useBoardStore((state) => state.tool)
  const color = useBoardStore((state) => state.color)
  const thick = useBoardStore((state) => state.thick)
  const calculatorOpen = useCalculatorStore((state) => state.open)
  const actions = useBoardStore.getState()
  const surface = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height } = useElementSize(surface)
  const [zoom, setZoom] = useState(100)
  const colors = useMemo(chalkColors, [])

  // What the pointer handlers read lives in refs: they run many times a frame,
  // and a re-render per move would be far too slow.
  const view = useRef<View>(board?.view ?? { x: 0, y: 0, scale: 1 })
  const ink = useRef(strokes)
  const live = useRef<{ id: number; stroke: Stroke; touch: boolean } | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number; type: string }>())
  const pan = useRef<{ id: number } | null>(null)
  const pinch = useRef<{ distance: number; mid: [number, number]; view: View } | null>(null)
  const penSeen = useRef(false)
  const frame = useRef(0)

  const ratio = (): number => window.devicePixelRatio || 1
  const local = (event: { clientX: number; clientY: number }): [number, number] => {
    const rect = canvas.current?.getBoundingClientRect()
    return rect ? [event.clientX - rect.left, event.clientY - rect.top] : [0, 0]
  }
  const touches = (): { x: number; y: number }[] =>
    [...pointers.current.values()].filter((pointer) => pointer.type === 'touch')

  /**
   * The whole board at the current view, next frame: the ink, and the grid
   * behind it. ponytail: redraws every stroke each frame while panning; draw
   * the ink once into an offscreen bitmap if boards ever get big enough to stutter.
   */
  const redraw = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const ctx = canvas.current?.getContext('2d')
      if (!ctx) return
      const shown = live.current ? [...ink.current, live.current.stroke] : ink.current
      drawBoard(ctx, shown, colors, view.current, ratio())
      if (surface.current) Object.assign(surface.current.style, gridStyle(view.current))
      setZoom(Math.round(view.current.scale * 100))
    })
  }, [colors])

  /** Only the newest part of the stroke being drawn, straight onto the canvas. */
  const drawLive = (from: number): void => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !live.current) return
    const r = ratio()
    const { x, y, scale } = view.current
    ctx.setTransform(r * scale, 0, 0, r * scale, r * x, r * y)
    drawStroke(ctx, live.current.stroke, colors, from)
  }

  useEffect(() => {
    const element = canvas.current
    if (!element || width === 0) return
    element.width = Math.round(width * ratio())
    element.height = Math.round(height * ratio())
    redraw()
  }, [width, height, redraw])

  useEffect(() => {
    ink.current = strokes
    redraw()
  }, [strokes, redraw])

  // Where it was left, for the next time it opens.
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      useBoardStore.getState().setView(boardId, view.current)
    },
    [boardId]
  )

  // Ctrl+wheel and a trackpad pinch zoom at the cursor; the wheel pans.
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const [x, y] = local(event)
      view.current = event.ctrlKey
        ? zoomAt(view.current, x, y, Math.exp(-event.deltaY * 0.01))
        : { ...view.current, x: view.current.x - event.deltaX, y: view.current.y - event.deltaY }
      redraw()
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [redraw])

  // Esc closes (the calculator first, if it's open over the board); Ctrl+Z and Ctrl+Y undo and redo.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTypingTarget(event.target)) return
      if (event.key === 'Escape') {
        if (useCalculatorStore.getState().open) return
        event.preventDefault()
        onClose()
        return
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault()
        useBoardStore.getState().undo(boardId)
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault()
        useBoardStore.getState().redo(boardId)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [boardId, onClose])

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>): void {
    const { pointerId, pointerType } = event
    // A palm resting on the screen while the pen writes is ignored.
    if (pointerType === 'touch' && live.current && !live.current.touch) return
    try {
      // Keeps the moves coming when the stroke leaves the canvas, e.g. under a toolbar.
      event.currentTarget.setPointerCapture(pointerId)
    } catch {
      // A pointer that's already gone can't be captured; the stroke still works.
    }
    const [x, y] = local(event)
    pointers.current.set(pointerId, { x, y, type: pointerType })
    if (pointerType === 'pen') {
      penSeen.current = true
      pan.current = null
      pinch.current = null
    }

    const fingers = touches()
    if (pointerType === 'touch' && fingers.length >= 2) {
      // A second finger: pinch. A stroke the first one had just begun is dropped.
      if (live.current?.touch) {
        live.current = null
        redraw()
      }
      pan.current = null
      const [a, b] = fingers
      pinch.current = {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        mid: [(a.x + b.x) / 2, (a.y + b.y) / 2],
        view: view.current
      }
      return
    }
    if ((pointerType === 'mouse' && event.button === 1) || (pointerType === 'touch' && penSeen.current)) {
      pan.current = { id: pointerId }
      return
    }
    if (pointerType === 'mouse' && event.button !== 0) return

    const { tool: current, color: chalk, thick: wide } = useBoardStore.getState()
    const erasing = current === 'eraser' || (pointerType === 'pen' && (event.buttons & ERASE_BUTTONS) !== 0)
    const [bx, by] = toBoard(view.current, x, y)
    live.current = {
      id: pointerId,
      touch: pointerType === 'touch',
      stroke: {
        tool: erasing ? 'eraser' : 'pen',
        color: chalk,
        size: WIDTHS[erasing ? 'eraser' : 'pen'][wide ? 1 : 0] / view.current.scale,
        pressure: pointerType === 'pen',
        points: [bx, by, event.pressure]
      }
    }
    drawLive(0)
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>): void {
    const pointer = pointers.current.get(event.pointerId)
    if (!pointer) return
    const [x, y] = local(event)
    const dx = x - pointer.x
    const dy = y - pointer.y
    pointer.x = x
    pointer.y = y

    if (pinch.current) {
      const [a, b] = touches()
      if (!a || !b) return
      const start = pinch.current
      const scale = clampScale((start.view.scale * Math.hypot(a.x - b.x, a.y - b.y)) / start.distance)
      // The board point under the fingers when they landed stays under them.
      const [bx, by] = toBoard(start.view, start.mid[0], start.mid[1])
      view.current = { scale, x: (a.x + b.x) / 2 - bx * scale, y: (a.y + b.y) / 2 - by * scale }
      redraw()
      return
    }
    if (pan.current?.id === event.pointerId) {
      view.current = { ...view.current, x: view.current.x + dx, y: view.current.y + dy }
      redraw()
      return
    }

    const current = live.current
    if (current?.id !== event.pointerId) return
    const from = current.stroke.points.length
    // Every sample the device took since the last frame, not just the last one: smooth lines.
    // The list can be empty (or missing) for a move that wasn't coalesced.
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? []
    for (const sample of samples.length > 0 ? samples : [event.nativeEvent]) {
      const [bx, by] = toBoard(view.current, ...local(sample))
      current.stroke.points.push(bx, by, sample.pressure)
    }
    drawLive(from)
  }

  function onPointerEnd(event: React.PointerEvent<HTMLCanvasElement>): void {
    pointers.current.delete(event.pointerId)
    const current = live.current
    if (current?.id === event.pointerId) {
      live.current = null
      // A finished stroke is kept; one the system cancelled is dropped.
      if (event.type === 'pointerup') useBoardStore.getState().addStroke(boardId, current.stroke)
      else redraw()
    }
    if (pan.current?.id === event.pointerId) pan.current = null
    if (pinch.current && touches().length < 2) pinch.current = null
  }

  const zoomBy = (factor: number): void => {
    view.current = zoomAt(view.current, width / 2, height / 2, factor)
    redraw()
  }
  const fit = (): void => {
    view.current = fitView(boundsOf(ink.current), width, height)
    redraw()
  }

  return (
    <MotionBox
      position="fixed"
      inset="0"
      zIndex="30"
      bgColor="app.board"
      role="dialog"
      aria-label="Tabla"
      variants={popIn}
      initial="hidden"
      animate="shown"
      exit="exit"
      // The S Pen's button and a long press would open the context menu.
      onContextMenu={(event: React.MouseEvent) => event.preventDefault()}
      data-board
    >
      <Box ref={surface} position="absolute" inset="0">
        <chakra.canvas
          ref={canvas}
          display="block"
          w="full"
          h="full"
          cursor="crosshair"
          css={{ touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        />
      </Box>

      <Flex
        position="absolute"
        top="calc(12px + env(safe-area-inset-top))"
        insetX="3"
        justify="space-between"
        pointerEvents="none"
      >
        <Pill>
          <ToolButton label="Zapri tablo (Esc)" onClick={onClose}>
            <LuX />
          </ToolButton>
        </Pill>
        <Pill>
          <ToolButton label="Razveljavi (Ctrl+Z)" disabled={!canUndo(board)} onClick={() => actions.undo(boardId)}>
            <LuUndo2 />
          </ToolButton>
          <ToolButton label="Uveljavi (Ctrl+Y)" disabled={!canRedo(board)} onClick={() => actions.redo(boardId)}>
            <LuRedo2 />
          </ToolButton>
          <ToolButton label="Pobriši tablo" disabled={strokes.length === 0} onClick={() => actions.clear(boardId)}>
            <LuTrash2 />
          </ToolButton>
          {calculator && (
            <ToolButton
              label="Računalo"
              active={calculatorOpen}
              onClick={() => useCalculatorStore.getState().setOpen(!calculatorOpen)}
            >
              <LuCalculator />
            </ToolButton>
          )}
        </Pill>
      </Flex>

      <Flex
        position="absolute"
        bottom="calc(16px + env(safe-area-inset-bottom))"
        insetX="3"
        justify="center"
        pointerEvents="none"
      >
        <Pill>
          {CHALK_COLORS.map((chalk) => {
            const selected = tool === 'pen' && color === chalk
            return (
              <chakra.button
                key={chalk}
                type="button"
                aria-label={CHALK_NAMES[chalk]}
                title={CHALK_NAMES[chalk]}
                aria-pressed={selected}
                boxSize="26px"
                mx="1"
                borderRadius="full"
                cursor="pointer"
                bg={`var(--app-chalk-${chalk})`}
                boxShadow={selected ? '0 0 0 2px var(--app-surface), 0 0 0 4px var(--app-accent)' : 'none'}
                onClick={() => actions.setColor(chalk)}
              />
            )
          })}
          <ToolButton label="Radirka" active={tool === 'eraser'} onClick={() => actions.setTool('eraser')}>
            <LuEraser />
          </ToolButton>
          <ToolButton label={thick ? 'Tanka črta' : 'Debela črta'} onClick={() => actions.setThick(!thick)}>
            <Box boxSize={thick ? '12px' : '6px'} borderRadius="full" bg="currentColor" />
          </ToolButton>
          <Box w="1px" h="20px" bg="app.border" mx="1" />
          <Box display={{ base: 'none', md: 'contents' }}>
            <ToolButton label="Pomanjšaj" onClick={() => zoomBy(0.8)}>
              <LuMinus />
            </ToolButton>
          </Box>
          <Button
            h="32px"
            minW="56px"
            px="2"
            fontSize="12px"
            fontWeight="700"
            fontVariantNumeric="tabular-nums"
            {...iconButton}
            borderRadius="full"
            color="app.textMuted"
            title="Prilagodi pogled risbi"
            onClick={fit}
          >
            {zoom} %
          </Button>
          <Box display={{ base: 'none', md: 'contents' }}>
            <ToolButton label="Povečaj" onClick={() => zoomBy(1.25)}>
              <LuPlus />
            </ToolButton>
          </Box>
        </Pill>
      </Flex>
    </MotionBox>
  )
}

/**
 * The card under "Ta krog": the board of the Matura task or quiz question on
 * screen, in miniature, which opens it fullscreen. Android's Back closes the
 * fullscreen board, as does Esc.
 *
 * `boardId` is "scope:id" (see useBoardStore), `tab` the tab it lives on, and
 * `calculator` puts the calculator on the board's toolbar.
 */
export default function BoardCard({
  boardId,
  tab,
  calculator
}: {
  boardId: string
  tab: TabId
  calculator: boolean
}): React.JSX.Element {
  const strokes = useBoardStore((state) => strokesOf(state.boards[boardId]))
  const isOpen = useBoardStore((state) => state.openFor === boardId)
  const onItsTab = useNavStore((state) => state.tab === tab)
  // Every tab stays mounted, so the fixed board must not float over the others.
  const visible = isOpen && onItsTab
  const close = useCallback(() => useBoardStore.getState().close(), [])
  useBackToClose(visible, close)

  return (
    <>
      <chakra.button
        type="button"
        display="block"
        w="full"
        textAlign="left"
        {...card}
        p="4"
        cursor="pointer"
        transition="border-color 120ms ease"
        _hover={{ borderColor: 'app.borderStrong' }}
        aria-label="Odpri tablo"
        onClick={() => useBoardStore.getState().open(boardId)}
        data-board-card
      >
        <Flex align="center" justify="space-between" mb="3" color="app.textFaint">
          <Text {...kicker}>Tabla</Text>
          <LuMaximize2 />
        </Flex>
        <Thumbnail strokes={strokes} />
      </chakra.button>
      <Portal>
        <AnimatePresence>
          {visible && <Fullscreen key="board" boardId={boardId} calculator={calculator} onClose={close} />}
        </AnimatePresence>
      </Portal>
    </>
  )
}
