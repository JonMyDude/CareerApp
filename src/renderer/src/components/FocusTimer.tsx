import { useEffect, useRef, useState } from 'react'
import { Box, Button, chakra, Flex, IconButton, Portal, Stack, Text } from '@chakra-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { LuCoffee, LuPlay, LuSquare, LuTimer, LuX } from 'react-icons/lu'
import { allSubjects } from '@shared/curriculum'
import { todayKey } from '@shared/date'
import { useExamsStore } from '../store/useExamsStore'
import { endsAt, lastSubject, useFocusStore, type Running } from '../store/useFocusStore'
import { popIn } from '../theme/motion'
import { gradientFill, iconButton, kicker, primaryButton, quietButton, secondaryButton } from '../theme/styles'
import Dropdown from './Dropdown'
import SegmentedControl from './SegmentedControl'

const LENGTHS = [25, 45, 60].map((minutes) => ({ value: minutes, label: `${minutes} min` }))
const BREAK_MINUTES = 5

/** "24:13" */
export const clock = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Re-renders every second while `on`. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return now
}

const label = (running: Running): string => (running.kind === 'break' ? 'Break' : running.subject)

/** The subjects to focus on: the coming exams' first, then the curriculum's. */
function subjects(): string[] {
  const today = todayKey()
  const coming = useExamsStore
    .getState()
    .exams.filter((exam) => exam.date >= today)
    .map((exam) => exam.predmet)
  return [...new Set([...coming, ...allSubjects(), 'Drugo'])]
}

/**
 * The timer itself, floating by whatever opened it: pick a subject and a
 * length, start, and see this week's minutes per subject. Escape or a click
 * elsewhere closes it; the timer keeps running.
 */
export function FocusPanel({
  at,
  onClose
}: {
  at: { x: number; y: number } | null
  onClose: () => void
}): React.JSX.Element {
  const { running, finished, summary, error, loadSummary, start, startBreak, stop, dismiss } = useFocusStore()
  const options = subjects()
  const [subject, setSubject] = useState(options[0])
  // Picked as it opens, when the exams are in: the last subject, or the next exam's.
  useEffect(() => {
    if (!at) return
    const last = lastSubject()
    setSubject(options.includes(last) ? last : options[0])
  }, [at])
  const [minutes, setMinutes] = useState(25)
  const panel = useRef<HTMLDivElement>(null)
  const now = useNow(Boolean(at && running))

  useEffect(() => {
    if (!at) return
    void loadSummary()
    const close = (event: Event): void => {
      // The subject dropdown's list is portalled outside the panel.
      if (
        event.target instanceof Element &&
        (panel.current?.contains(event.target) || event.target.closest('[role="listbox"]'))
      )
        return
      onClose()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [at, onClose, loadSummary])

  const most = Math.max(1, ...(summary?.week.map((row) => row.minutes) ?? [1]))

  return (
    <Portal>
      <AnimatePresence>
        {at && (
          <motion.div
            key="focus"
            ref={panel}
            variants={popIn}
            initial="hidden"
            animate="shown"
            exit="exit"
            role="dialog"
            aria-label="Focus timer"
            style={{
              position: 'fixed',
              left: Math.max(8, Math.min(at.x, window.innerWidth - 328)),
              top: Math.max(8, Math.min(at.y, window.innerHeight - 470)),
              zIndex: 50,
              width: 320
            }}
          >
            <Stack
              gap="4"
              p="5"
              bg="app.surface"
              borderWidth="1px"
              borderColor="app.border"
              borderRadius="16px"
              boxShadow="var(--app-menu-shadow)"
            >
              <Flex align="center" justify="space-between">
                <Text {...kicker}>Focus</Text>
                <IconButton aria-label="Close" size="xs" {...iconButton} onClick={onClose}>
                  <LuX />
                </IconButton>
              </Flex>

              {running ? (
                <Stack gap="3" align="center" py="2">
                  <Text
                    fontSize="44px"
                    fontWeight="800"
                    lineHeight="1"
                    fontVariantNumeric="tabular-nums"
                    color="app.text"
                  >
                    {clock(endsAt(running) - now)}
                  </Text>
                  <Text fontSize="13px" color="app.textMuted">
                    {label(running)} · {running.minutes} min
                  </Text>
                  <Button h="38px" px="4" gap="2" {...secondaryButton} onClick={stop}>
                    <LuSquare /> Stop
                  </Button>
                </Stack>
              ) : finished ? (
                <Stack gap="3">
                  <Text fontSize="15px" fontWeight="700" color="app.text">
                    {finished.kind === 'break'
                      ? 'Break is over.'
                      : !finished.early
                        ? `Done: ${finished.minutes} min of ${finished.subject}.`
                        : finished.minutes > 0
                          ? `Stopped: ${finished.minutes} min of ${finished.subject} logged.`
                          : 'Stopped within the first minute: nothing logged.'}
                  </Text>
                  <Flex gap="2" wrap="wrap">
                    {finished.kind === 'focus' && (
                      <Button h="36px" px="3" gap="2" {...secondaryButton} onClick={() => startBreak(BREAK_MINUTES)}>
                        <LuCoffee /> {BREAK_MINUTES} min break
                      </Button>
                    )}
                    <Button h="36px" px="3" gap="2" {...primaryButton} onClick={() => start(subject, minutes)}>
                      <LuPlay /> Another {minutes} min
                    </Button>
                    <Button h="36px" px="3" {...quietButton} onClick={dismiss}>
                      Change
                    </Button>
                  </Flex>
                </Stack>
              ) : (
                <Stack gap="3">
                  <Dropdown
                    label="Subject"
                    value={subject}
                    options={options.map((value) => ({ value, label: value }))}
                    onChange={setSubject}
                    bg="app.surfaceSubtle"
                  />
                  <SegmentedControl
                    label="Length"
                    value={minutes}
                    options={LENGTHS}
                    onChange={setMinutes}
                    bg="app.surfaceSubtle"
                  />
                  <Button h="40px" gap="2" {...primaryButton} onClick={() => start(subject, minutes)}>
                    <LuPlay /> Start
                  </Button>
                </Stack>
              )}

              {summary && (summary.today > 0 || summary.week.length > 0) && (
                <Box pt="3" borderTopWidth="1px" borderColor="app.border">
                  <Text fontSize="12px" color="app.textMuted" mb="2">
                    Today {summary.today} min · this week
                  </Text>
                  <Stack gap="1.5">
                    {summary.week.slice(0, 5).map((row) => (
                      <Box key={row.subject} fontSize="12px">
                        <Flex justify="space-between" color="app.text">
                          <Text truncate>{row.subject}</Text>
                          <Text color="app.textFaint" fontVariantNumeric="tabular-nums">
                            {row.minutes} min
                          </Text>
                        </Flex>
                        <Box h="4px" mt="0.5" borderRadius="full" bg="app.border" overflow="hidden">
                          <Box h="full" borderRadius="full" {...gradientFill} w={`${(row.minutes / most) * 100}%`} />
                        </Box>
                      </Box>
                    ))}
                  </Stack>
                </Box>
              )}
              {error && (
                <Text fontSize="12px" color="app.danger">
                  {error}
                </Text>
              )}
            </Stack>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  )
}

/** What the rail's Focus item says: its name, or the time left. */
export function useFocusLabel(): string {
  const running = useFocusStore((state) => state.running)
  const now = useNow(Boolean(running))
  return running ? `${clock(endsAt(running) - now)} · ${label(running)}` : 'Focus'
}

/** On a phone, while a session runs: the time left, floating above the tab bar. */
export function FocusPill({ onOpen }: { onOpen: (at: { x: number; y: number }) => void }): React.JSX.Element | null {
  const running = useFocusStore((state) => state.running)
  const now = useNow(Boolean(running))
  if (!running) return null
  return (
    <chakra.button
      type="button"
      hideFrom="md"
      position="fixed"
      right="3"
      bottom="calc(92px + env(safe-area-inset-bottom))"
      zIndex="11"
      display="flex"
      alignItems="center"
      gap="1.5"
      h="34px"
      px="3"
      borderRadius="full"
      cursor="pointer"
      fontSize="13px"
      fontWeight="700"
      fontVariantNumeric="tabular-nums"
      color="app.accentFg"
      {...gradientFill}
      boxShadow="var(--app-menu-shadow)"
      aria-label="Focus timer"
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        onOpen({ x: box.right - 320, y: box.top - 480 })
      }}
    >
      <LuTimer /> {clock(endsAt(running) - now)}
    </chakra.button>
  )
}
