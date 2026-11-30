import { useEffect, useMemo } from 'react'
import { Box, Button, Flex, Grid, Stack, Text } from '@chakra-ui/react'
import { LuArrowRight, LuCircleHelp, LuHistory, LuPlay, LuRefreshCw, LuRotateCcw, LuX } from 'react-icons/lu'
import { GEO_COUNTS, pickTargets, type GeoMode } from '@shared/geo'
import {
  MEAT_ANIMAL_LABELS,
  MEAT_ANIMALS,
  MEAT_QUESTION_LABELS,
  meatTargets,
  type MeatAnimal,
  type MeatQuestion
} from '@shared/meat'
import ErrorBanner from '../components/ErrorBanner'
import ForgetProgress from '../components/ForgetProgress'
import AnimalDiagram from '../components/meat/AnimalDiagram'
import Page from '../components/Page'
import QuizProgress from '../components/QuizProgress'
import SegmentedControl from '../components/SegmentedControl'
import { isActivatableButton, isTypingTarget } from '../lib/hotkeys'
import { useMeatStore } from '../store/useMeatStore'
import { useNavStore } from '../store/useNavStore'
import { card, kicker, primaryButton, quietButton, secondaryButton } from '../theme/styles'

const ANIMAL_OPTIONS: { value: MeatAnimal | 'all'; label: string }[] = [
  ...MEAT_ANIMALS.map((value) => ({ value, label: MEAT_ANIMAL_LABELS[value] })),
  { value: 'all', label: 'Vse' }
]
const QUESTION_OPTIONS = (['sl-en', 'en-sl', 'map'] as const).map((value) => ({
  value,
  label: MEAT_QUESTION_LABELS[value]
}))
const MODE_OPTIONS: { value: GeoMode; label: string }[] = [
  { value: 'random', label: 'Naključno' },
  { value: 'missed', label: 'Ponovi zgrešene' }
]
const PROMPT: Record<MeatQuestion, string> = {
  'sl-en': 'Kako se reče po angleško?',
  'en-sl': 'Kako se reče po slovensko?',
  map: 'Kateri kos je označen?'
}

/** A setup control with its name over it, as in the other setups. */
function Labelled({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <Box>
      <Text fontSize="13px" fontWeight="600" color="app.textMuted" mb="1.5">
        {label}
      </Text>
      {children}
    </Box>
  )
}

/**
 * Meso: the cuts of beef, pork and chicken, between Slovene and English, or
 * read off the animal. After each answer the animal shows where the cut is.
 * No AI call: the cuts are in shared/meat.ts, the progress in the cloud.
 */
export default function MeatTab(): React.JSX.Element {
  const store = useMeatStore()
  const { setup, history, status, round, targets, index, answers, error } = store
  const active = useNavStore((state) => state.tab === 'meat')

  // The progress is loaded the first time the tab opens, not at app start.
  useEffect(() => {
    if (active && !store.loaded) void store.loadHistory()
  }, [active])

  const pool = useMemo(() => meatTargets(setup.animal, setup.question), [setup.animal, setup.question])
  const target = targets[index]
  const answer = answers[index]
  const playing = status === 'playing'
  const question = round?.question ?? setup.question

  // 1–4 answer, Enter moves on.
  useEffect(() => {
    if (!active || !playing || !target) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.altKey || event.metaKey || isTypingTarget(event.target)) return
      if (!answer && /^[1-4]$/.test(event.key)) {
        event.preventDefault()
        store.answer(target.options[Number(event.key) - 1] ?? null)
      } else if (answer && event.key === 'Enter' && !isActivatableButton(event.target)) {
        event.preventDefault()
        store.next()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active, playing, target, answer, store])

  function begin(mode = setup.mode): void {
    store.start(pickTargets(pool, history, mode, setup.count))
  }

  const known = pool.filter((item) => history[item.id]?.last).length
  const missed = pool.filter((item) => history[item.id] && !history[item.id].last).length
  const right = answers.filter((item) => item.correct).length
  const misses = answers.filter((item) => !item.correct)

  return (
    <Page eyebrow={MEAT_QUESTION_LABELS[question]} title="Meso">
      <Stack gap="4" maxW="560px" data-meat>
        {error && <ErrorBanner message={error} onDismiss={store.clearError} />}

        {status === 'setup' && (
          <Stack {...card} gap="4" p="5" data-meat-setup>
            <Text fontSize="13px" color="app.textMuted">
              Kosi govedine, svinjine in piščanca, po slovensko in angleško. Po odgovoru se na živali pokaže, od kod
              je kos.
            </Text>
            <Flex gap="5" rowGap="4" wrap="wrap">
              <Labelled label="Žival">
                <SegmentedControl
                  label="Žival"
                  value={setup.animal}
                  options={ANIMAL_OPTIONS}
                  onChange={(animal) => store.setSetup({ animal })}
                  bg="app.surfaceSubtle"
                />
              </Labelled>
              <Labelled label="Vprašanje">
                <SegmentedControl
                  label="Vprašanje"
                  value={setup.question}
                  options={QUESTION_OPTIONS}
                  onChange={(value) => store.setSetup({ question: value })}
                  bg="app.surfaceSubtle"
                />
              </Labelled>
            </Flex>
            <Flex gap="5" rowGap="4" wrap="wrap">
              <Labelled label="Število">
                <SegmentedControl
                  label="Število"
                  value={setup.count}
                  options={GEO_COUNTS.map((count) => ({ value: count, label: String(count) }))}
                  onChange={(count) => store.setSetup({ count })}
                  bg="app.surfaceSubtle"
                />
              </Labelled>
              <Labelled label="Način">
                <SegmentedControl
                  label="Način"
                  value={setup.mode}
                  options={MODE_OPTIONS}
                  onChange={(mode) => store.setSetup({ mode })}
                  bg="app.surfaceSubtle"
                />
              </Labelled>
            </Flex>
            <Flex align="center" justify="space-between" gap="3" wrap="wrap">
              <Text fontSize="12.5px" color="app.textFaint" data-meat-known>
                {known} od {pool.length} znaš · {missed} zgrešenih
              </Text>
              <Button
                h="40px"
                px="5"
                gap="2"
                {...primaryButton}
                disabled={setup.mode === 'missed' && missed === 0}
                onClick={() => begin()}
              >
                {setup.mode === 'missed' ? <LuHistory /> : <LuPlay />}
                {setup.mode === 'missed' && missed === 0 ? 'Ni zgrešenih' : 'Začni'}
              </Button>
            </Flex>
            <ForgetProgress forget={store.forget} />
          </Stack>
        )}

        {playing && target && (
          <Stack {...card} gap="4" p="4" data-meat-round>
            <QuizProgress results={targets.map((_, at) => answers[at]?.correct)} current={index} />
            <Flex align="center" justify="space-between" gap="2">
              <Text fontSize="12px" color="app.textFaint">
                {MEAT_ANIMAL_LABELS[target.animal]} · {PROMPT[question]} · {index + 1} od {targets.length}
              </Text>
              <Button h="26px" px="2" gap="1" fontSize="12px" {...quietButton} onClick={store.finish} data-meat-finish>
                <LuX /> Končaj
              </Button>
            </Flex>
            {target.prompt && (
              <Text fontSize="26px" fontWeight="800" lineHeight="1.2" color="app.text" data-meat-prompt>
                {target.prompt}
              </Text>
            )}
            {/* "map" lights the cut to name; otherwise it lights up once answered. */}
            <AnimalDiagram
              animal={target.animal}
              highlight={question === 'map' || answer ? target.cut.id : null}
            />
            <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="2" data-meat-options>
              {target.options.map((option, at) => {
                const isRight = answer && option === target.name
                const isWrong = answer && option === answer.picked && !answer.correct
                return (
                  <Button
                    key={option}
                    h="48px"
                    justifyContent="flex-start"
                    gap="2"
                    {...secondaryButton}
                    {...(isRight && { borderColor: 'app.success', color: 'app.success' })}
                    {...(isWrong && { borderColor: 'app.danger', color: 'app.danger' })}
                    disabled={Boolean(answer)}
                    _disabled={{ opacity: isRight || isWrong ? 1 : 0.5, cursor: 'default' }}
                    onClick={() => store.answer(option)}
                  >
                    <Text as="span" fontSize="12px" color="app.textFaint" fontVariantNumeric="tabular-nums">
                      {at + 1}
                    </Text>
                    <Text as="span" truncate>
                      {option}
                    </Text>
                  </Button>
                )
              })}
            </Grid>
            {!answer ? (
              <Flex align="center" justify="space-between" gap="2">
                <Text fontSize="12.5px" color="app.textFaint">
                  Tipke 1–4 izberejo odgovor.
                </Text>
                <Button h="34px" px="3" gap="1.5" fontSize="13px" {...quietButton} onClick={() => store.answer(null)}>
                  <LuCircleHelp /> Ne vem
                </Button>
              </Flex>
            ) : (
              <Stack gap="3">
                <Text
                  fontSize="14px"
                  fontWeight="600"
                  color={answer.correct ? 'app.success' : 'app.danger'}
                  data-meat-verdict
                >
                  {answer.correct ? 'Pravilno!' : 'Narobe.'}{' '}
                  <Text as="span" fontWeight="400" color="app.textMuted">
                    {target.cut.sl} = {target.cut.en}
                  </Text>
                </Text>
                <Button h="40px" gap="2" {...primaryButton} onClick={store.next}>
                  {index + 1 < targets.length ? 'Naprej' : 'Rezultat'} <LuArrowRight />
                </Button>
              </Stack>
            )}
          </Stack>
        )}

        {status === 'finished' && (
          <Stack {...card} gap="4" p="5" data-meat-result>
            <Box>
              <Text {...kicker} mb="1">
                Meso · {MEAT_QUESTION_LABELS[question]}
              </Text>
              <Text fontSize="26px" fontWeight="800" color="app.text" fontVariantNumeric="tabular-nums">
                {right}
                <Text as="span" fontSize="15px" fontWeight="600" color="app.textFaint">
                  {' '}
                  od {answers.length} pravilnih
                </Text>
              </Text>
            </Box>
            {misses.length > 0 && (
              <Stack gap="1">
                <Text fontSize="12px" color="app.textFaint">
                  Zgrešeni:
                </Text>
                {misses.map((item) => (
                  <Text key={item.target.id} fontSize="13.5px" color="app.text">
                    {MEAT_ANIMAL_LABELS[item.target.animal]}: {item.target.cut.sl} = {item.target.cut.en}
                    <Text as="span" color="app.textFaint">
                      {item.picked ? ` · ne ${item.picked}` : ' · ne vem'}
                    </Text>
                  </Text>
                ))}
              </Stack>
            )}
            <Flex gap="2" wrap="wrap">
              <Button h="40px" px="4" gap="2" {...primaryButton} onClick={() => begin('random')}>
                <LuRefreshCw /> Nov krog
              </Button>
              {misses.length > 0 && (
                <Button
                  h="40px"
                  px="4"
                  gap="2"
                  {...secondaryButton}
                  onClick={() => store.start(misses.map((item) => item.target))}
                >
                  <LuHistory /> Ponovi zgrešene
                </Button>
              )}
              <Button h="40px" px="3" gap="2" {...quietButton} onClick={store.reset}>
                <LuRotateCcw /> Nastavitve
              </Button>
            </Flex>
          </Stack>
        )}
      </Stack>
    </Page>
  )
}
