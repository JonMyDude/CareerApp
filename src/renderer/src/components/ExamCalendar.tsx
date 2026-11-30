import { useState } from 'react'
import { Box, Button, chakra, Flex, Grid, IconButton, Input, Stack, Text, Textarea } from '@chakra-ui/react'
import { LuChevronLeft, LuChevronRight, LuPencil, LuPlay, LuPlus, LuTrash2 } from 'react-icons/lu'
import { allSubjects, RAZREDI, subjectsFor } from '@shared/curriculum'
import { todayKey } from '@shared/date'
import { countdownLabel, daysUntil } from '@shared/exams'
import { MAX_EXAM_DESCRIPTION, type Exam, type ExamInput } from '@shared/types'
import { localDay } from '../lib/dates'
import { useExamsStore } from '../store/useExamsStore'
import { useQuizStore } from '../store/useQuizStore'
import { card, field, iconButton, kicker, primaryButton, quietButton, secondaryButton } from '../theme/styles'
import ConfirmDelete from './ConfirmDelete'
import { LabelledDropdown } from './Dropdown'
import ErrorBanner from './ErrorBanner'

const WEEKDAYS = ['pon', 'tor', 'sre', 'čet', 'pet', 'sob', 'ned']

const longDate = (key: string): string =>
  localDay(key).toLocaleDateString('sl-SI', { weekday: 'short', day: 'numeric', month: 'short' })

/** Within three days it's urgent, within a week it's close, otherwise calm. */
function countdownColours(days: number): { bg: string; color: string } {
  if (days < 0) return { bg: 'app.surfaceSubtle', color: 'app.textFaint' }
  if (days <= 3) return { bg: 'app.streakSubtle', color: 'app.streak' }
  if (days <= 7) return { bg: 'app.accentSubtle', color: 'app.accent' }
  return { bg: 'app.surfaceSubtle', color: 'app.textMuted' }
}

function ExamRow({ exam, today, onEdit }: { exam: Exam; today: string; onEdit: () => void }): React.JSX.Element {
  const remove = useExamsStore((state) => state.remove)
  const practise = useQuizStore((state) => state.practise)
  const [confirming, setConfirming] = useState(false)
  const days = daysUntil(exam.date, today)
  const colours = countdownColours(days)
  return (
    <Flex gap="3" align="flex-start" py="3" borderTopWidth="1px" borderColor="app.border" data-exam={exam.id}>
      <Box
        flexShrink="0"
        minW="78px"
        px="2"
        py="1"
        borderRadius="8px"
        textAlign="center"
        fontSize="12px"
        fontWeight="700"
        {...colours}
      >
        {countdownLabel(days)}
      </Box>
      <Box flex="1" minW="0">
        <Text fontSize="14px" fontWeight="600" color="app.text">
          {exam.predmet}
          <Text as="span" fontWeight="400" color="app.textFaint">
            {' '}
            · {longDate(exam.date)}
            {exam.razred ? ` · ${exam.razred}` : ''}
          </Text>
        </Text>
        <Text
          mt="0.5"
          fontSize="13px"
          lineHeight="1.45"
          color={exam.opis ? 'app.textMuted' : 'app.textFaint'}
          lineClamp="3"
        >
          {exam.opis || 'Brez opisa: kviz iz tega predmeta ostane splošen.'}
        </Text>
      </Box>
      <ConfirmDelete
        size="2xs"
        confirming={confirming}
        onYes={() => void remove(exam.id)}
        onNo={() => setConfirming(false)}
      >
        {days >= 0 && (
          <IconButton
            aria-label={`Vadi za ${exam.predmet}`}
            title={exam.opis ? 'Kviz iz snovi tega preverjanja' : 'Kviz iz tega predmeta'}
            size="xs"
            {...iconButton}
            color="app.accent"
            onClick={() => void practise(exam)}
          >
            <LuPlay />
          </IconButton>
        )}
        <IconButton aria-label="Uredi" title="Uredi" size="xs" {...iconButton} onClick={onEdit}>
          <LuPencil />
        </IconButton>
        <IconButton
          aria-label="Izbriši"
          title="Izbriši"
          size="xs"
          {...iconButton}
          _hover={{ bg: 'app.surfaceHover', color: 'app.danger' }}
          onClick={() => setConfirming(true)}
        >
          <LuTrash2 />
        </IconButton>
      </ConfirmDelete>
    </Flex>
  )
}

function ExamForm({
  id,
  initial,
  onDone
}: {
  id: string | null
  initial: ExamInput
  onDone: () => void
}): React.JSX.Element {
  const save = useExamsStore((state) => state.save)
  const [input, setInput] = useState(initial)
  const [saving, setSaving] = useState(false)
  const subjects = input.razred ? subjectsFor(input.razred) : allSubjects()
  const ready = Boolean(input.date && input.predmet) && !saving

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    if (!ready) return
    setSaving(true)
    try {
      await save(id, input)
      onDone()
    } catch {
      // The store shows the message; the form keeps what was typed.
    } finally {
      setSaving(false)
    }
  }

  return (
    <Stack as="form" gap="4" pt="4" borderTopWidth="1px" borderColor="app.border" onSubmit={submit}>
      <Grid templateColumns={{ base: '1fr', sm: '1fr 1fr' }} gap="4">
        <Box>
          <Text fontSize="13px" fontWeight="600" color="app.textMuted" mb="1.5">
            Datum
          </Text>
          <Input
            type="date"
            value={input.date}
            onChange={(event) => setInput({ ...input, date: event.target.value })}
            aria-label="Datum"
            h="40px"
            {...field}
            bg="app.surfaceSubtle"
          />
        </Box>
        <LabelledDropdown
          label="Predmet"
          value={input.predmet}
          placeholder="Izberi predmet…"
          options={subjects.map((value) => ({ value, label: value }))}
          onChange={(predmet) => setInput({ ...input, predmet })}
        />
      </Grid>
      <LabelledDropdown
        label="Razred"
        value={input.razred}
        options={[
          { value: '', label: 'Kot v nastavitvah kviza' },
          ...RAZREDI.map((value) => ({ value, label: value }))
        ]}
        onChange={(razred) =>
          // A class that doesn't teach the subject would leave it unpickable.
          setInput({
            ...input,
            razred,
            predmet: razred && !subjectsFor(razred).includes(input.predmet) ? '' : input.predmet
          })
        }
      />
      <Box>
        <Flex justify="space-between" mb="1.5">
          <Text fontSize="13px" fontWeight="600" color="app.textMuted">
            Kaj pride na preverjanje
          </Text>
          <Text fontSize="12px" color="app.textFaint">
            {input.opis.length}/{MAX_EXAM_DESCRIPTION}
          </Text>
        </Flex>
        <Textarea
          value={input.opis}
          onChange={(event) => setInput({ ...input, opis: event.target.value })}
          maxLength={MAX_EXAM_DESCRIPTION}
          placeholder="npr. kvadratna funkcija: ničle, teme, graf, neenačbe"
          aria-label="Kaj pride na preverjanje"
          rows={3}
          {...field}
          bg="app.surfaceSubtle"
        />
        <Text mt="1.5" fontSize="12px" color="app.textFaint">
          Z opisom so vprašanja v kvizu iz tega predmeta do preverjanja iz te snovi. Brez opisa ostane kviz tak kot
          prej.
        </Text>
      </Box>
      <Flex gap="2">
        <Button type="submit" h="38px" px="4" {...primaryButton} disabled={!ready} loading={saving}>
          Shrani
        </Button>
        <Button h="38px" px="4" {...quietButton} onClick={onDone}>
          Prekliči
        </Button>
      </Flex>
    </Stack>
  )
}

/**
 * The exam calendar: a month at a glance, the coming exams with how long is
 * left, and the form to add one. An exam that says what it covers aims the
 * quiz in its subject at that, until the day of the exam.
 */
export default function ExamCalendar(): React.JSX.Element {
  const exams = useExamsStore((state) => state.exams)
  const error = useExamsStore((state) => state.error)
  const clearError = useExamsStore((state) => state.clearError)
  const today = todayKey()
  const [month, setMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [picked, setPicked] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string | null; input: ExamInput } | null>(null)

  const offset = (month.getDay() + 6) % 7
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = Array.from({ length: Math.ceil((offset + length) / 7) * 7 }, (_, at) =>
    todayKey(new Date(month.getFullYear(), month.getMonth(), 1 - offset + at))
  )
  const monthKey = todayKey(month).slice(0, 7)
  const shown = picked
    ? exams.filter((exam) => exam.date === picked)
    : exams.filter((exam) => exam.date >= today).slice(0, 6)

  const add = (date: string): void => setEditing({ id: null, input: { date, predmet: '', razred: '', opis: '' } })
  const step = (by: number): void => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))

  return (
    <Stack {...card} gap="4" p="6" data-exam-calendar>
      <Flex align="center" justify="space-between" gap="3" wrap="wrap">
        <Box>
          <Text {...kicker} mb="1">
            Preverjanja
          </Text>
          <Text fontSize="13px" color="app.textMuted">
            Testi, spraševanja in matura, z odštevanjem.
          </Text>
        </Box>
        <Flex align="center" gap="1">
          <IconButton aria-label="Prejšnji mesec" size="xs" {...iconButton} onClick={() => step(-1)}>
            <LuChevronLeft />
          </IconButton>
          <Text minW="128px" textAlign="center" fontSize="14px" fontWeight="600" color="app.text">
            {month.toLocaleDateString('sl-SI', { month: 'long', year: 'numeric' })}
          </Text>
          <IconButton aria-label="Naslednji mesec" size="xs" {...iconButton} onClick={() => step(1)}>
            <LuChevronRight />
          </IconButton>
        </Flex>
      </Flex>

      <Grid templateColumns="repeat(7, minmax(0, 1fr))" gap="1" role="grid" aria-label="Koledar preverjanj">
        {WEEKDAYS.map((day) => (
          <Text key={day} textAlign="center" fontSize="11px" fontWeight="600" color="app.textFaint" pb="1">
            {day}
          </Text>
        ))}
        {cells.map((key) => {
          const onDay = exams.filter((exam) => exam.date === key)
          const selected = key === picked
          return (
            <chakra.button
              key={key}
              type="button"
              aria-label={`${longDate(key)}${onDay.length ? `: ${onDay.map((exam) => exam.predmet).join(', ')}` : ''}`}
              aria-pressed={selected}
              onClick={() => {
                setEditing(null)
                setPicked(selected ? null : key)
              }}
              onDoubleClick={() => add(key)}
              display="flex"
              flexDirection="column"
              alignItems="center"
              justifyContent="center"
              gap="0.5"
              h="40px"
              borderRadius="9px"
              cursor="pointer"
              fontSize="13px"
              fontVariantNumeric="tabular-nums"
              fontWeight={key === today ? '800' : '500'}
              color={key.slice(0, 7) !== monthKey ? 'app.textFaint' : key < today ? 'app.textMuted' : 'app.text'}
              bg={selected ? 'app.accentSubtle' : 'transparent'}
              borderWidth="1.5px"
              borderColor={key === today ? 'app.accent' : 'transparent'}
              _hover={{ bg: selected ? 'app.accentSubtle' : 'app.surfaceHover' }}
            >
              {Number(key.slice(8))}
              <Flex gap="2px" h="5px">
                {onDay.slice(0, 3).map((exam) => (
                  <Box
                    key={exam.id}
                    boxSize="5px"
                    borderRadius="full"
                    bg={key < today ? 'app.textFaint' : 'app.streak'}
                  />
                ))}
              </Flex>
            </chakra.button>
          )
        })}
      </Grid>

      {error && <ErrorBanner message={error} onDismiss={clearError} />}

      {editing ? (
        <ExamForm
          key={editing.id ?? editing.input.date}
          id={editing.id}
          initial={editing.input}
          onDone={() => setEditing(null)}
        />
      ) : (
        <Box>
          <Flex align="center" justify="space-between" gap="3" mb="1">
            <Text fontSize="13px" fontWeight="600" color="app.textMuted">
              {picked ? longDate(picked) : 'Prihajajoča'}
            </Text>
            <Button h="32px" px="3" gap="1.5" fontSize="13px" {...secondaryButton} onClick={() => add(picked ?? today)}>
              <LuPlus /> Dodaj
            </Button>
          </Flex>
          {shown.length === 0 && (
            <Text py="3" fontSize="13px" color="app.textFaint">
              {picked
                ? 'Ta dan ni ničesar.'
                : 'Ni prihajajočih preverjanj. Dodaj test in kviz bo spraševal iz njegove snovi.'}
            </Text>
          )}
          {shown.map((exam) => (
            <ExamRow
              key={exam.id}
              exam={exam}
              today={today}
              onEdit={() =>
                setEditing({
                  id: exam.id,
                  input: { date: exam.date, predmet: exam.predmet, razred: exam.razred, opis: exam.opis }
                })
              }
            />
          ))}
        </Box>
      )}
    </Stack>
  )
}
