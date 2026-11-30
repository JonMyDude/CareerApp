import { Box, Flex, Grid, IconButton, Stack, Text } from '@chakra-ui/react'
import { LuX } from 'react-icons/lu'
import type { WritingFeedback } from '@shared/types'
import { card, gradientFill, iconButton, kicker } from '../../theme/styles'

const share = (points: number, max: number): number => (max > 0 ? Math.round((points / max) * 100) : 0)

/** What Gemini made of an essay, criterion by criterion. Shown above the note it assesses. */
export default function EssayFeedback({
  feedback,
  onClose
}: {
  feedback: WritingFeedback
  onClose: () => void
}): React.JSX.Element {
  return (
    <Stack {...card} gap="5" p="5" mb="4" data-essay-feedback>
      <Flex align="flex-start" justify="space-between" gap="3">
        <Box>
          <Text {...kicker} mb="1">
            Ocena po merilih · AI
          </Text>
          <Text fontSize="24px" fontWeight="800" color="app.text" fontVariantNumeric="tabular-nums">
            {feedback.points}
            <Text as="span" fontSize="15px" fontWeight="600" color="app.textFaint">
              {' '}
              / {feedback.max} točk · {share(feedback.points, feedback.max)} %
            </Text>
          </Text>
        </Box>
        <IconButton aria-label="Zapri oceno" size="xs" {...iconButton} onClick={onClose}>
          <LuX />
        </IconButton>
      </Flex>

      {feedback.summary && (
        <Text fontSize="14px" lineHeight="1.6" color="app.text">
          {feedback.summary}
        </Text>
      )}

      {feedback.criteria.length > 0 && (
        <Stack gap="3">
          {feedback.criteria.map((criterion) => (
            <Box key={criterion.name}>
              <Flex justify="space-between" gap="3" fontSize="13px">
                <Text fontWeight="600" color="app.text">
                  {criterion.name}
                </Text>
                <Text color="app.textMuted" fontVariantNumeric="tabular-nums" flexShrink="0">
                  {criterion.points}/{criterion.max}
                </Text>
              </Flex>
              <Box h="5px" mt="1" mb="1.5" borderRadius="full" bg="app.border" overflow="hidden">
                <Box h="full" borderRadius="full" {...gradientFill} w={`${share(criterion.points, criterion.max)}%`} />
              </Box>
              <Text fontSize="12.5px" lineHeight="1.5" color="app.textMuted">
                {criterion.comment}
              </Text>
            </Box>
          ))}
        </Stack>
      )}

      <Grid templateColumns={{ base: '1fr', md: '1fr 1fr' }} gap="4">
        {[
          { title: 'Dobro', items: feedback.strengths, color: 'app.success' },
          { title: 'Za več točk', items: feedback.improvements, color: 'app.accent' }
        ].map(
          (group) =>
            group.items.length > 0 && (
              <Box key={group.title}>
                <Text fontSize="13px" fontWeight="700" color={group.color} mb="1.5">
                  {group.title}
                </Text>
                <Stack as="ul" gap="1.5" pl="4" m="0" fontSize="13px" lineHeight="1.5" color="app.text">
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </Stack>
              </Box>
            )
        )}
      </Grid>

      {feedback.comments.length > 0 && (
        <Stack gap="2.5">
          <Text fontSize="13px" fontWeight="700" color="app.text">
            Pripombe ob besedilu
          </Text>
          {feedback.comments.map((comment) => (
            <Box key={comment.quote} pl="3" borderLeftWidth="3px" borderColor="app.borderStrong">
              <Text fontSize="13px" fontStyle="italic" color="app.textMuted">
                “{comment.quote}”
              </Text>
              <Text fontSize="13px" lineHeight="1.5" color="app.text">
                {comment.comment}
              </Text>
            </Box>
          ))}
        </Stack>
      )}

      <Text fontSize="11.5px" color="app.textFaint">
        To je ocena umetne inteligence po uradnih merilih, ne prava ocena. Ista besedila se ne ocenjujejo dvakrat.
      </Text>
    </Stack>
  )
}
