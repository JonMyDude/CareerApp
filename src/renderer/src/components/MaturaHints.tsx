import { useState } from 'react'
import { Box, Button, Flex, Stack, Text } from '@chakra-ui/react'
import { LuLightbulb } from 'react-icons/lu'
import type { MaturaTask } from '@shared/matura'
import { ipcErrorMessage } from '../store/ipcError'
import { refreshUsage } from '../store/useUsageStore'
import { card, kicker, quietButton } from '../theme/styles'
import RichText from './RichText'

const LEVELS = 3
const LEVEL_LABELS = ['Usmeritev', 'Prvi korak', 'Postopek']

/**
 * Hints for one task before its solution is shown: a direction, then a first
 * step, then most of the working — never the answer. Made by Gemini from the
 * task and its navodila the first time, cached in the cloud after that.
 */
export default function MaturaHints({ task }: { task: MaturaTask }): React.JSX.Element {
  const [hints, setHints] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function more(): Promise<void> {
    setLoading(true)
    setError(null)
    try {
      setHints(await window.api.matura.hint(task.id, hints.length + 1))
      refreshUsage()
    } catch (failure) {
      setError(ipcErrorMessage(failure))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Stack gap="2" data-matura-hints>
      {hints.length > 0 && (
        <Box {...card} p="4">
          <Text {...kicker} mb="2">
            Namigi
          </Text>
          <Stack gap="3">
            {hints.map((hint, level) => (
              <Box key={level}>
                <Text fontSize="12px" fontWeight="700" color="app.accent" mb="0.5">
                  {level + 1}. {LEVEL_LABELS[level]}
                </Text>
                <Box fontSize="14px" lineHeight="1.6" color="app.text">
                  <RichText text={hint} />
                </Box>
              </Box>
            ))}
          </Stack>
        </Box>
      )}
      <Flex align="center" gap="3" wrap="wrap">
        {hints.length < LEVELS && (
          <Button
            h="36px"
            px="3"
            gap="2"
            fontSize="13px"
            {...quietButton}
            loading={loading}
            onClick={() => void more()}
            title="Namig brez rešitve. Prvič ga napiše AI, potem je shranjen."
          >
            <LuLightbulb /> {hints.length === 0 ? 'Namig' : 'Še en namig'}
          </Button>
        )}
        {error && (
          <Text fontSize="12px" color="app.danger">
            {error}
          </Text>
        )}
      </Flex>
    </Stack>
  )
}
