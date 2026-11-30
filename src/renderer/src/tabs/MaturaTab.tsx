import { useEffect, useState } from 'react'
import { Box, Button, chakra, Flex, Input, Spinner, Stack, Text } from '@chakra-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import {
  LuArrowLeft,
  LuArrowRight,
  LuBookOpen,
  LuCalculator,
  LuChevronDown,
  LuEye,
  LuFileText,
  LuHistory,
  LuNotebookPen,
  LuPlay,
  LuRefreshCw,
  LuRotateCcw,
  LuSend,
  LuSkipForward,
  LuSquare,
  LuX
} from 'react-icons/lu'
import {
  GRADE_LABELS,
  isMissed,
  mockGrade,
  sittingLabel,
  taskLabel,
  type MaturaSubject,
  type MaturaTask
} from '@shared/matura'
import BoardCard from '../components/Blackboard'
import Calculator from '../components/Calculator'
import ErrorBanner from '../components/ErrorBanner'
import MaturaHints from '../components/MaturaHints'
import MaturaImages, { preloadMaturaImages } from '../components/MaturaImages'
import MaturaSetup from '../components/MaturaSetup'
import Page, { SectionTitle } from '../components/Page'
import SaveToNote from '../components/SaveToNote'
import QuizProgress from '../components/QuizProgress'
import { isActivatableButton, isTypingTarget } from '../lib/hotkeys'
import { percent, tock } from '../lib/quizStats'
import { useBoardStore } from '../store/useBoardStore'
import { useCalculatorStore } from '../store/useCalculatorStore'
import { useMaturaStore } from '../store/useMaturaStore'
import { useNavStore } from '../store/useNavStore'
import { useNotesStore } from '../store/useNotesStore'
import { crossfade, fadeUp, slideAcross } from '../theme/motion'
import { card, field, kicker, primaryButton, quietButton, secondaryButton } from '../theme/styles'

/**
 * Past poklicna matura tasks, one at a time: solve on paper, reveal the official
 * navodila, score yourself. The papers come from Ric via scripts/matura.
 */

const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** What the context panel holds, per subject. */
const CONTEXT_LABEL = { mat: 'Formule', slo: 'Besedilo', ang: 'Besedilo', rac: 'Priloga' } as const

/** Subjects whose exam allows a pocket calculator. */
const usesCalculator = (subject: MaturaSubject): boolean => subject === 'mat' || subject === 'rac'

/**
 * Counts down the pola's writing time; past zero it says so but lets you
 * finish — unless `onTimeUp` is given, as a mock exam's is: then time's up.
 */
function Countdown({
  startedAt,
  minutes,
  onTimeUp
}: {
  startedAt: number
  minutes: number
  onTimeUp?: () => void
}): React.JSX.Element {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const left = Math.round((startedAt + minutes * 60_000 - now) / 1000)
  const over = left <= 0
  useEffect(() => {
    if (over) onTimeUp?.()
  }, [over, onTimeUp])
  const clock = `${Math.floor(Math.abs(left) / 60)}:${String(Math.abs(left) % 60).padStart(2, '0')}`
  return (
    <Text
      fontSize="15px"
      fontWeight="700"
      fontVariantNumeric="tabular-nums"
      color={over ? 'app.danger' : left < 600 ? 'app.streak' : 'app.textMuted'}
      title="Preostali čas"
      data-countdown
    >
      {over ? `Čas je potekel (+${clock})` : clock}
    </Text>
  )
}

/** 0…max as buttons; a number field past 12, where buttons would wrap into a wall. */
function ScorePicker({
  max,
  onScore
}: {
  max: number
  onScore: (points: number) => void
}): React.JSX.Element {
  const [typed, setTyped] = useState('')
  const value = Number(typed)
  const valid = typed.trim() !== '' && Number.isInteger(value) && value >= 0 && value <= max

  if (max > 12) {
    return (
      <Flex gap="2" maxW="280px">
        <Input
          aria-label="Doseženo število točk"
          inputMode="numeric"
          placeholder={`0–${max}`}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && valid) onScore(value)
          }}
          h="42px"
          {...field}
        />
        <Button
          h="42px"
          px="4"
          flexShrink="0"
          {...primaryButton}
          disabled={!valid}
          onClick={() => onScore(value)}
        >
          Shrani
        </Button>
      </Flex>
    )
  }
  return (
    <Flex gap="1.5" wrap="wrap" role="group" aria-label="Doseženo število točk">
      {Array.from({ length: max + 1 }, (_, points) => (
        <Button
          key={points}
          h="42px"
          minW="42px"
          px="3"
          fontSize="15px"
          {...(points === max ? primaryButton : secondaryButton)}
          onClick={() => onScore(points)}
          data-score={points}
        >
          {points}
        </Button>
      ))}
    </Flex>
  )
}

/** The device's voices; none until they load, and none at all in most Android WebViews. */
function useVoices(): SpeechSynthesisVoice[] {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  const [voices, setVoices] = useState(() => synth?.getVoices() ?? [])
  useEffect(() => {
    if (!synth) return
    const update = (): void => setVoices(synth.getVoices())
    synth.addEventListener('voiceschanged', update)
    return () => {
      synth.removeEventListener('voiceschanged', update)
      synth.cancel()
    }
  }, [synth])
  return voices
}

/**
 * Angleščina listening: there is no recording, so the device reads the
 * official transcript aloud. Without a voice, the transcript is offered as
 * text instead; with one, it stays hidden until the solution is shown.
 */
function Listening({
  transcript,
  revealed
}: {
  transcript: string
  revealed: boolean
}): React.JSX.Element {
  const voices = useVoices()
  const [playing, setPlaying] = useState(false)
  const [shown, setShown] = useState(false)
  const voice =
    voices.find((candidate) => candidate.lang.startsWith('en-GB')) ??
    voices.find((candidate) => candidate.lang.startsWith('en'))

  const play = (): void => {
    const synth = window.speechSynthesis
    synth.cancel()
    // One utterance per sentence: some engines stop a long one after ~15 seconds.
    // Speaker labels ("Host:") and the source line aren't read out.
    const sentences = transcript
      .replace(/^[A-Z][\w .']{0,24}:\s*/gm, '')
      .replace(/\(Vir:[^)]*\)/g, '')
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
    sentences.forEach((sentence, at) => {
      const utterance = new SpeechSynthesisUtterance(sentence)
      if (voice) utterance.voice = voice
      utterance.lang = voice?.lang ?? 'en-GB'
      utterance.rate = 0.95
      if (at === sentences.length - 1) utterance.onend = () => setPlaying(false)
      synth.speak(utterance)
    })
    setPlaying(true)
  }
  const stop = (): void => {
    window.speechSynthesis.cancel()
    setPlaying(false)
  }

  return (
    <Box {...card} p="4" data-listening>
      <Flex gap="2" wrap="wrap" align="center">
        {voice ? (
          <Button
            h="38px"
            px="4"
            gap="2"
            fontSize="14px"
            {...secondaryButton}
            onClick={playing ? stop : play}
          >
            {playing ? <LuSquare /> : <LuPlay />} {playing ? 'Ustavi' : 'Predvajaj posnetek'}
          </Button>
        ) : (
          <Text fontSize="13px" color="app.textMuted">
            Ta naprava ne zna brati na glas — preberi prepis posnetka.
          </Text>
        )}
        {(revealed || !voice) && (
          <Button
            h="38px"
            px="3"
            gap="2"
            fontSize="13px"
            {...quietButton}
            aria-expanded={shown}
            onClick={() => setShown((open) => !open)}
          >
            <LuFileText /> {shown ? 'Skrij prepis' : 'Pokaži prepis'}
          </Button>
        )}
      </Flex>
      {shown && (revealed || !voice) && (
        <Text mt="3" fontSize="14px" lineHeight="1.6" color="app.text" whiteSpace="pre-line">
          {transcript}
        </Text>
      )}
    </Box>
  )
}

/**
 * An essay is written in a note: the one already linked to this task, or a
 * new one starting with the link back. In Notes it can then be assessed.
 */
async function writeInNotes(task: MaturaTask, label: string): Promise<void> {
  const notes = useNotesStore.getState()
  const link = `](matura:${task.id})`
  const existing = notes.notes.find((note) => note.body.includes(link))
  if (existing) return notes.openNote(existing.id)
  const note = await notes.save(null, {
    title: `${label} · ${sittingLabel(task)}`.slice(0, 120),
    body: `[Naloga: ${label} · ${sittingLabel(task)}${link}\n\n`
  })
  notes.openNote(note.id)
}

function TaskScreen({ task }: { task: MaturaTask }): React.JSX.Element {
  const {
    tasks,
    index,
    scores,
    revealed,
    timed,
    params,
    startedAt,
    reveal,
    score,
    skip,
    endRound,
    phase,
    limit,
    goTo,
    handIn
  } = useMaturaStore()
  const [contextOpen, setContextOpen] = useState(false)
  const [confirmingHandIn, setConfirmingHandIn] = useState(false)
  const writing = phase === 'writing'
  const calculatorOpen = useCalculatorStore((state) => state.open)
  const sheetHeight = useCalculatorStore((state) => state.sheetHeight)
  const essay = task.kind === 'essay'
  const label = essay && task.title ? task.title : capitalised(taskLabel(task))
  const results = scores.map((value, position) =>
    value === undefined || value === null ? undefined : value === tasks[position].points
  )
  const scored = scores.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const scoredMax = tasks.reduce(
    (sum, item, position) => sum + (typeof scores[position] === 'number' ? item.points : 0),
    0
  )

  // The next task's images load while this one is being solved.
  useEffect(() => {
    const next = tasks[index + 1]
    if (next) preloadMaturaImages([...next.images, ...next.solution])
    preloadMaturaImages(task.solution)
  }, [tasks, index, task])

  // Every round starts with clean boards; within it, each task keeps its own.
  useEffect(() => {
    if (startedAt) useBoardStore.getState().startRound('matura', startedAt)
  }, [startedAt])

  // Neither the calculator nor a fullscreen board outlives the round.
  useEffect(
    () => () => {
      useCalculatorStore.getState().setOpen(false)
      useBoardStore.getState().close()
    },
    []
  )

  return (
    <>
      <Page
        eyebrow={
          <span data-matura-context>
            {phase ? 'Poskusna matura · ' : ''}
            {sittingLabel(task)}
            {task.subject === 'slo' || task.subject === 'ang'
              ? ` · ${task.pola}. izpitna pola`
              : ''}
            {phase === 'scoring' ? ' · ocenjevanje' : ''}
          </span>
        }
        title={
          <Box as="span">
            {label}{' '}
            <Text as="span" color="app.textFaint">
              ({task.points} {tock(task.points)})
            </Text>
          </Box>
        }
        actions={
          <Flex align="center" gap="3">
            {writing && startedAt ? (
              <Countdown startedAt={startedAt} minutes={limit} onTimeUp={handIn} />
            ) : (
              !phase &&
              (params.mode === 'pola' || essay) &&
              timed &&
              startedAt &&
              task.minutes && <Countdown startedAt={startedAt} minutes={task.minutes} />
            )}
            {writing &&
              (confirmingHandIn ? (
                <Flex align="center" gap="1">
                  <Text fontSize="13px" color="app.textMuted" mr="1">
                    Oddaš polo?
                  </Text>
                  <Button h="32px" px="3" fontSize="13px" {...primaryButton} borderRadius="8px" onClick={handIn}>
                    Oddaj
                  </Button>
                  <Button h="32px" px="3" fontSize="13px" {...quietButton} onClick={() => setConfirmingHandIn(false)}>
                    Ne
                  </Button>
                </Flex>
              ) : (
                <Button
                  h="32px"
                  px="3"
                  gap="1.5"
                  fontSize="13px"
                  {...secondaryButton}
                  borderRadius="8px"
                  title="Konec pisanja: potem oceniš vsako nalogo po uradnih navodilih"
                  onClick={() => setConfirmingHandIn(true)}
                >
                  <LuSend /> Oddaj polo
                </Button>
              ))}
            {!writing && (
            <Button
              h="32px"
              px="3"
              gap="1.5"
              fontSize="13px"
              {...secondaryButton}
              borderColor="app.border"
              borderRadius="8px"
              color="app.textMuted"
              _hover={{ bg: 'app.surfaceHover', color: 'app.text' }}
              onClick={endRound}
            >
              <LuX /> Končaj
            </Button>
            )}
          </Flex>
        }
        aside={
          <>
            {writing && (
              <Box {...card} p="5" data-mock-tasks>
                <Text {...kicker} mb="3">
                  Naloge
                </Text>
                <Flex gap="1.5" wrap="wrap">
                  {tasks.map((item, position) => (
                    <Button
                      key={item.id}
                      h="34px"
                      minW="34px"
                      px="2"
                      fontSize="13px"
                      {...(position === index ? primaryButton : secondaryButton)}
                      aria-current={position === index ? 'step' : undefined}
                      title={capitalised(taskLabel(item))}
                      onClick={() => goTo(position)}
                    >
                      {position + 1}
                    </Button>
                  ))}
                </Flex>
                <Text mt="3" fontSize="12px" color="app.textFaint">
                  Rešuj v poljubnem vrstnem redu. Rešitve se pokažejo, ko oddaš polo ali poteče čas.
                </Text>
              </Box>
            )}
            {!writing && (
            <Box {...card} p="5" data-matura-round>
              <Text {...kicker} mb="3">
                Ta krog
              </Text>
              <Text
                fontSize="24px"
                fontWeight="800"
                lineHeight="1.1"
                color="app.text"
                fontVariantNumeric="tabular-nums"
              >
                {scored}
                <Text as="span" fontSize="14px" fontWeight="600" color="app.textFaint">
                  {' '}
                  / {scoredMax} {tock(scoredMax)}
                </Text>
              </Text>
              <Text mt="1" fontSize="12px" color="app.textMuted">
                Naloga {index + 1} od {tasks.length}
              </Text>
            </Box>
            )}
            <BoardCard boardId={`matura:${task.id}`} tab="matura" calculator={usesCalculator(task.subject)} />
          </>
        }
      >
        <Stack gap="5">
          <QuizProgress results={results} current={index} />

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={task.id}
              variants={slideAcross}
              initial="hidden"
              animate="shown"
              exit="exit"
            >
              <Stack gap="4">
                {task.context.length > 0 && (
                  <Box>
                    <chakra.button
                      type="button"
                      display="flex"
                      alignItems="center"
                      gap="2"
                      fontSize="13px"
                      fontWeight="600"
                      color="app.textMuted"
                      cursor="pointer"
                      _hover={{ color: 'app.text' }}
                      aria-expanded={contextOpen}
                      onClick={() => setContextOpen((open) => !open)}
                    >
                      <LuBookOpen /> {CONTEXT_LABEL[task.subject]}
                      <Box
                        as="span"
                        display="flex"
                        transition="transform 160ms ease"
                        transform={contextOpen ? 'rotate(180deg)' : undefined}
                      >
                        <LuChevronDown />
                      </Box>
                    </chakra.button>
                    {contextOpen && (
                      <Box mt="2">
                        <MaturaImages paths={task.context} alt={CONTEXT_LABEL[task.subject]} />
                      </Box>
                    )}
                  </Box>
                )}

                <MaturaImages paths={task.images} alt={label} />

                {task.transcript && (
                  <Listening key={task.id} transcript={task.transcript} revealed={revealed} />
                )}

                {/* No help in a mock: it's exam conditions. */}
                {!revealed && !phase && <MaturaHints key={task.id} task={task} />}

                {!writing && (
                  <Flex align="center" gap="2" wrap="wrap">
                    {essay && (
                      <Button
                        h="32px"
                        px="2.5"
                        gap="1.5"
                        fontSize="13px"
                        {...quietButton}
                        title="Napiši esej v zapiskih; tam ga lahko oceni AI po uradnih merilih"
                        onClick={() => void writeInNotes(task, label).catch(() => {})}
                      >
                        <LuNotebookPen /> Piši v zapiske
                      </Button>
                    )}
                    <SaveToNote
                      key={task.id}
                      sl
                      markdown={() => {
                        const attempt = useMaturaStore.getState().history[task.id]
                        const score = attempt ? ` — zadnjič ${attempt.last}/${attempt.max} ${tock(attempt.max)}` : ''
                        return `[${sittingLabel(task)} · ${label}](matura:${task.id})${score}`
                      }}
                    />
                  </Flex>
                )}

                {!revealed ? (
                  <Flex gap="2" wrap="wrap">
                    {writing ? (
                      <>
                        <Button
                          h="42px"
                          px="4"
                          gap="2"
                          fontSize="14px"
                          {...secondaryButton}
                          disabled={index === 0}
                          onClick={() => goTo(index - 1)}
                        >
                          <LuArrowLeft /> Prejšnja
                        </Button>
                        <Button
                          h="42px"
                          px="5"
                          gap="2"
                          fontSize="14px"
                          {...primaryButton}
                          disabled={index + 1 === tasks.length}
                          onClick={() => goTo(index + 1)}
                        >
                          Naslednja <LuArrowRight />
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          h="42px"
                          px="5"
                          gap="2"
                          fontSize="14px"
                          {...primaryButton}
                          onClick={reveal}
                        >
                          <LuEye /> {essay ? 'Pokaži merila' : 'Pokaži rešitev'}
                        </Button>
                        <Button
                          h="42px"
                          px="4"
                          gap="2"
                          fontSize="14px"
                          {...quietButton}
                          onClick={skip}
                          title="Ne štej te naloge"
                        >
                          <LuSkipForward /> Preskoči
                        </Button>
                      </>
                    )}
                    {usesCalculator(task.subject) && (
                      <Button
                        h="42px"
                        px="4"
                        gap="2"
                        fontSize="14px"
                        {...secondaryButton}
                        {...(calculatorOpen
                          ? {
                              bg: 'app.accentSubtle',
                              borderColor: 'app.accent',
                              color: 'app.accent'
                            }
                          : {})}
                        aria-pressed={calculatorOpen}
                        onClick={() => useCalculatorStore.getState().setOpen(!calculatorOpen)}
                      >
                        <LuCalculator /> Računalo
                      </Button>
                    )}
                  </Flex>
                ) : (
                  <motion.div variants={fadeUp} initial="hidden" animate="shown">
                    <Stack gap="4">
                      <SectionTitle
                        title="Navodila za ocenjevanje"
                        meta={`${task.points} ${tock(task.points)}`}
                      />
                      <MaturaImages paths={task.solution} alt={`Rešitev: ${label}`} />
                      {task.subject === 'mat' && (
                        <Text fontSize="12px" color="app.textFaint">
                          Točka z zvezdico (1*) je postopkovna: dobiš jo za pravilen postopek, tudi
                          če rezultat ni pravilen.
                        </Text>
                      )}
                      <Box {...card} p="4">
                        <Text fontSize="14px" fontWeight="600" color="app.text" mb="3">
                          Koliko točk si dosegel?
                        </Text>
                        <ScorePicker key={task.id} max={task.points} onScore={score} />
                      </Box>
                    </Stack>
                  </motion.div>
                )}
              </Stack>
            </motion.div>
          </AnimatePresence>
        </Stack>
      </Page>
      {/* A phone's calculator sheet covers the end of the page: room to scroll the task clear of it. */}
      {calculatorOpen && sheetHeight > 0 && (
        <Box display={{ base: 'block', md: 'none' }} h={`${sheetHeight}px`} />
      )}
      {usesCalculator(task.subject) && <Calculator tab="matura" />}
    </>
  )
}

/** A mock's grade, how long it took, and where the points went. */
function MockResult(): React.JSX.Element | null {
  const result = useMaturaStore((state) => state.mockResult)
  const tasks = useMaturaStore((state) => state.tasks)
  const scores = useMaturaStore((state) => state.scores)
  if (!result) return null
  const grade = mockGrade(result.points, result.max)
  // The tasks that cost the most points.
  const lost = tasks
    .map((task, position) => ({ task, lost: task.points - (scores[position] ?? 0) }))
    .filter((row) => row.lost > 0)
    .sort((a, b) => b.lost - a.lost)
    .slice(0, 3)
  return (
    <Stack {...card} gap="4" p="6" data-mock-result>
      <Flex align="center" gap="5" wrap="wrap">
        <Flex
          direction="column"
          align="center"
          justify="center"
          boxSize="88px"
          borderRadius="full"
          bg={grade >= 2 ? 'app.successSubtle' : 'app.dangerSubtle'}
          color={grade >= 2 ? 'app.success' : 'app.danger'}
          flexShrink="0"
        >
          <Text fontSize="36px" fontWeight="800" lineHeight="1">
            {grade}
          </Text>
          <Text fontSize="11px" fontWeight="600">
            {GRADE_LABELS[grade]}
          </Text>
        </Flex>
        <Box flex="1" minW="200px">
          <Text fontSize="15px" fontWeight="700" color="app.text">
            Poskusna matura: {percent(result.points, result.max)}
          </Text>
          <Text fontSize="13px" color="app.textMuted">
            Oddano po {result.minutes} od {result.limit} minut.
          </Text>
          {lost.length > 0 && (
            <Text mt="1.5" fontSize="13px" color="app.textMuted">
              Največ točk je šlo pri:{' '}
              {lost.map((row) => `${taskLabel(row.task)} (−${row.lost})`).join(', ')}.
            </Text>
          )}
        </Box>
      </Flex>
      <Text fontSize="12px" color="app.textFaint">
        Ocena je ocenjena po običajni šolski lestvici (50, 63, 76 in 89 % točk). Prave meje določi Državni izpitni
        center za vsak predmet in rok posebej, končna ocena pa združi vse pole.
      </Text>
    </Stack>
  )
}

function FinishedScreen(): React.JSX.Element {
  const { tasks, scores, history, params, start, startTasks, setParams, reset, mockResult } = useMaturaStore()
  const scored = tasks.filter((_, position) => typeof scores[position] === 'number')
  const points = scored.reduce((sum, task) => sum + (scores[tasks.indexOf(task)] ?? 0), 0)
  const max = scored.reduce((sum, task) => sum + task.points, 0)
  const missedHere = scored.filter((task) => isMissed(history[task.id]))

  return (
    <Page
      eyebrow={tasks[0] ? `${mockResult ? 'Poskusna matura · ' : ''}${sittingLabel(tasks[0]).split(' · ')[0]}` : 'Matura'}
      title={
        <Box as="span" fontVariantNumeric="tabular-nums">
          {points}{' '}
          <Text as="span" color="app.textFaint">
            od {max} {tock(max)} · {percent(points, max)}
          </Text>
        </Box>
      }
    >
      <Stack gap="6">
        <MockResult />
        <Box {...card} overflow="hidden">
          {tasks.map((task, position) => {
            const value = scores[position]
            return (
              <Flex
                key={task.id}
                justify="space-between"
                gap="3"
                px="4.5"
                py="3"
                borderTopWidth={position === 0 ? '0' : '1px'}
                borderColor="app.border"
                fontSize="14px"
              >
                <Text color="app.text" truncate>
                  {capitalised(taskLabel(task))}
                  <Text as="span" color="app.textFaint">
                    {' '}
                    · {sittingLabel(task).split(' · ')[1]}
                  </Text>
                </Text>
                <Text
                  flexShrink="0"
                  fontVariantNumeric="tabular-nums"
                  color={
                    value === null || value === undefined
                      ? 'app.textFaint'
                      : value === task.points
                        ? 'app.success'
                        : 'app.danger'
                  }
                >
                  {value === null
                    ? 'preskočeno'
                    : value === undefined
                      ? '—'
                      : `${value} / ${task.points}`}
                </Text>
              </Flex>
            )
          })}
        </Box>
        <Flex gap="2" wrap="wrap">
          <Button h="42px" px="5" gap="2" {...primaryButton} onClick={start}>
            <LuRefreshCw /> Nov krog
          </Button>
          {missedHere.length > 0 && (
            <Button
              h="42px"
              px="4"
              gap="2"
              {...secondaryButton}
              title="Iste naloge še enkrat"
              onClick={() => startTasks(missedHere)}
            >
              <LuHistory /> Ponovi zgrešene ({missedHere.length})
            </Button>
          )}
          <Button
            h="42px"
            px="4"
            gap="2"
            {...quietButton}
            onClick={() => {
              if (params.mode === 'missed' && missedHere.length === 0) setParams({ mode: 'random' })
              reset()
            }}
          >
            <LuRotateCcw /> Spremeni nastavitve
          </Button>
        </Flex>
      </Stack>
    </Page>
  )
}

export default function MaturaTab(): React.JSX.Element {
  const {
    loading,
    loadError,
    catalog,
    status,
    tasks,
    index,
    revealed,
    error,
    load,
    reveal,
    score,
    clearError
  } = useMaturaStore()
  const activeTab = useNavStore((state) => state.tab)
  const task = tasks[index]

  // Loaded the first time the tab is opened, not at app start: the catalog is large.
  useEffect(() => {
    if (activeTab === 'matura' && loading === 'idle') void load()
  }, [activeTab, loading, load])

  // Enter reveals the solution; once it shows, a digit scores the task.
  useEffect(() => {
    if (activeTab !== 'matura' || status !== 'playing' || !task) return
    const onKeyDown = (event: KeyboardEvent): void => {
      // An open calculator or board takes the keyboard: Enter must not reveal the
      // solution under it, and a digit is a number, not a score.
      // (Only this tab's: the calculator and boards are shared with the quiz.)
      const calculatorHere = usesCalculator(task.subject) && useCalculatorStore.getState().open
      if (calculatorHere || useBoardStore.getState().openFor?.startsWith('matura:')) return
      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.repeat ||
        isTypingTarget(event.target)
      )
        return
      if (!revealed && event.key === 'Enter' && !isActivatableButton(event.target)) {
        event.preventDefault()
        reveal()
        return
      }
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)
      if (revealed && digit && task.points <= 9 && Number(digit[1]) <= task.points) {
        event.preventDefault()
        score(Number(digit[1]))
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [activeTab, status, task, revealed, reveal, score])

  function renderScreen(): React.JSX.Element {
    if (loading === 'idle' || (loading === 'loading' && !catalog)) {
      return (
        <Page eyebrow="Poklicna matura" title="Matura">
          <Flex {...card} align="center" gap="3" p="6" color="app.textMuted">
            <Spinner color="app.accent" size="sm" />
            <Text fontSize="14px">Nalagam naloge…</Text>
          </Flex>
        </Page>
      )
    }
    if (loading === 'error' && !catalog) {
      return (
        <Page eyebrow="Poklicna matura" title="Matura">
          <Stack gap="3" align="flex-start">
            <Box alignSelf="stretch">
              <ErrorBanner message={loadError ?? 'Nalog ni bilo mogoče naložiti.'} />
            </Box>
            <Button h="38px" px="4" gap="2" {...secondaryButton} onClick={() => void load()}>
              <LuRefreshCw /> Poskusi znova
            </Button>
          </Stack>
        </Page>
      )
    }
    if (!catalog || catalog.tasks.length === 0) {
      return (
        <Page eyebrow="Poklicna matura" title="Naloge še niso v oblaku">
          <Stack {...card} gap="2" p="6" fontSize="14px" color="app.textMuted">
            <Text>Izpitne pole se pripravijo enkrat, na računalniku, kjer je projekt:</Text>
            <Text as="code" fontSize="13px" color="app.text">
              npm run matura:fetch → npm run matura:build → npm run deploy
            </Text>
            <Text>Potem so naloge na voljo na vseh napravah.</Text>
          </Stack>
        </Page>
      )
    }
    if (status === 'playing' && task) return <TaskScreen task={task} />
    if (status === 'finished') return <FinishedScreen />
    return <MaturaSetup />
  }

  return (
    <Stack gap="4">
      {error && <ErrorBanner message={error} onDismiss={clearError} />}
      {/* initial={false}: the tab opens on whatever screen it is on, no entrance. */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={status === 'playing' ? 'playing' : status}
          variants={crossfade}
          initial="hidden"
          animate="shown"
          exit="exit"
        >
          {renderScreen()}
        </motion.div>
      </AnimatePresence>
    </Stack>
  )
}
