import { useEffect, useMemo, useState } from 'react'
import { Box, Button, chakra, Flex, Grid, Spinner, Stack, Text } from '@chakra-ui/react'
import { LuArrowRight, LuCircleHelp, LuHistory, LuPlay, LuRefreshCw, LuRotateCcw, LuX } from 'react-icons/lu'
import {
  BRAND_CATEGORY_LABELS,
  BRAND_ESSENTIAL,
  BRAND_QUESTION_LABELS,
  brandTargets,
  essentialOnly,
  type BrandCategory,
  type BrandCredit,
  type BrandData,
  type BrandQuestion
} from '@shared/brand'
import { GEO_COUNTS, pickTargets, type GeoMode } from '@shared/geo'
import ErrorBanner from '../components/ErrorBanner'
import ForgetProgress from '../components/ForgetProgress'
import ToggleSwitch from '../components/ToggleSwitch'
import Page from '../components/Page'
import QuizProgress from '../components/QuizProgress'
import SegmentedControl from '../components/SegmentedControl'
import { isActivatableButton, isTypingTarget } from '../lib/hotkeys'
import { useBirdStore, useBrandStore, useFlowerStore, type ImageQuizStore } from '../store/useBrandStore'
import { useNavStore, type TabId } from '../store/useNavStore'
import { card, kicker, primaryButton, quietButton, secondaryButton } from '../theme/styles'

/** A setup control with its name over it, as the Matura and quiz setups have. */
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

/** Each image's URL by file name: only URLs, never inlined, so an image loads when shown. */
const IMAGES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../brand/*/*.webp', {
      eager: true,
      query: '?no-inline',
      import: 'default'
    })
  ).map(([path, url]) => [path.slice('../brand/'.length), url])
)

interface Loaded {
  data: BrandData
  /** By "cars/audi-logo.webp". */
  credits: Map<string, BrandCredit>
}

/** The category's list and the credits, fetched the first time the tab opens. */
async function loadCategory(category: BrandCategory): Promise<Loaded> {
  const [data, credits] = await Promise.all([
    import(`../brand/${category}.json`).then((module) => module.default as BrandData),
    import('../brand/attribution.json').then((module) => module.default as BrandCredit[])
  ])
  return {
    data,
    credits: new Map(credits.map((credit) => [credit.file, credit]))
  }
}

const MODE_OPTIONS: { value: GeoMode; label: string }[] = [
  { value: 'random', label: 'Naključno' },
  { value: 'missed', label: 'Ponovi zgrešene' }
]

interface ImageQuizProps {
  tab: TabId
  title: string
  eyebrow: string
  intro: string
  /** More than one: a Kategorija choice. */
  categories: BrandCategory[]
  /** More than one: a Vprašanje choice. */
  questions: BrandQuestion[]
  /** The line over the image, per question. */
  prompts: Partial<Record<BrandQuestion, string>>
  useStore: ImageQuizStore
}

/** Brand: a logo or a photo of a car, and four brand names. */
export default function BrandTab(): React.JSX.Element {
  return (
    <ImageQuiz
      tab="brand"
      title="Brand"
      eyebrow="Avtomobili"
      intro="Dobiš logo ali fotografijo in izbereš, katera znamka je to. Štiri možnosti, ena prava."
      categories={['cars']}
      questions={['logo', 'car']}
      prompts={{ logo: 'Čigav je ta logo?', car: 'Katera znamka je to?' }}
      useStore={useBrandStore}
    />
  )
}

/** Ptice: a photo of a common Slovenian bird, and four names. */
export function BirdsTab(): React.JSX.Element {
  return (
    <ImageQuiz
      tab="birds"
      title="Ptice"
      eyebrow="Pogoste slovenske ptice"
      intro="Dobiš fotografijo ptice in izbereš njeno slovensko ime. Po odgovoru še latinsko."
      categories={['birds']}
      questions={['car']}
      prompts={{ car: 'Katera ptica je to?' }}
      useStore={useBirdStore}
    />
  )
}

/** Rože: a photo of a common Slovenian flower, and four names. */
export function FlowersTab(): React.JSX.Element {
  return (
    <ImageQuiz
      tab="flowers"
      title="Rože"
      eyebrow="Pogoste slovenske rože"
      intro="Dobiš fotografijo rože in izbereš njeno slovensko ime. Po odgovoru še latinsko."
      categories={['flowers']}
      questions={['car']}
      prompts={{ car: 'Katera roža je to?' }}
      useStore={useFlowerStore}
    />
  )
}

/**
 * An image and four names to pick from: Brand's logos and car photos, and the
 * birds and flowers of Ptice and Rože. No AI call: the images are bundled
 * (scripts/brand/build.ts), the progress is in the cloud, a document per tab.
 */
function ImageQuiz({
  tab,
  title,
  eyebrow,
  intro,
  categories,
  questions,
  prompts,
  useStore
}: ImageQuizProps): React.JSX.Element {
  const store = useStore()
  const { setup, history, status, round, targets, index, answers, error } = store
  const active = useNavStore((state) => state.tab === tab)
  const [loaded, setLoaded] = useState<Partial<Record<BrandCategory, Loaded>>>({})
  const [loadError, setLoadError] = useState<string | null>(null)

  const category = round?.category ?? setup.category
  const data = loaded[category]

  // Loaded the first time the tab opens, not at app start.
  useEffect(() => {
    if (!active) return
    if (!store.loaded) void store.loadHistory()
    if (data) return
    loadCategory(category)
      .then((result) => setLoaded((current) => ({ ...current, [category]: result })))
      .catch((failure) => setLoadError((failure as Error).message))
  }, [active, category, data])

  const essential = Boolean(setup.essential && BRAND_ESSENTIAL[category])
  const pool = useMemo(
    () => (data ? brandTargets(essentialOnly(data.data, category, essential), setup.question) : []),
    [data, category, essential, setup.question]
  )
  const target = targets[index]
  const answer = answers[index]
  const playing = status === 'playing'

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
  const question = round?.question ?? setup.question
  const credit = target && data?.credits.get(`${category}/${target.image}`)

  return (
    <Page eyebrow={eyebrow} title={title}>
      <Stack gap="4" maxW="560px" data-brand>
        {error && <ErrorBanner message={error} onDismiss={store.clearError} />}
        {loadError && <ErrorBanner message={loadError} onDismiss={() => setLoadError(null)} />}

        {status === 'setup' && (
          <Stack {...card} gap="4" p="5" data-brand-setup>
            <Text fontSize="13px" color="app.textMuted">
              {intro}
            </Text>
            {/* A choice only shows when there is one to make: Ptice and Rože have a single category and question. */}
            {(categories.length > 1 || questions.length > 1) && (
              <Flex gap="5" rowGap="4" wrap="wrap">
                {categories.length > 1 && (
                  <Labelled label="Kategorija">
                    <SegmentedControl
                      label="Kategorija"
                      value={setup.category}
                      options={categories.map((value) => ({ value, label: BRAND_CATEGORY_LABELS[value] }))}
                      onChange={(value) => store.setSetup({ category: value })}
                      bg="app.surfaceSubtle"
                    />
                  </Labelled>
                )}
                {questions.length > 1 && (
                  <Labelled label="Vprašanje">
                    <SegmentedControl
                      label="Vprašanje"
                      value={setup.question}
                      options={questions.map((value) => ({ value, label: BRAND_QUESTION_LABELS[value] }))}
                      onChange={(value) => store.setSetup({ question: value })}
                      bg="app.surfaceSubtle"
                    />
                  </Labelled>
                )}
              </Flex>
            )}
            <Flex gap="5" rowGap="4" wrap="wrap">
              <Labelled label="Število">
                <SegmentedControl
                  label="Število"
                  value={setup.count}
                  options={GEO_COUNTS.map((count) => ({
                    value: count,
                    label: String(count)
                  }))}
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
            {BRAND_ESSENTIAL[setup.category] && (
              <Flex align="center" justify="space-between" gap="4">
                <Box>
                  <Text fontSize="14px" fontWeight="600" color="app.text">
                    Samo znane
                  </Text>
                  <Text fontSize="12px" color="app.textFaint">
                    Le tiste, ki bi jih moral poznati vsak ({BRAND_ESSENTIAL[setup.category]!.length}).
                  </Text>
                </Box>
                <ToggleSwitch
                  label="Samo znane"
                  checked={setup.essential}
                  onChange={(value) => store.setSetup({ essential: value })}
                />
              </Flex>
            )}
            <Flex align="center" justify="space-between" gap="3" wrap="wrap">
              <Text fontSize="12.5px" color="app.textFaint" data-brand-known>
                {data ? `${known} od ${pool.length} znaš · ${missed} zgrešenih` : 'Nalagam…'}
              </Text>
              <Button
                h="40px"
                px="5"
                gap="2"
                {...primaryButton}
                disabled={!data || (setup.mode === 'missed' && missed === 0)}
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
          <Stack {...card} gap="4" p="4" data-brand-round>
            <QuizProgress results={targets.map((_, at) => answers[at]?.correct)} current={index} />
            <Flex align="center" justify="space-between" gap="2">
              <Text fontSize="12px" color="app.textFaint">
                {prompts[question] ?? title} · {index + 1} od {targets.length}
              </Text>
              <Button h="26px" px="2" gap="1" fontSize="12px" {...quietButton} onClick={store.finish} data-brand-finish>
                <LuX /> Končaj
              </Button>
            </Flex>
            {/* Paper in both themes: dark logos stay visible in dark mode. */}
            <Flex
              bg="app.paper"
              borderWidth="1px"
              borderColor="app.border"
              borderRadius="12px"
              overflow="hidden"
              align="center"
              justify="center"
              h={question === 'logo' ? '200px' : '280px'}
              p={question === 'logo' ? '6' : '0'}
            >
              {IMAGES[`${category}/${target.image}`] ? (
                <chakra.img
                  key={target.id}
                  src={IMAGES[`${category}/${target.image}`]}
                  alt={question === 'logo' ? 'Logo' : 'Fotografija'}
                  maxW="full"
                  maxH="full"
                  objectFit={question === 'logo' ? 'contain' : 'cover'}
                  w={question === 'logo' ? undefined : 'full'}
                  h={question === 'logo' ? undefined : 'full'}
                  css={{ filter: 'brightness(var(--app-paper-brightness))' }}
                  data-brand-image
                />
              ) : (
                <Spinner color="app.accent" />
              )}
            </Flex>
            <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="2" data-brand-options>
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
                    {...(isRight && {
                      borderColor: 'app.success',
                      color: 'app.success'
                    })}
                    {...(isWrong && {
                      borderColor: 'app.danger',
                      color: 'app.danger'
                    })}
                    disabled={Boolean(answer)}
                    _disabled={{
                      opacity: isRight || isWrong ? 1 : 0.5,
                      cursor: 'default'
                    }}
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
                <Box>
                  <Text
                    fontSize="14px"
                    fontWeight="600"
                    color={answer.correct ? 'app.success' : 'app.danger'}
                    data-brand-verdict
                  >
                    {answer.correct ? 'Pravilno!' : `To je ${target.name}.`}
                    {target.model && (
                      <Text as="span" fontWeight="400" color="app.textMuted">
                        {' '}
                        ({target.model})
                      </Text>
                    )}
                  </Text>
                  {/* Only after answering: a logo's author is often the brand itself. */}
                  {credit && (
                    <Text fontSize="11px" color="app.textFaint" truncate title={credit.source}>
                      Slika: {credit.author} · {credit.license} · Wikimedia Commons
                    </Text>
                  )}
                </Box>
                <Button h="40px" gap="2" {...primaryButton} onClick={store.next}>
                  {index + 1 < targets.length ? 'Naprej' : 'Rezultat'} <LuArrowRight />
                </Button>
              </Stack>
            )}
          </Stack>
        )}

        {status === 'finished' && (
          <Stack {...card} gap="4" p="5" data-brand-result>
            <Box>
              <Text {...kicker} mb="1">
                {title}{questions.length > 1 ? ` · ${BRAND_QUESTION_LABELS[question]}` : ''}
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
                    {item.target.name}
                    {item.target.model ? ` (${item.target.model})` : ''}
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
