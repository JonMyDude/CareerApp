import { useState } from 'react'
import { Button, Flex, Text } from '@chakra-ui/react'
import { LuRotateCcw } from 'react-icons/lu'
import { useMaturaStore } from '../store/useMaturaStore'
import { quietButton, secondaryButton } from '../theme/styles'

/**
 * "Ponastavi napredek": forgets every Matura score, so the Napredek bars and
 * "Ponovi zgrešene" start over. Asks first — there is no undo. Under the
 * Napredek panel and in Settings.
 */
export default function ResetMaturaProgress(): React.JSX.Element {
  const resetHistory = useMaturaStore((state) => state.resetHistory)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function reset(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await resetHistory()
      setDone(true)
      setConfirming(false)
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Flex direction="column" gap="2" align="flex-start" data-matura-reset>
      {confirming ? (
        <Flex align="center" gap="2" wrap="wrap">
          <Text fontSize="13px" color="app.textMuted">
            Izbrišem vse točke in poskusne mature? Tega ni mogoče razveljaviti.
          </Text>
          <Button
            h="32px"
            px="3"
            fontSize="13px"
            borderRadius="8px"
            bg="app.danger"
            color="app.accentFg"
            _hover={{ bg: 'app.dangerHover' }}
            loading={busy}
            onClick={() => void reset()}
          >
            Da, ponastavi
          </Button>
          <Button h="32px" px="3" fontSize="13px" {...quietButton} disabled={busy} onClick={() => setConfirming(false)}>
            Ne
          </Button>
        </Flex>
      ) : (
        <Button
          h="32px"
          px="3"
          gap="2"
          fontSize="13px"
          {...secondaryButton}
          onClick={() => {
            setDone(false)
            setConfirming(true)
          }}
        >
          <LuRotateCcw /> Ponastavi napredek
        </Button>
      )}
      {done && (
        <Text fontSize="12px" color="app.success">
          Napredek je ponastavljen.
        </Text>
      )}
      {error && (
        <Text fontSize="12px" color="app.danger" role="alert">
          {error}
        </Text>
      )}
    </Flex>
  )
}
