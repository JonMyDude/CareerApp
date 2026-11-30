import { useState } from 'react'
import { Box, Button, Flex, Grid, Stack, Text } from '@chakra-ui/react'
import { LuHistory, LuPenLine, LuPlay } from 'react-icons/lu'
import {
  filterTasks,
  GRADE_LABELS,
  isMissed,
  mockGrade,
  ROK_LABELS,
  sittingKey,
  SUBJECT_LABELS,
  type MaturaMode,
  type MaturaSubject,
  type MaturaTask
} from '@shared/matura'
import { nalog, percent } from '../lib/quizStats'
import { useMaturaStore } from '../store/useMaturaStore'
import { card, kicker, primaryButton, secondaryButton } from '../theme/styles'
import { LabelledDropdown } from './Dropdown'
import Page from './Page'
import ResetMaturaProgress from './ResetMaturaProgress'
import SegmentedControl from './SegmentedControl'
import ToggleSwitch from './ToggleSwitch'

const SUBJECTS = (['slo', 'mat', 'ang', 'rac'] as const).map((value) => ({
  value,
  label: SUBJECT_LABELS[value]
}))

const MODES: { value: MaturaMode; label: string }[] = [
  { value: 'random', label: 'Naključno' },
  { value: 'pola', label: 'Cela pola' },
  { value: 'missed', label: 'Ponovi zgrešene' }
]

const COUNTS = [1, 3, 5, 10].map((count) => ({
  value: String(count),
  label: String(count)
}))

const unique = <T,>(values: T[]): T[] => [...new Set(values)]

/** Per subject: how much has been tried, and the share of points scored on it. */
function ProgressPanel({ tasks }: { tasks: MaturaTask[] }): React.JSX.Element | null {
  const history = useMaturaStore((state) => state.history)
  const rows = SUBJECTS.map(({ value, label }) => {
    const own = tasks.filter((task) => task.subject === value && task.kind !== 'essay')
    const tried = own.filter((task) => history[task.id])
    const scored = tried.reduce((sum, task) => sum + history[task.id].last, 0)
    const max = tried.reduce((sum, task) => sum + history[task.id].max, 0)
    return {
      value,
      label,
      total: own.length,
      tried: tried.length,
      scored,
      max,
      missed: own.filter((task) => isMissed(history[task.id])).length
    }
  }).filter((row) => row.total > 0)
  if (rows.every((row) => row.tried === 0)) return null

  return (
    <Box {...card} p="5" data-matura-progress>
      <Text {...kicker} mb="3.5">
        Napredek
      </Text>
      <Stack gap="3">
        {rows.map((row) => (
          <Box key={row.value} fontSize="12px">
            <Flex justify="space-between" gap="2" mb="1">
              <Text color="app.text">{row.label}</Text>
              <Text color="app.textFaint" fontVariantNumeric="tabular-nums">
                {percent(row.scored, row.max)}
              </Text>
            </Flex>
            <Box h="5px" borderRadius="full" bg="app.border" overflow="hidden">
              <Box h="full" borderRadius="full" bg="app.success" w={`${row.max ? (row.scored / row.max) * 100 : 0}%`} />
            </Box>
            <Text mt="1" color="app.textFaint">
              {row.tried} od {row.total} {nalog(row.total)} · {row.missed} zgrešenih
            </Text>
          </Box>
        ))}
      </Stack>
      <Box mt="4">
        <ResetMaturaProgress />
      </Box>
    </Box>
  )
}

/** The subject's mock exams, newest first, each with its grade and how it compares to the one before. */
function MocksPanel(): React.JSX.Element | null {
  const mocks = useMaturaStore((state) => state.mocks)
  const subject = useMaturaStore((state) => state.params.subject)
  const own = mocks.filter((mock) => mock.subject === subject)
  if (own.length === 0) return null
  const rows = own.slice(-5).reverse()
  return (
    <Box {...card} p="5" data-matura-mocks>
      <Text {...kicker} mb="3">
        Poskusne mature
      </Text>
      <Stack gap="2.5">
        {rows.map((mock, position) => {
          const share = Math.round((mock.points / mock.max) * 100)
          const before = rows[position + 1]
          const change = before ? share - Math.round((before.points / before.max) * 100) : 0
          const [year, rok] = mock.sitting.split('-').map(Number)
          const grade = mockGrade(mock.points, mock.max)
          return (
            <Flex key={mock.id || mock.at} justify="space-between" gap="2" fontSize="12px">
              <Box minW="0">
                <Text color="app.text" truncate>
                  {ROK_LABELS[rok]} {year}
                  {mock.pola ? ` · ${mock.pola}. pola` : ''}
                </Text>
                <Text color="app.textFaint">
                  {new Date(mock.at).toLocaleDateString('sl-SI', {
                    day: 'numeric',
                    month: 'short'
                  })}{' '}
                  · {mock.minutes}/{mock.limit} min
                </Text>
              </Box>
              <Box textAlign="right" flexShrink="0">
                <Text color="app.text" fontWeight="700" fontVariantNumeric="tabular-nums">
                  {share} % · {grade}
                </Text>
                <Text color={change > 0 ? 'app.success' : change < 0 ? 'app.danger' : 'app.textFaint'}>
                  {before ? `${change > 0 ? '+' : ''}${change} %` : GRADE_LABELS[grade]}
                </Text>
              </Box>
            </Flex>
          )
        })}
      </Stack>
    </Box>
  )
}

/**
 * Pisni sestavki: the essay prompts of the chosen subject, one sitting at a
 * time. Each opens on its own, timed to its writing time if "Merim čas" is on,
 * and is scored against the official criteria into the same history.
 */
function EssayMenu(): React.JSX.Element | null {
  const catalog = useMaturaStore((state) => state.catalog)
  const history = useMaturaStore((state) => state.history)
  const subject = useMaturaStore((state) => state.params.subject)
  const timed = useMaturaStore((state) => state.timed)
  const setTimed = useMaturaStore((state) => state.setTimed)
  const startTasks = useMaturaStore((state) => state.startTasks)
  const essays = (catalog?.tasks ?? []).filter((task) => task.subject === subject && task.kind === 'essay')
  const sittings = unique(essays.map(sittingKey)).sort((a, b) => b.localeCompare(a))
  // The newest sitting not written yet, until one is picked.
  const [picked, setPicked] = useState('')
  const sitting = sittings.includes(picked)
    ? picked
    : (sittings.find((key) => essays.every((task) => sittingKey(task) !== key || !history[task.id])) ?? sittings[0])
  if (!sitting) return null
  const shown = essays.filter((task) => sittingKey(task) === sitting).sort((a, b) => a.number - b.number)

  return (
    <Stack {...card} gap="4" p="6" data-matura-essays>
      <Box>
        <Text {...kicker} mb="1.5">
          Pisni sestavki
        </Text>
        <Text fontSize="13px" color="app.textMuted">
          {subject === 'slo'
            ? 'Izbereš eno od dveh interpretacij, napišeš jo na papir in jo oceniš po uradnih merilih.'
            : 'Krajši in daljši pisni sestavek: napišeš ga na papir in ga oceniš po uradnih merilih.'}
        </Text>
      </Box>
      <Grid templateColumns={{ base: '1fr', sm: '1fr 1fr' }} gap="4" alignItems="end">
        <LabelledDropdown
          label="Izpitni rok"
          value={sitting}
          options={sittings.map((key) => {
            const [year, rok] = key.split('-').map(Number)
            const done = essays.some((task) => sittingKey(task) === key && history[task.id])
            return {
              value: key,
              label: `${ROK_LABELS[rok]} ${year}${done ? ' ✓' : ''}`
            }
          })}
          onChange={setPicked}
        />
        <Flex align="center" justify="space-between" gap="4" h="42px">
          <Text fontSize="14px" fontWeight="600" color="app.text">
            Merim čas
          </Text>
          <ToggleSwitch label="Merim čas" checked={timed} onChange={setTimed} />
        </Flex>
      </Grid>
      <Stack gap="2">
        {shown.map((task) => {
          const attempt = history[task.id]
          return (
            <Flex key={task.id} align="center" justify="space-between" gap="3" py="1" data-essay={task.id}>
              <Box minW="0">
                <Text fontSize="14px" fontWeight="600" color="app.text">
                  {task.title}
                </Text>
                <Text fontSize="12px" color="app.textFaint" fontVariantNumeric="tabular-nums">
                  {task.points} točk
                  {task.minutes ? ` · ${task.minutes} minut` : ''}
                  {attempt ? ` · zadnjič ${attempt.last}/${attempt.max}` : ''}
                </Text>
              </Box>
              <Button
                h="38px"
                px="4"
                gap="2"
                fontSize="13px"
                flexShrink="0"
                {...secondaryButton}
                onClick={() => startTasks([task])}
              >
                <LuPenLine /> Piši
              </Button>
            </Flex>
          )
        })}
      </Stack>
    </Stack>
  )
}

/** Subject, pola, years and rok, how many tasks, and how to pick them. */
export default function MaturaSetup(): React.JSX.Element {
  const catalog = useMaturaStore((state) => state.catalog)
  const history = useMaturaStore((state) => state.history)
  const params = useMaturaStore((state) => state.params)
  const timed = useMaturaStore((state) => state.timed)
  const mock = useMaturaStore((state) => state.mock)
  const setParams = useMaturaStore((state) => state.setParams)
  const setTimed = useMaturaStore((state) => state.setTimed)
  const setMock = useMaturaStore((state) => state.setMock)
  const start = useMaturaStore((state) => state.start)

  const all = catalog?.tasks ?? []
  const ofSubject = all.filter((task) => task.subject === params.subject && task.kind !== 'essay')
  const polas = unique(ofSubject.map((task) => task.pola)).sort((a, b) => a - b)
  const inPola = ofSubject.filter((task) => params.pola === 0 || task.pola === params.pola)
  const years = unique(inPola.map((task) => task.year)).sort((a, b) => a - b)
  const sittings = unique(inPola.map(sittingKey)).sort((a, b) => b.localeCompare(a))
  const sitting = sittings.includes(params.sitting) ? params.sitting : (sittings[0] ?? '')

  const pool = filterTasks(all, { ...params, sitting })
  const missed = pool.filter((task) => isMissed(history[task.id]))
  const available = params.mode === 'missed' ? missed.length : pool.length
  const minutes = pool[0]?.minutes ?? null

  const yearOptions = years.map((year) => ({
    value: String(year),
    label: String(year)
  }))
  const summary =
    params.mode === 'pola'
      ? `${pool.length} ${nalog(pool.length)} · ${pool.reduce((sum, task) => sum + task.points, 0)} točk${minutes ? ` · ${minutes} minut` : ''}`
      : `${pool.length} ${nalog(pool.length)} v izboru · ${pool.filter((task) => history[task.id]).length} rešenih · ${missed.length} zgrešenih`

  function begin(): void {
    if (params.mode === 'pola' && params.sitting !== sitting) setParams({ sitting })
    start()
  }

  return (
    <Page
      eyebrow="Poklicna matura"
      title="Naloge iz preteklih izpitnih pol"
      aside={
        <>
          <MocksPanel />
          <ProgressPanel tasks={all} />
        </>
      }
    >
      <Stack gap="5">
        <Stack {...card} gap="5" p="6">
          <Text fontSize="14px" color="app.textMuted">
            Prave naloge iz pol Državnega izpitnega centra, ena za drugo. Rešiš jo na papir, pogledaš uradno rešitev in
            si sam vpišeš točke.
          </Text>

          {/* Four subjects don't fit a phone's width in a row: a dropdown there. */}
          <SegmentedControl
            label="Predmet"
            value={params.subject}
            options={SUBJECTS}
            onChange={(subject: MaturaSubject) => setParams({ subject, pola: 0, sitting: '' })}
            bg="app.surfaceSubtle"
            hideBelow="sm"
          />
          <Box hideFrom="sm">
            <LabelledDropdown
              label="Predmet"
              value={params.subject}
              options={SUBJECTS}
              onChange={(subject) =>
                setParams({
                  subject: subject as MaturaSubject,
                  pola: 0,
                  sitting: ''
                })
              }
            />
          </Box>

          {ofSubject.length === 0 ? (
            <Text fontSize="13px" color="app.textFaint">
              Za {SUBJECT_LABELS[params.subject].toLowerCase()} nalog v oblaku še ni.
            </Text>
          ) : (
            <>
              <Grid templateColumns={{ base: '1fr', sm: '1fr 1fr' }} gap="4">
                <LabelledDropdown
                  label="Način"
                  value={params.mode}
                  options={MODES}
                  onChange={(mode) => setParams({ mode: mode as MaturaMode })}
                />
                {polas.length > 1 && (
                  <LabelledDropdown
                    label="Izpitna pola"
                    value={String(params.pola)}
                    options={[
                      { value: '0', label: 'Vse pole' },
                      ...polas.map((pola) => ({
                        value: String(pola),
                        label: `${pola}. izpitna pola`
                      }))
                    ]}
                    onChange={(pola) => setParams({ pola: Number(pola), sitting: '' })}
                  />
                )}
              </Grid>

              {params.mode === 'pola' ? (
                <Stack gap="4">
                  <LabelledDropdown
                    label="Izpitni rok"
                    value={sitting}
                    options={sittings.map((key) => {
                      const [year, rok] = key.split('-').map(Number)
                      return {
                        value: key,
                        label: `${ROK_LABELS[rok]} ${year}`
                      }
                    })}
                    onChange={(value) => setParams({ sitting: value })}
                  />
                  <Flex align="center" justify="space-between" gap="4">
                    <Box>
                      <Text fontSize="14px" fontWeight="600" color="app.text">
                        Merim čas
                      </Text>
                      <Text fontSize="12px" color="app.textFaint">
                        {mock
                          ? 'Poskusna matura vedno meri čas.'
                          : `Odštevanje ${minutes ? `${minutes} minut, ` : ''}kot na izpitu.`}
                      </Text>
                    </Box>
                    <ToggleSwitch label="Merim čas" checked={timed || mock} disabled={mock} onChange={setTimed} />
                  </Flex>
                  <Flex align="center" justify="space-between" gap="4">
                    <Box>
                      <Text fontSize="14px" fontWeight="600" color="app.text">
                        Poskusna matura
                      </Text>
                      <Text fontSize="12px" color="app.textFaint">
                        Kot na izpitu: rešitve šele, ko oddaš ali poteče čas. Na koncu točke, ocena in čas.
                      </Text>
                    </Box>
                    <ToggleSwitch label="Poskusna matura" checked={mock} onChange={setMock} />
                  </Flex>
                </Stack>
              ) : (
                <Grid templateColumns={{ base: '1fr 1fr', md: 'repeat(4, 1fr)' }} gap="4">
                  <LabelledDropdown
                    label="Od leta"
                    value={String(Math.max(params.yearFrom, years[0] ?? 0))}
                    options={yearOptions}
                    onChange={(year) => setParams({ yearFrom: Number(year) })}
                  />
                  <LabelledDropdown
                    label="Do leta"
                    value={String(Math.min(params.yearTo, years[years.length - 1] ?? 9999))}
                    options={[...yearOptions].reverse()}
                    onChange={(year) => setParams({ yearTo: Number(year) })}
                  />
                  <LabelledDropdown
                    label="Rok"
                    value={String(params.rok)}
                    options={[
                      { value: '0', label: 'Vsi roki' },
                      ...[1, 2, 3].map((rok) => ({
                        value: String(rok),
                        label: ROK_LABELS[rok]
                      }))
                    ]}
                    onChange={(rok) => setParams({ rok: Number(rok) })}
                  />
                  <LabelledDropdown
                    label="Število nalog"
                    value={String(params.count)}
                    options={COUNTS}
                    onChange={(count) => setParams({ count: Number(count) })}
                  />
                </Grid>
              )}

              <Flex align="center" justify="space-between" gap="3" wrap="wrap">
                <Text fontSize="13px" color="app.textFaint" data-matura-summary>
                  {summary}
                </Text>
                <Button
                  h="42px"
                  px="5"
                  gap="2"
                  fontSize="14px"
                  {...primaryButton}
                  disabled={available === 0}
                  onClick={begin}
                >
                  {params.mode === 'missed' ? <LuHistory /> : <LuPlay />}
                  {params.mode === 'missed' && available === 0
                    ? 'Ni zgrešenih nalog'
                    : params.mode === 'pola' && mock
                      ? 'Začni poskusno maturo'
                      : 'Začni'}
                </Button>
              </Flex>
            </>
          )}
        </Stack>
        <EssayMenu />
      </Stack>
    </Page>
  )
}
