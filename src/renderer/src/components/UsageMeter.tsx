import { useEffect, useState } from 'react'
import { Box, Button, chakra, Flex, Popover, Portal, Text } from '@chakra-ui/react'
import { useNavStore } from '../store/useNavStore'
import { useUsageStore } from '../store/useUsageStore'
import { card, wideRailOnly } from '../theme/styles'

/**
 * Gemini tokens spent today, in the side rail above Settings. Click for the
 * breakdown.
 *
 * Google exposes no per-key quota endpoint, so there is no "% of your limit" to
 * show unless the user sets a daily budget in Settings. Without one there is no
 * bar and the number carries the meaning — better than inventing a ceiling and
 * implying it is real.
 */

/** "980", "1.2K", "12.3K", "1.2M". */
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format

function Row({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <Flex justify="space-between" gap="4" fontSize="xs">
      <Text color="app.textMuted">{label}</Text>
      <Text color="app.text">{value}</Text>
    </Flex>
  )
}

export default function UsageMeter(): React.JSX.Element | null {
  const usage = useUsageStore((state) => state.usage)
  const refresh = useUsageStore((state) => state.refresh)
  const setTab = useNavStore((state) => state.setTab)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!usage) return null

  const { totalTokens, budget } = usage
  const hasBudget = typeof budget === 'number' && budget > 0
  const fraction = hasBudget ? Math.min(1, totalTokens / budget) : null
  const overBudget = hasBudget && totalTokens >= budget

  const calls = `${usage.requests} ${usage.requests === 1 ? 'call' : 'calls'}`

  return (
    // Grows out of the rail button it belongs to, clear of the rail. Outside
    // clicks and Escape close it.
    <Popover.Root
      open={open}
      onOpenChange={(details) => {
        if (details.open) void refresh()
        setOpen(details.open)
      }}
      positioning={{ placement: 'right-end', gutter: 20 }}
    >
      <Box mb="1" css={{ WebkitAppRegion: 'no-drag' }}>
        <Popover.Trigger asChild>
          <chakra.button
            type="button"
            aria-label={`Gemini tokens used today: ${totalTokens.toLocaleString()}`}
            title="Gemini tokens used today"
            display="flex"
            flexDirection="column"
            alignItems={{ base: 'center', lg: 'flex-start' }}
            gap="0.5"
            w="full"
            px={{ base: '0', lg: '11px' }}
            py="2.5"
            borderRadius="8px"
            bg="app.railHoverBg"
            color="app.textMuted"
            textAlign="left"
            cursor="pointer"
            _hover={{ color: 'app.text' }}
            _expanded={{ bg: 'app.railHoverBg' }}
          >
            <Text as="span" fontSize="11px" color="app.textFaint" whiteSpace="nowrap" display={wideRailOnly}>
              Gemini today
            </Text>
            <Text
              as="span"
              maxW="full"
              fontSize={{ base: '11px', lg: '13px' }}
              fontWeight="600"
              fontVariantNumeric="tabular-nums"
              truncate
            >
              {compact(totalTokens)}
              <Box as="span" display={{ base: 'none', lg: 'inline' }}>
                {' '}
                tokens · {calls}
              </Box>
            </Text>
            {/* No budget, no bar: an always-empty track reads as broken, and a
                filled one would imply a ceiling that does not exist. */}
            {fraction !== null && (
              <Box w="full" h="3px" mt="1" borderRadius="full" bg="app.border" overflow="hidden">
                <Box
                  h="full"
                  borderRadius="full"
                  w={`${Math.max(4, fraction * 100)}%`}
                  bg={overBudget ? 'app.danger' : 'app.accent'}
                />
              </Box>
            )}
          </chakra.button>
        </Popover.Trigger>
      </Box>

      <Portal>
        <Popover.Positioner>
          <Popover.Content {...card} w="240px" p="4" borderRadius="12px" boxShadow="app">
            <Text fontSize="xs" fontWeight="medium" color="app.text" mb="0.5">
              Gemini today
            </Text>
            <Text fontSize="lg" fontWeight="medium" color="app.text" lineHeight="1.2">
              {totalTokens.toLocaleString()}
            </Text>
            <Text fontSize="11px" color="app.textFaint" mb="3">
              tokens · {calls}
            </Text>

            <Box borderTopWidth="1px" borderColor="app.border" pt="2">
              <Row label="Input" value={usage.promptTokens.toLocaleString()} />
              <Row label="Output" value={(usage.outputTokens + usage.thoughtTokens).toLocaleString()} />
              <Row label="Daily suggestion" value={compact(usage.byFeature.daily)} />
              <Row label="Questions" value={compact(usage.byFeature.quiz)} />
              <Row label="Explanations" value={compact(usage.byFeature.explain)} />
              {/* A cloud from before the tutor existed sends no count for it. */}
              <Row label="Matura tutor" value={compact(usage.byFeature.tutor ?? 0)} />
            </Box>

            <Text fontSize="10px" color="app.textFaint" mt="3" lineHeight="1.5">
              {hasBudget
                ? `${Math.round((totalTokens / budget) * 100)}% of ${compact(budget)} · resets at midnight`
                : 'Resets at midnight. Google exposes no quota to read, so there is no bar until you set a budget of your own.'}
            </Text>
            <Button
              variant="plain"
              size="2xs"
              px="0"
              h="auto"
              mt="1"
              alignSelf="flex-start"
              fontSize="10px"
              color="app.accent"
              _hover={{ textDecoration: 'underline' }}
              onClick={() => {
                setOpen(false)
                setTab('settings')
              }}
            >
              {hasBudget ? 'Change budget in Settings' : 'Set a budget in Settings'}
            </Button>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  )
}
