import { useState } from 'react'
import { Box, chakra, Flex, Image, Portal, Tabs, Text } from '@chakra-ui/react'
import { AnimatePresence, motion } from 'motion/react'
import { LuEllipsis, LuRefreshCw, LuTimer } from 'react-icons/lu'
import logo from '../logo.png'
import { SETTINGS_TAB, TABS, type TabDef } from '../tabs/config'
import UsageMeter from './UsageMeter'
import { FocusPanel, FocusPill, useFocusLabel } from './FocusTimer'
import { useFocusStore } from '../store/useFocusStore'
import { useBackToClose } from '../lib/backButton'
import { refreshAll } from '../lib/refresh'
import { useNavStore } from '../store/useNavStore'
import { popIn } from '../theme/motion'
import { card, wideRailOnly } from '../theme/styles'

/**
 * The tab triggers and the Settings button look the same. A narrow window
 * folds the rail to its icons, so each item keeps an aria-label and a title.
 */
const itemStyle = {
  position: 'relative',
  // On a phone the items share the bottom bar equally, icons centred.
  justifyContent: { base: 'center', md: 'flex-start' },
  gap: '3',
  flex: { base: '1', md: 'none' },
  w: { base: 'auto', md: 'full' },
  h: { base: '56px', md: '40px' },
  px: '11px',
  borderRadius: '8px',
  color: 'app.textMuted',
  textAlign: 'left',
  _hover: { bg: 'app.railHoverBg', color: 'app.text' },
  // A short gradient tick at the rail's edge marks the selected item.
  _before: {
    content: '""',
    position: 'absolute',
    left: '0',
    top: '25%',
    h: '50%',
    w: '3px',
    borderRadius: 'full',
    bgImage: 'var(--app-gradient)',
    opacity: 0
  },
  // The selected item keeps its own background under the pointer. It switches
  // instantly on click: a gliding chip fought the hover background.
  _selected: {
    bg: { base: 'app.accentSubtle', md: 'app.railActiveBg' },
    color: 'app.text',
    _hover: { bg: { base: 'app.accentSubtle', md: 'app.railActiveBg' } },
    _before: { opacity: { base: 0, md: 1 } }
  },
  css: { WebkitAppRegion: 'no-drag' }
} as const

function ItemContent({
  item,
  selected,
  hint
}: {
  item: Pick<TabDef, 'icon' | 'label'>
  selected: boolean
  hint?: string
}): React.JSX.Element {
  return (
    <>
      <Box as="span" display="flex" fontSize="18px" color={selected ? 'app.accent' : 'app.railIcon'}>
        {item.icon}
      </Box>
      <Text as="span" flex="1" fontSize="14px" fontWeight="600" whiteSpace="nowrap" display={wideRailOnly}>
        {item.label}
      </Text>
      {hint && !selected && (
        <Text
          as="span"
          fontSize="11px"
          color="app.textFaint"
          whiteSpace="nowrap"
          display={wideRailOnly}
          // Shown on hover only (see the tab list): kept in place so nothing shifts.
          opacity="0"
          transition="opacity 120ms ease"
          data-rail-hint
        >
          {hint}
        </Text>
      )}
    </>
  )
}

interface Props {
  /** The selected tab id, for the icon colour and the Settings item. */
  selected: string
}

/** On a phone, what the bar's More button opens: the tabs marked `inMore`, then Settings. */
const MORE_ITEMS = [...TABS.filter((tab) => tab.inMore), SETTINGS_TAB]

/**
 * The labelled nav on the left: brand, the tabs with their shortcuts, the
 * token meter and Settings. On a phone (below Chakra's `md`, 768px) it is a
 * bottom tab bar instead: the everyday tabs as icons, and a More button for
 * the rest and Settings — seven icons were too cramped to hit.
 * Must be rendered inside <Tabs.Root> — Tabs.List
 * and Tabs.Trigger read the tab state from its context.
 *
 * The native title bar is hidden, so the rail's empty space drags the window;
 * everything clickable in it opts out with `no-drag`.
 */
export default function SideRail({ selected }: Props): React.JSX.Element {
  const setTab = useNavStore((state) => state.setTab)
  const settingsOpen = selected === SETTINGS_TAB.id
  const [refreshing, setRefreshing] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [focusAt, setFocusAt] = useState<{ x: number; y: number } | null>(null)
  const focusLabel = useFocusLabel()
  const focusing = useFocusStore((state) => state.running !== null)
  const moreSelected = MORE_ITEMS.some((item) => item.id === selected)
  useBackToClose(moreOpen, () => setMoreOpen(false))

  async function refresh(): Promise<void> {
    if (refreshing) return
    setRefreshing(true)
    try {
      await refreshAll(true)
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <Flex
      as="nav"
      direction={{ base: 'row', md: 'column' }}
      gap="0.5"
      flexShrink="0"
      position={{ base: 'fixed', md: 'static' }}
      insetX="0"
      bottom="0"
      zIndex="10"
      w={{ base: 'full', md: '64px', lg: '216px' }}
      px={{ base: '2', md: '3' }}
      // 12 + 56 + 12: Android's own 80dp navigation-bar height.
      pt="3"
      // Clear of Android's navigation buttons, which are drawn over the page.
      pb={{ base: 'calc(12px + env(safe-area-inset-bottom))', md: '3' }}
      bg={{ base: 'app.barBg', md: 'app.railBg' }}
      backdropFilter={{ base: 'blur(14px) saturate(1.4)', md: 'none' }}
      // No divider beside the rail: its own background sets it apart. The phone bar keeps its top line.
      borderTopWidth={{ base: '1px', md: '0' }}
      borderColor="app.border"
      css={{ WebkitAppRegion: 'drag', userSelect: 'none' }}
    >
      <Flex display={{ base: 'none', md: 'flex' }} align="center" gap="2.5" h="44px" px="1.5" mb="3.5">
        <Image src={logo} alt="" boxSize="28px" flexShrink="0" />
        <Box minW="0" display={wideRailOnly}>
          <Text fontSize="15px" fontWeight="600" lineHeight="1.2" color="app.text" whiteSpace="nowrap">
            Career App
          </Text>
          <Text fontSize="11px" lineHeight="1.3" color="app.textFaint" whiteSpace="nowrap">
            One nudge at a time
          </Text>
        </Box>
      </Flex>

      {/* On a phone the list steps aside (`contents`), so its bar tabs and
          More share the bar as equal slots. */}
      <Tabs.List
        display={{ base: 'contents', md: 'flex' }}
        flexDirection={{ base: 'row', md: 'column' }}
        gap="0.5"
        border="none"
        bg="transparent"
        p="0"
        w={{ base: 'auto', md: 'full' }}
        css={{
          '& [role=tab]:hover [data-rail-hint], & [role=tab]:focus-visible [data-rail-hint]': { opacity: 1 }
        }}
      >
        {TABS.map((tab, position) => (
          <Tabs.Trigger
            key={tab.id}
            value={tab.id}
            aria-label={tab.label}
            title={position < 9 ? `${tab.label} (Ctrl+${position + 1})` : tab.label}
            {...itemStyle}
            display={tab.inMore ? { base: 'none', md: 'flex' } : 'flex'}
          >
            <ItemContent item={tab} selected={selected === tab.id} hint={position < 9 ? `Ctrl ${position + 1}` : undefined} />
          </Tabs.Trigger>
        ))}
      </Tabs.List>

      <chakra.button
        type="button"
        display={{ base: 'flex', md: 'none' }}
        alignItems="center"
        cursor="pointer"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        data-selected={moreSelected ? '' : undefined}
        onClick={() => setMoreOpen((open) => !open)}
        {...itemStyle}
      >
        <ItemContent item={{ label: 'More', icon: <LuEllipsis /> }} selected={moreSelected || moreOpen} />
      </chakra.button>

      {/* Portalled: the bar's backdrop blur would otherwise make it the
          containing block of anything fixed inside it. */}
      <Portal>
        {moreOpen && <Box hideFrom="md" position="fixed" inset="0" zIndex="20" onClick={() => setMoreOpen(false)} />}
        <AnimatePresence>
          {moreOpen && (
            <motion.div
              key="more"
              variants={popIn}
              initial="hidden"
              animate="shown"
              exit="exit"
              style={{
                position: 'fixed',
                right: 8,
                // Just above the bar: 12 + 56 + 12, plus Android's navigation buttons.
                bottom: 'calc(88px + env(safe-area-inset-bottom))',
                zIndex: 21,
                transformOrigin: 'bottom right'
              }}
            >
              <Box hideFrom="md" role="menu" {...card} p="1.5" minW="200px">
                {MORE_ITEMS.map((item) => (
                  <chakra.button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    display="flex"
                    alignItems="center"
                    gap="3"
                    w="full"
                    h="48px"
                    px="3"
                    borderRadius="10px"
                    cursor="pointer"
                    fontSize="15px"
                    fontWeight="600"
                    color={selected === item.id ? 'app.text' : 'app.textMuted'}
                    bg={selected === item.id ? 'app.accentSubtle' : 'transparent'}
                    _hover={{ bg: 'app.surfaceHover', color: 'app.text' }}
                    onClick={() => {
                      setTab(item.id)
                      setMoreOpen(false)
                    }}
                  >
                    <Box
                      as="span"
                      display="flex"
                      fontSize="18px"
                      color={selected === item.id ? 'app.accent' : 'app.railIcon'}
                    >
                      {item.icon}
                    </Box>
                    {item.label}
                  </chakra.button>
                ))}
                <chakra.button
                  type="button"
                  role="menuitem"
                  display="flex"
                  alignItems="center"
                  gap="3"
                  w="full"
                  h="48px"
                  px="3"
                  borderRadius="10px"
                  cursor="pointer"
                  fontSize="15px"
                  fontWeight="600"
                  color="app.textMuted"
                  _hover={{ bg: 'app.surfaceHover', color: 'app.text' }}
                  onClick={() => {
                    setMoreOpen(false)
                    setFocusAt({ x: 8, y: window.innerHeight - 560 })
                  }}
                >
                  <Box as="span" display="flex" fontSize="18px" color={focusing ? 'app.accent' : 'app.railIcon'}>
                    <LuTimer />
                  </Box>
                  {focusLabel}
                </chakra.button>
              </Box>
            </motion.div>
          )}
        </AnimatePresence>
      </Portal>

      {/* The focus timer: a study session against the clock, its minutes logged per subject. */}
      <chakra.button
        type="button"
        display={{ base: 'none', md: 'flex' }}
        alignItems="center"
        cursor="pointer"
        aria-label="Focus timer"
        title="Focus timer — study against the clock, minutes logged per subject"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setFocusAt(focusAt ? null : { x: box.right + 8, y: box.top - 120 })
        }}
        {...itemStyle}
        mt="3"
      >
        <ItemContent item={{ label: focusLabel, icon: <LuTimer /> }} selected={focusing} />
      </chakra.button>
      <FocusPill onOpen={setFocusAt} />
      <FocusPanel at={focusAt} onClose={() => setFocusAt(null)} />

      <Box flex="1" display={{ base: 'none', md: 'block' }} />

      {/* Re-reads everything from the cloud. Phones pull the page down instead. */}
      <chakra.button
        type="button"
        display={{ base: 'none', md: 'flex' }}
        alignItems="center"
        cursor="pointer"
        aria-label="Refresh"
        aria-busy={refreshing}
        title="Refresh — fetch the latest from the cloud"
        onClick={() => void refresh()}
        {...itemStyle}
        css={{
          WebkitAppRegion: 'no-drag',
          '& svg': refreshing ? { animation: 'app-spin 0.8s linear infinite' } : {}
        }}
      >
        <ItemContent
          item={{
            label: refreshing ? 'Refreshing…' : 'Refresh',
            icon: <LuRefreshCw />
          }}
          selected={false}
        />
      </chakra.button>

      {/* A phone's bar has no room for it; Settings shows it there instead. */}
      <Box display={{ base: 'none', md: 'block' }}>
        <UsageMeter />
      </Box>

      {/* Not a Tabs.Trigger — Settings sits apart from the tab list — so it
          marks itself selected with the same data attribute. */}
      <chakra.button
        type="button"
        display={{ base: 'none', md: 'flex' }}
        alignItems="center"
        cursor="pointer"
        aria-label={SETTINGS_TAB.label}
        aria-current={settingsOpen ? 'page' : undefined}
        data-selected={settingsOpen ? '' : undefined}
        title={`${SETTINGS_TAB.label} (Ctrl+,)`}
        onClick={() => setTab('settings')}
        {...itemStyle}
      >
        <ItemContent item={SETTINGS_TAB} selected={settingsOpen} />
      </chakra.button>
    </Flex>
  )
}
