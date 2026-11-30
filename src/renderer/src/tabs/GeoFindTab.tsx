import { useEffect, useMemo, useState } from 'react'
import { Box, Button, chakra, Flex, Spinner, Stack, Text } from '@chakra-ui/react'
import { LuArrowRight, LuCircleHelp, LuHistory, LuPlay, LuRefreshCw, LuRotateCcw, LuX } from 'react-icons/lu'
import {
  GEO_COUNTS,
  GEO_KIND_LABELS,
  pickTargets,
  sloveniaTargets,
  type GeoKind,
  type GeoMode,
  type GeoTarget,
  type SloveniaMap,
  type WorldMap
} from '@shared/geo'
import ErrorBanner from '../components/ErrorBanner'
import ForgetProgress from '../components/ForgetProgress'
import GeoMap, { type Mark } from '../components/geo/GeoMap'
import { countryName, sloveniaModel, worldModel, type MapModel } from '../components/geo/mapModel'
import QuizProgress from '../components/QuizProgress'
import SegmentedControl from '../components/SegmentedControl'
import ToggleSwitch from '../components/ToggleSwitch'
import { isActivatableButton, isTypingTarget } from '../lib/hotkeys'
import { useGeoStore } from '../store/useGeoStore'
import { useNavStore } from '../store/useNavStore'
import { card, kicker, primaryButton, quietButton, secondaryButton } from '../theme/styles'

type MapName = 'slovenia' | 'world'

interface Loaded {
  model: MapModel
  /** Every place a round of this map can ask about, per kind. */
  pools: Partial<Record<GeoKind, GeoTarget[]>>
}

const mapFor = (kind: GeoKind): MapName => (kind === 'country' ? 'world' : 'slovenia')

/** Each map is its own chunk, fetched the first time it's needed. */
async function loadMap(name: MapName): Promise<Loaded> {
  if (name === 'slovenia') {
    const data = JSON.parse((await import('../geo/slovenia.json?raw')).default) as SloveniaMap
    return {
      model: sloveniaModel(data),
      pools: {
        village: sloveniaTargets(data, 'village'),
        town: sloveniaTargets(data, 'town')
      }
    }
  }
  const data = JSON.parse((await import('../geo/world.json?raw')).default) as WorldMap
  return {
    model: worldModel(data),
    pools: {
      country: data.countries.map((country) => ({
        id: country.id,
        name: countryName(country.code),
        lon: country.label[0],
        lat: country.label[1]
      }))
    }
  }
}

const KIND_OPTIONS = (['village', 'town', 'country'] as const).map((value) => ({
  value,
  label: GEO_KIND_LABELS[value]
}))
const MODE_OPTIONS: { value: GeoMode; label: string }[] = [
  { value: 'random', label: 'Naključno' },
  { value: 'missed', label: 'Ponovi zgrešene' }
]
const NOUN: Record<GeoKind, string> = {
  village: 'vas',
  town: 'mesto',
  country: 'država'
}

const km = (value: number): string => (value < 10 ? value.toFixed(1) : String(Math.round(value)))

/**
 * GeoFind: a name, and the map to find it on. Slovenia's villages and towns,
 * or the world's countries; names on the map, or placeholders for the brave.
 * The map fills the tab; setup, the round and the result float over it.
 */
export default function GeoFindTab(): React.JSX.Element {
  const store = useGeoStore()
  const { setup, history, status, round, targets, index, answers, error } = store
  const active = useNavStore((state) => state.tab === 'geo')
  const [maps, setMaps] = useState<Partial<Record<MapName, Loaded>>>({})
  const [loadError, setLoadError] = useState<string | null>(null)
  const [focus, setFocus] = useState<{ ids: string[]; key: number } | null>(null)

  const kind = round?.kind ?? setup.kind
  const name = mapFor(kind)
  const loaded = maps[name]

  // Loaded the first time the tab opens, not at app start.
  useEffect(() => {
    if (!active) return
    if (!store.loaded) void store.loadHistory()
    if (loaded) return
    loadMap(name)
      .then((map) => setMaps((current) => ({ ...current, [name]: map })))
      .catch((failure) => setLoadError((failure as Error).message))
  }, [active, name, loaded])

  const pool = loaded?.pools[kind] ?? []
  const byId = useMemo(() => new Map(pool.map((target) => [target.id, target])), [pool])
  const target = targets[index]
  const answer = answers[index]
  const playing = status === 'playing'

  // Enter moves on once a place is answered.
  useEffect(() => {
    if (!active || !playing || !answer) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' || isTypingTarget(event.target) || isActivatableButton(event.target)) return
      event.preventDefault()
      store.next()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active, playing, answer, store])

  // After each answer the map shows both places: the right one and the pick.
  useEffect(() => {
    if (!answer) return
    setFocus({
      ids: [answer.target.id, ...(answer.picked ? [answer.picked.id] : [])],
      key: Date.now()
    })
  }, [answer])

  const marks: Mark[] = answer
    ? [
        { id: answer.target.id, tone: 'hit' },
        ...(answer.picked && !answer.correct ? [{ id: answer.picked.id, tone: 'miss' as const }] : [])
      ]
    : []

  function begin(mode = setup.mode): void {
    store.start(pickTargets(pool, history, mode, setup.count))
  }

  const known = pool.filter((place) => history[place.id]?.last).length
  const missed = pool.filter((place) => history[place.id] && !history[place.id].last).length
  const right = answers.filter((item) => item.correct).length
  const misses = answers.filter((item) => !item.correct)
  const offBy = misses.filter((item) => item.km !== null)

  return (
    <Box position="relative" h="full" minH="0" data-geofind>
      {loaded ? (
        <GeoMap
          model={loaded.model}
          kind={kind}
          hideNames={playing && Boolean(round?.hide) && !answer}
          regions={setup.regions}
          marks={marks}
          line={Boolean(answer && answer.picked && !answer.correct)}
          focus={focus}
          onPick={playing && !answer ? (id) => store.answer(byId.get(id) ?? null) : null}
        />
      ) : (
        <Flex h="full" align="center" justify="center" gap="3" color="app.textMuted" bg="var(--app-map-water)">
          {loadError ? <Text color="app.danger">{loadError}</Text> : <Spinner color="app.accent" />}
        </Flex>
      )}

      <Box
        position="absolute"
        top="3"
        left="3"
        right={{ base: '3', md: 'auto' }}
        w={{ md: '360px' }}
        maxH="calc(100% - 24px)"
        overflowY="auto"
      >
        {error && (
          <Box mb="2">
            <ErrorBanner message={error} onDismiss={store.clearError} />
          </Box>
        )}

        {status === 'setup' && (
          <Stack {...card} gap="4" p="5" data-geo-setup>
            <Box>
              <Text {...kicker} mb="1">
                GeoFind
              </Text>
              <Text fontSize="13px" color="app.textMuted">
                Dobiš ime, poiščeš ga na zemljevidu in klikneš njegovo piko. Vasi in mesta so slovenska, države z vsega
                sveta.
              </Text>
            </Box>
            <SegmentedControl
              label="Kaj iščeš"
              value={setup.kind}
              options={KIND_OPTIONS}
              onChange={(value) => store.setSetup({ kind: value })}
              bg="app.surfaceSubtle"
            />
            <Flex gap="3" wrap="wrap">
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
              <SegmentedControl
                label="Način"
                value={setup.mode}
                options={MODE_OPTIONS}
                onChange={(mode) => store.setSetup({ mode })}
                bg="app.surfaceSubtle"
              />
            </Flex>
            <Flex align="center" justify="space-between" gap="4">
              <Box>
                <Text fontSize="14px" fontWeight="600" color="app.text">
                  Skrij imena
                </Text>
                <Text fontSize="12px" color="app.textFaint">
                  Med krogom so vsa imena na zemljevidu le • • •.
                </Text>
              </Box>
              <ToggleSwitch label="Skrij imena" checked={setup.hide} onChange={(hide) => store.setSetup({ hide })} />
            </Flex>
            {setup.kind !== 'country' && (
              <Flex align="center" justify="space-between" gap="4">
                <Box>
                  <Text fontSize="14px" fontWeight="600" color="app.text">
                    Pokrajine
                  </Text>
                  <Text fontSize="12px" color="app.textFaint">
                    Na zemljevidu so bledo narisane meje in imena pokrajin.
                  </Text>
                </Box>
                <ToggleSwitch
                  label="Pokrajine"
                  checked={setup.regions}
                  onChange={(regions) => store.setSetup({ regions })}
                />
              </Flex>
            )}
            <Flex align="center" justify="space-between" gap="3" wrap="wrap">
              <Text fontSize="12.5px" color="app.textFaint" data-geo-known>
                {loaded ? `${known} od ${pool.length} znaš · ${missed} zgrešenih` : 'Nalagam zemljevid…'}
              </Text>
              <Button
                h="40px"
                px="5"
                gap="2"
                {...primaryButton}
                disabled={!loaded || (setup.mode === 'missed' && missed === 0)}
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
          <Stack {...card} gap="3" p="4" data-geo-round>
            <QuizProgress results={targets.map((_, at) => answers[at]?.correct)} current={index} />
            <Box>
              <Flex align="center" justify="space-between" gap="2">
                <Text fontSize="12px" color="app.textFaint">
                  Najdi · {NOUN[kind]} {index + 1} od {targets.length}
                </Text>
                <Button h="26px" px="2" gap="1" fontSize="12px" {...quietButton} onClick={store.finish} data-geo-finish>
                  <LuX /> Končaj
                </Button>
              </Flex>
              <Text fontSize="24px" fontWeight="800" lineHeight="1.2" color="app.text" data-geo-target>
                {target.name}
              </Text>
              {target.hint && (
                <Text fontSize="13px" color="app.textMuted">
                  {target.hint}
                </Text>
              )}
            </Box>
            {!answer ? (
              <Flex align="center" justify="space-between" gap="2">
                <Text fontSize="12.5px" color="app.textFaint">
                  Klikni piko na zemljevidu.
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
                  data-geo-verdict
                >
                  {answer.correct
                    ? 'Pravilno!'
                    : answer.picked
                      ? `Narobe: to je ${answer.picked.name}, ${km(answer.km ?? 0)} km stran.`
                      : 'Tukaj je.'}
                </Text>
                <Button h="40px" gap="2" {...primaryButton} onClick={store.next}>
                  {index + 1 < targets.length ? 'Naprej' : 'Rezultat'} <LuArrowRight />
                </Button>
              </Stack>
            )}
          </Stack>
        )}

        {status === 'finished' && (
          <Stack {...card} gap="4" p="5" data-geo-result>
            <Box>
              <Text {...kicker} mb="1">
                {GEO_KIND_LABELS[kind]}
              </Text>
              <Text fontSize="26px" fontWeight="800" color="app.text" fontVariantNumeric="tabular-nums">
                {right}
                <Text as="span" fontSize="15px" fontWeight="600" color="app.textFaint">
                  {' '}
                  od {answers.length} pravilnih
                </Text>
              </Text>
              {offBy.length > 0 && (
                <Text fontSize="13px" color="app.textMuted">
                  Zgrešeno v povprečju za {km(offBy.reduce((sum, item) => sum + (item.km ?? 0), 0) / offBy.length)} km.
                </Text>
              )}
            </Box>
            {misses.length > 0 && (
              <Stack gap="1">
                <Text fontSize="12px" color="app.textFaint">
                  Zgrešeni — klikni za prikaz:
                </Text>
                {misses.map((item) => (
                  <chakra.button
                    key={item.target.id}
                    type="button"
                    textAlign="left"
                    fontSize="13.5px"
                    color="app.text"
                    py="1"
                    cursor="pointer"
                    _hover={{ color: 'app.accent' }}
                    onClick={() => setFocus({ ids: [item.target.id], key: Date.now() })}
                  >
                    {item.target.name}
                    {item.target.hint ? ` (${item.target.hint})` : ''}
                    <Text as="span" color="app.textFaint">
                      {item.km !== null ? ` · ${km(item.km)} km` : ' · ne vem'}
                    </Text>
                  </chakra.button>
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
      </Box>
    </Box>
  )
}
