import { useEffect, useRef } from 'react'
import { Box, Flex, Tabs } from '@chakra-ui/react'
import { motion } from 'motion/react'
import { QUICK_QUIZ } from '@shared/quizReminders'
import PullToRefresh from './components/PullToRefresh'
import SideRail from './components/SideRail'
import { PANELS, TABS } from './tabs/config'
import { useGlobalHotkeys } from './lib/hotkeys'
import { useDailyStore } from './store/useDailyStore'
import { refreshAll } from './lib/refresh'
import { useInterestsStore } from './store/useInterestsStore'
import { useNavStore, type TabId } from './store/useNavStore'
import { useQuizStore } from './store/useQuizStore'
import { springSnappy } from './theme/motion'

export default function App(): React.JSX.Element {
  const load = useInterestsStore((state) => state.load)
  const mainRef = useRef<HTMLDivElement>(null)
  // Controlled, not `defaultValue`: the rail's gliding indicator and the panel
  // entrance both need the selected tab, and other tabs can change it.
  const selected = useNavStore((state) => state.tab)
  const setSelected = useNavStore((state) => state.setTab)
  // The Notes tab's expanded view, and a note open on a phone: no rail, no tab bar.
  const focus = useNavStore((state) => state.focus)
  // Notes is a workspace, not a page: edge to edge, scrolling inside itself.
  const fullBleed = selected === 'notes' || selected === 'geo'
  // Ctrl+1…7 for the tabs in rail order, Ctrl+, for Settings.
  useGlobalHotkeys(TABS)

  // One load at startup; every tab reads the same store afterwards.
  useEffect(() => {
    void load()
  }, [load])

  // A file dropped where nothing takes it would replace the whole page with
  // that file. The Notes tab's drop zones accept theirs first.
  useEffect(() => {
    const refuse = (event: DragEvent): void => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'none'
    }
    document.addEventListener('dragover', refuse)
    document.addEventListener('drop', refuse)
    return () => {
      document.removeEventListener('dragover', refuse)
      document.removeEventListener('drop', refuse)
    }
  }, [])

  // Events from the main process, and the day rolling over while the app
  // sits open in the tray.
  useEffect(() => {
    const offDaily = window.api.on.dailyChanged(() => void useDailyStore.getState().load())
    const offNavigate = window.api.on.navigate((tab) => {
      // Android's quiz nudge: the Quiz tab, straight into a 5-question round.
      if (tab === QUICK_QUIZ) {
        setSelected('questions')
        void useQuizStore.getState().startQuick()
      } else if (PANELS.some((panel) => panel.id === tab)) setSelected(tab as TabId)
    })
    const onWake = (): void => {
      if (document.visibilityState !== 'visible') return
      // Another device may have changed things meanwhile.
      void refreshAll()
    }
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    return () => {
      offDaily()
      offNavigate()
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [setSelected])

  return (
    <Tabs.Root
      value={selected}
      onValueChange={(details) => setSelected(details.value as TabId)}
      orientation="vertical"
      variant="plain"
      display="flex"
      h="100vh"
      bg="app.bg"
      bgImage="var(--app-glow)"
      color="app.text"
    >
      {!focus && <SideRail selected={selected} />}

      <Flex direction="column" flex="1" minW="0" position="relative">
        {/* Android: pull down on any tab but Settings to fetch the latest. */}
        <PullToRefresh
          scrollRef={mainRef}
          enabled={window.api.platform === 'android' && selected !== 'settings' && !fullBleed}
        />

        {/* The window's title bar: the native one is hidden, so this strip is
            what you drag the window by, and Electron draws the three caption
            buttons over its right end (height: TITLE_BAR_HEIGHT in main).
            Anything clickable added here needs `WebkitAppRegion: 'no-drag'`.
            In a browser there is no frame to hold, just a little top margin. */}
        <Box
          // On a phone: clear of the status bar and the notch.
          h={{
            base: 'calc(12px + env(safe-area-inset-top))',
            md: window.api.platform === 'desktop' ? '34px' : '16px'
          }}
          flexShrink="0"
          css={{ WebkitAppRegion: 'drag' }}
        />

        <Box
          as="main"
          ref={mainRef}
          flex="1"
          minH="0"
          overflowY={fullBleed ? 'hidden' : 'auto'}
          overflowX="hidden"
          // The containing block for anything absolute inside, such as each
          // dropdown's hidden native <select>: without it they're placed on the
          // page, and one low in a scrolled tab made the whole window scroll.
          position="relative"
          // The pull is ours; the WebView's own overscroll glow would fight it.
          overscrollBehaviorY="contain"
        >
          {/* On a phone the bottom tab bar covers the end of the page, so it gets room. */}
          <Box
            maxW={fullBleed ? 'none' : '1040px'}
            h={fullBleed ? 'full' : undefined}
            mx="auto"
            px={fullBleed ? '0' : { base: '4', md: '8' }}
            pt={fullBleed ? '0' : '1'}
            pb={
              fullBleed
                ? { base: focus ? '0' : 'calc(80px + env(safe-area-inset-bottom))', md: '0' }
                : { base: 'calc(104px + env(safe-area-inset-bottom))', md: '12' }
            }
          >
            {PANELS.map(({ id, Component }) => (
              <Tabs.Content key={id} value={id} p="0" h={id === 'notes' || id === 'geo' ? 'full' : undefined}>
                {/* Panels stay mounted — the Daily tab loads on mount, so
                    unmounting would re-trigger generation. Inactive panels are
                    display:none, so only the entrance of the new one is seen. */}
                <motion.div
                  initial={false}
                  animate={selected === id ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                  transition={springSnappy}
                  style={id === 'notes' || id === 'geo' ? { height: '100%' } : undefined}
                >
                  <Component />
                </motion.div>
              </Tabs.Content>
            ))}
          </Box>
        </Box>
      </Flex>
    </Tabs.Root>
  )
}
