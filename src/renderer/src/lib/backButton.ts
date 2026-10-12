import { useEffect, useRef } from 'react'

/**
 * Back — Android's button, or the browser's — closes the topmost overlay (the
 * calculator, the fullscreen board) instead of leaving the app.
 *
 * Each open overlay holds one history entry. Back pops it, and the newest
 * overlay closes. Closing one with its own button takes its entry back off, and
 * the pop that causes is ignored, so an overlay underneath stays open.
 * Android needs MainActivity's back callback for any of this: without it the
 * button never reaches the page.
 */

const open: (() => void)[] = []
let ignoredPops = 0

window.addEventListener('popstate', () => {
  if (ignoredPops > 0) {
    ignoredPops--
    return
  }
  open.pop()?.()
})

export function useBackToClose(isOpen: boolean, onClose: () => void): void {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    if (!isOpen) return
    const entry = (): void => close.current()
    open.push(entry)
    history.pushState({ overlay: true }, '')
    return () => {
      const at = open.indexOf(entry)
      // Back already closed it, and its entry went with it.
      if (at === -1) return
      open.splice(at, 1)
      ignoredPops++
      history.back()
    }
  }, [isOpen])
}
