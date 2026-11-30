import { useState } from 'react'
import { Button, chakra, Flex, Text } from '@chakra-ui/react'
import { quietButton } from '../theme/styles'

/** "Pozabi napredek" under a quiz's setup: everything counts as never asked again. Asks first. */
export default function ForgetProgress({ forget }: { forget: () => Promise<void> }): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return confirming ? (
    <Flex align="center" gap="2" wrap="wrap">
      <Text fontSize="12.5px" color="app.textMuted">
        Pozabim vse odgovore?
      </Text>
      <Button
        h="30px"
        px="3"
        fontSize="12.5px"
        bg="app.danger"
        color="app.accentFg"
        _hover={{ bg: 'app.dangerHover' }}
        borderRadius="8px"
        onClick={() =>
          void forget()
            .then(() => setConfirming(false))
            .catch((failure) => setError((failure as Error).message))
        }
      >
        Pozabi
      </Button>
      <Button h="30px" px="3" fontSize="12.5px" {...quietButton} onClick={() => setConfirming(false)}>
        Ne
      </Button>
      {error && (
        <Text fontSize="12px" color="app.danger">
          {error}
        </Text>
      )}
    </Flex>
  ) : (
    <chakra.button
      type="button"
      alignSelf="flex-start"
      fontSize="12px"
      color="app.textFaint"
      cursor="pointer"
      _hover={{ color: 'app.danger' }}
      onClick={() => setConfirming(true)}
    >
      Pozabi napredek
    </chakra.button>
  )
}
