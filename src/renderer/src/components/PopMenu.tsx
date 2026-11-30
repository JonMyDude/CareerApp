import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Box, chakra, Portal, Text } from '@chakra-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { popIn } from '../theme/motion'

export interface PopMenuItem {
  label: string
  icon?: React.ReactNode
  /** Shown faint at the right end: a shortcut, a file type. */
  hint?: string
  danger?: boolean
  onSelect: () => void
}

interface Props {
  /** Where it opens, in viewport pixels; null when closed. */
  at: { x: number; y: number } | null
  items: PopMenuItem[]
  onClose: () => void
  /** Accessible name. */
  label: string
}

/**
 * A small menu at a point: a right-click menu, or a dropdown under a button.
 * Arrow keys move, Enter picks, Escape or a click elsewhere closes it. It
 * stays inside the window.
 */
export default function PopMenu({ at, items, onClose, label }: Props): React.JSX.Element {
  const menu = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState(at)

  // Kept on screen: flipped left or up when it would run off the edge.
  useLayoutEffect(() => {
    if (!at || !menu.current) return setPlace(at)
    const { width, height } = menu.current.getBoundingClientRect()
    setPlace({
      x: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      y: at.y + height > window.innerHeight - 8 ? Math.max(8, at.y - height) : at.y
    })
  }, [at])

  useEffect(() => {
    if (!at) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const close = (event: Event): void => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) return
      onClose()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      const options = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
      const at = options.indexOf(document.activeElement as HTMLElement)
      options[(at + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus()
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
      document.removeEventListener('scroll', close, true)
    }
  }, [at, onClose])

  return (
    <Portal>
      <AnimatePresence>
        {at && (
          <motion.div
            key="menu"
            ref={menu}
            role="menu"
            aria-label={label}
            variants={popIn}
            initial="hidden"
            animate="shown"
            exit="exit"
            style={{
              position: 'fixed',
              left: place?.x ?? at.x,
              top: place?.y ?? at.y,
              zIndex: 50,
              transformOrigin: 'top left'
            }}
          >
            <Box
              minW="210px"
              p="1.5"
              bg="app.surface"
              borderWidth="1px"
              borderColor="app.border"
              borderRadius="12px"
              boxShadow="var(--app-menu-shadow)"
            >
              {items.map((item, position) => (
                <chakra.button
                  key={`${position}:${item.label}`}
                  type="button"
                  role="menuitem"
                  display="flex"
                  alignItems="center"
                  gap="2.5"
                  w="full"
                  h="34px"
                  px="2.5"
                  borderRadius="8px"
                  cursor="pointer"
                  fontSize="13.5px"
                  fontWeight="500"
                  textAlign="left"
                  color={item.danger ? 'app.danger' : 'app.text'}
                  _hover={{ bg: item.danger ? 'app.dangerSubtle' : 'app.surfaceHover' }}
                  _focusVisible={{ bg: item.danger ? 'app.dangerSubtle' : 'app.surfaceHover', outline: 'none' }}
                  onClick={() => {
                    onClose()
                    item.onSelect()
                  }}
                >
                  <Box as="span" display="flex" fontSize="15px" color={item.danger ? 'app.danger' : 'app.textMuted'}>
                    {item.icon}
                  </Box>
                  <Text as="span" flex="1" truncate>
                    {item.label}
                  </Text>
                  {item.hint && (
                    <Text as="span" fontSize="11.5px" color="app.textFaint">
                      {item.hint}
                    </Text>
                  )}
                </chakra.button>
              ))}
            </Box>
          </motion.div>
        )}
      </AnimatePresence>
    </Portal>
  )
}
