import { Notification } from 'electron'
import { appIconPath, showMainWindow } from './background'

/**
 * The focus timer's end, as a Windows notification. Timed here rather than in
 * the page: a hidden window's timers are throttled, the main process's aren't.
 */

let timer: NodeJS.Timeout | null = null
/** Held so its click still works: a collected notification drops its events. */
let shown: Notification | null = null

const SIX_HOURS = 6 * 60 * 60 * 1000

export function setFocusAlarm(at: unknown, title: unknown, body: unknown): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (typeof at !== 'number' || typeof title !== 'string' || typeof body !== 'string') return
  const delay = at - Date.now()
  if (delay < 0 || delay > SIX_HOURS || !Notification.isSupported()) return
  timer = setTimeout(() => {
    timer = null
    shown?.close()
    shown = new Notification({ title: title.slice(0, 120), body: body.slice(0, 200), icon: appIconPath() })
    shown.on('click', () => showMainWindow())
    shown.show()
  }, delay)
}
