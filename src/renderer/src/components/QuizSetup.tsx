import { useEffect, useMemo, useState } from 'react'
import { Box, Button, Flex, Stack, Text } from '@chakra-ui/react'
import { LuHistory, LuPlay } from 'react-icons/lu'
import { card, primaryButton, secondaryButton } from '../theme/styles'
import { LabelledDropdown as Select } from './Dropdown'
import Page from './Page'
import {
  DIFFICULTY_LABELS,
  MAX_QUESTIONS,
  MIN_QUESTIONS,
  RANDOM,
  RAZREDI,
  allSubjects,
  subjectsFor
} from '@shared/curriculum'
import { todayKey } from '@shared/date'
import { countdownLabel, daysUntil, focusExam } from '@shared/exams'
import type { QuestionRequest } from '@shared/types'
import { countMistakes, useQuizStats } from '../lib/quizStats'
import { loadQuizSelection, saveQuizSelection } from '../store/quizPrefs'
import { useExamsStore } from '../store/useExamsStore'
import ExamCalendar from './ExamCalendar'
import QuizStatsPanel from './QuizStatsPanel'
import ToggleSwitch from './ToggleSwitch'

interface Props {
  /** `examFocus`: aim the round at the subject's next exam, if it says what it covers. */
  onStart: (selection: QuestionRequest, examFocus: boolean) => void
  /** Re-ask past mistakes for this selection — no AI call. */
  onReview: (selection: QuestionRequest) => void
}

const RANDOM_OPTION = { value: RANDOM, label: 'Naključno' }

export default function QuizSetup({ onStart, onReview }: Props): React.JSX.Element {
  // Restored from the last session, so the app opens where you left it.
  const saved = useMemo(() => loadQuizSelection(), [])
  const [razred, setRazred] = useState(saved.razred)
  const [predmet, setPredmet] = useState(saved.predmet)
  const [tezavnost, setTezavnost] = useState(saved.tezavnost)
  const [stevilo, setStevilo] = useState(saved.stevilo)
  // Fresh on every visit to the setup screen, so a finished round shows up.
  const stats = useQuizStats('setup')

  // Persist on every change, not only on start — the settings should survive
  // even if the app is closed from the setup screen.
  useEffect(() => {
    saveQuizSelection({ razred, predmet, tezavnost, stevilo })
  }, [razred, predmet, tezavnost, stevilo])

  // With a random class, any subject is fair game; resolveSelection() then
  // picks a class that actually teaches whichever subject is chosen.
  const subjects = useMemo(() => {
    if (!razred) return []
    return razred === RANDOM ? allSubjects() : subjectsFor(razred)
  }, [razred])

  // Primary school and gimnazija have different subject lists, so a subject
  // picked for one level may not exist in the other.
  function changeRazred(next: string): void {
    setRazred(next)
    if (next === RANDOM || predmet === RANDOM) return
    if (predmet && !subjectsFor(next).includes(predmet)) setPredmet('')
  }

  const ready = Boolean(razred && predmet)
  // Mistakes for exactly this class and subject; "Naključno" counts them all.
  const mistakeCount = countMistakes(stats, razred, predmet)
  // The exam this subject's quiz would practise for. A random subject finds its own when drawn.
  const exams = useExamsStore((state) => state.exams)
  const exam = predmet && predmet !== RANDOM ? focusExam(exams, predmet, todayKey()) : undefined
  const [examFocus, setExamFocus] = useState(true)

  return (
    <Page
      eyebrow="Kviz"
      title="Ponovi šolsko snov"
      aside={stats && stats.subjects.length > 0 ? <QuizStatsPanel stats={stats} /> : undefined}
    >
      <Stack {...card} gap="5" p="6">
        <Text fontSize="14px" color="app.textMuted">
          Izberi razred in predmet. Vprašanja so iz slovenskega učnega načrta.
        </Text>

        <Select
          label="Razred"
          value={razred}
          onChange={changeRazred}
          placeholder="Izberi razred…"
          options={[RANDOM_OPTION, ...RAZREDI.map((value) => ({ value, label: value }))]}
        />

        <Select
          label="Predmet"
          value={predmet}
          onChange={setPredmet}
          placeholder={razred ? 'Izberi predmet…' : 'Najprej izberi razred'}
          options={[RANDOM_OPTION, ...subjects.map((value) => ({ value, label: value }))]}
        />

        <Flex gap="4">
          <Box flex="1">
            <Select
              label="Težavnost"
              value={String(tezavnost)}
              onChange={(value) => setTezavnost(Number(value))}
              options={[1, 2, 3].map((level) => ({
                value: String(level),
                label: `${level} — ${DIFFICULTY_LABELS[level].split(' — ')[0]}`
              }))}
            />
          </Box>
          <Box flex="1">
            <Select
              label="Število vprašanj"
              value={String(stevilo)}
              onChange={(value) => setStevilo(Number(value))}
              options={Array.from({ length: MAX_QUESTIONS - MIN_QUESTIONS + 1 }, (_, i) => {
                const n = MIN_QUESTIONS + i
                return { value: String(n), label: String(n) }
              })}
            />
          </Box>
        </Flex>

        <Text fontSize="12px" color="app.textFaint" mt="-2">
          {DIFFICULTY_LABELS[tezavnost]}
        </Text>

        {exam && (
          <Flex
            align="center"
            gap="4"
            p="3.5"
            borderRadius="12px"
            bg={examFocus ? 'app.streakSubtle' : 'app.surfaceSubtle'}
            data-exam-focus
          >
            <Box flex="1" minW="0">
              <Text fontSize="13px" fontWeight="700" color={examFocus ? 'app.streak' : 'app.textMuted'}>
                Vadi za preverjanje · {countdownLabel(daysUntil(exam.date, todayKey()))}
              </Text>
              <Text fontSize="12.5px" color="app.textMuted" lineClamp="2">
                {exam.opis}
              </Text>
            </Box>
            <ToggleSwitch label="Vprašanja iz snovi preverjanja" checked={examFocus} onChange={setExamFocus} />
          </Flex>
        )}

        <Flex gap="2" wrap="wrap">
          <Button
            onClick={() => onStart({ razred, predmet, tezavnost, stevilo }, examFocus)}
            disabled={!ready}
            h="42px"
            px="5"
            gap="2"
            fontSize="14px"
            {...primaryButton}
          >
            <LuPlay /> Začni
          </Button>
          {mistakeCount > 0 && (
            <Button
              onClick={() => onReview({ razred, predmet, tezavnost, stevilo })}
              h="42px"
              px="4"
              gap="2"
              fontSize="14px"
              {...secondaryButton}
              title="Vprašanja z napačnim odgovorom, še enkrat. Brez klica AI."
              data-review
            >
              <LuHistory /> Ponovi napake ({mistakeCount})
            </Button>
          )}
        </Flex>
      </Stack>
      <Box mt="6">
        <ExamCalendar />
      </Box>
    </Page>
  )
}
