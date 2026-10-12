import { Button, Text } from '@chakra-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { crossfade } from '../theme/motion'
import { quietButton } from '../theme/styles'

/** A row's action buttons, crossfading to "Delete? Yes / No" while `confirming`. */
export default function ConfirmDelete({
  confirming,
  onYes,
  onNo,
  size,
  children
}: {
  confirming: boolean
  onYes: () => void
  onNo: () => void
  /** 'xs' on the interest rows, the tighter '2xs' in the Daily history. */
  size: 'xs' | '2xs'
  children: React.ReactNode
}): React.JSX.Element {
  const radius = size === 'xs' ? '7px' : '6px'
  return (
    <AnimatePresence mode="wait" initial={false}>
      {confirming ? (
        <motion.div
          key="confirm"
          variants={crossfade}
          initial="hidden"
          animate="shown"
          exit="exit"
          style={{ display: 'flex', alignItems: 'center', gap: 4 }}
        >
          <Text fontSize={size === 'xs' ? '13px' : '12px'} color="app.textMuted" mr="1">
            Delete?
          </Text>
          <Button
            size={size}
            borderRadius={radius}
            bg="app.danger"
            color="app.accentFg"
            _hover={{ bg: 'app.dangerHover' }}
            onClick={onYes}
          >
            Yes
          </Button>
          <Button size={size} {...quietButton} borderRadius={radius} onClick={onNo}>
            No
          </Button>
        </motion.div>
      ) : (
        <motion.div
          key="actions"
          variants={crossfade}
          initial="hidden"
          animate="shown"
          exit="exit"
          style={{ display: 'flex', alignItems: 'center', gap: 2 }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
