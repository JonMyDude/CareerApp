import { registerPlugin } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { LocalNotifications } from '@capacitor/local-notifications'
import { Preferences } from '@capacitor/preferences'
import { Share } from '@capacitor/share'
import { todayKey } from '@shared/date'
import { cloudMethods, IPC } from '@shared/ipc'
import { createQueue } from '@shared/queue'
import { planQuizReminders, QUICK_QUIZ, QUIZ_IDS, quizNudge } from '@shared/quizReminders'
import { DEFAULT_REMINDER_TIME, TIME_PATTERN } from '@shared/reminder'
import type {
  CloudConnection,
  CloudInfo,
  DailyView,
  QuizStats,
  QuizStreak,
  ReminderSettings,
  SettingsInfo
} from '@shared/types'
import type { AppApi } from '../../preload'
import { exportFileName, makeCall } from './webApi'

/**
 * `window.api` in the Android app. The data calls are the browser's, sent to the
 * cloud's full address with the Cloudflare Access service token, as the
 * desktop's main process does (src/main/remote.ts). What belongs to the phone —
 * the connection, the reminders, the widget's streak — lives in the app's
 * private Preferences.
 */

const KEYS = {
  url: 'cloudUrl',
  clientId: 'accessClientId',
  clientSecret: 'accessClientSecret',
  reminder: 'reminder',
  quizReminder: 'quizReminder',
  // Read by the home-screen widget (StreakWidget.java) from Preferences' own storage.
  widget: 'widgetStreak'
}

async function pref(key: string): Promise<string> {
  return (await Preferences.get({ key })).value ?? ''
}

const call = makeCall({
  url: async (channel) => {
    const base = await pref(KEYS.url)
    if (!base) throw new Error('Not connected to the cloud yet. Open Settings → Cloud.')
    return `${base}/api/${encodeURIComponent(channel)}`
  },
  headers: async (): Promise<Record<string, string>> => {
    const [id, secret] = await Promise.all([pref(KEYS.clientId), pref(KEYS.clientSecret)])
    return id && secret ? { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret } : {}
  },
  unreachable: "Couldn't reach the cloud. Check your internet connection."
})

/* ---------- Connection ---------- */

async function cloudInfo(): Promise<CloudInfo> {
  const [url, id, secret] = await Promise.all([pref(KEYS.url), pref(KEYS.clientId), pref(KEYS.clientSecret)])
  // Nothing to upload: the phone never kept data of its own.
  return { url, hasToken: Boolean(id && secret), canUpload: false }
}

/** Save the address and token, then prove they work — as src/main/cloud.ts does. */
async function setConnection(connection: CloudConnection): Promise<CloudInfo> {
  const url = (connection?.url ?? '').trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Enter the full address, like https://career-app.you.workers.dev.')
  }
  if (parsed.protocol !== 'https:') throw new Error('The address must start with https://.')
  await Preferences.set({ key: KEYS.url, value: parsed.origin })
  // An empty field keeps the saved value, so the secret needn't be retyped.
  if (connection.clientId?.trim()) await Preferences.set({ key: KEYS.clientId, value: connection.clientId.trim() })
  if (connection.clientSecret?.trim()) {
    await Preferences.set({ key: KEYS.clientSecret, value: connection.clientSecret.trim() })
  }
  await call<SettingsInfo>(IPC.settingsGet)
  return cloudInfo()
}

/* ---------- Reminder ---------- */

/** The quiz nudge defaults to the evening, when an undone quiz is still worth a nudge. */
const DEFAULT_QUIZ_TIME = '19:00'

async function readReminder(key = KEYS.reminder, time = DEFAULT_REMINDER_TIME): Promise<ReminderSettings> {
  try {
    const saved = JSON.parse(await pref(key)) as Partial<ReminderSettings>
    if (typeof saved.enabled === 'boolean' && typeof saved.time === 'string' && TIME_PATTERN.test(saved.time)) {
      return { enabled: saved.enabled, time: saved.time }
    }
  } catch {
    // Nothing saved yet.
  }
  return { enabled: false, time }
}

const readQuizReminder = (): Promise<ReminderSettings> => readReminder(KEYS.quizReminder, DEFAULT_QUIZ_TIME)

/** Checks and keeps one of the phone's reminder settings; turning one on asks for notifications. */
async function saveReminder(key: string, reminder: ReminderSettings): Promise<void> {
  if (typeof reminder?.enabled !== 'boolean' || !TIME_PATTERN.test(reminder.time ?? '')) {
    throw new Error('Pick a reminder time like 09:00.')
  }
  if (reminder.enabled && !(await allowNotifications())) {
    throw new Error('Notifications are off for Career App. Allow them in Android settings.')
  }
  await Preferences.set({ key, value: JSON.stringify(reminder) })
}

/** Cancels this feature's pending notifications only; the other reminder's stay set. */
async function cancelBetween(first: number, last: number): Promise<void> {
  const { notifications } = await LocalNotifications.getPending()
  const mine = notifications.filter(({ id }) => id >= first && id <= last)
  if (mine.length > 0) await LocalNotifications.cancel({ notifications: mine.map(({ id }) => ({ id })) })
}

/** The focus timer's end; clear of the daily reminder ids (1–14, 999) and the quiz nudges. */
const FOCUS_ALARM_ID = 960

/** How many days ahead reminders are set; every visit to the app renews them. */
const DAYS_AHEAD = 14
const WAITING = { title: 'Your daily suggestion is waiting', body: 'Open Career App to see what to try today.' }

function textFor(view: DailyView | null): { title: string; body: string } {
  const today = view?.today
  return today?.suggestion ? { title: `Today: ${today.interestTitle}`, body: today.suggestion } : WAITING
}

/**
 * Android can't ask the cloud at 9:00 what today's suggestion is, so the next
 * two weeks are set in advance: today with the real text when it is known, the
 * rest with the generic one. Ticking today off drops today's.
 */
async function schedule(view: DailyView | null): Promise<void> {
  // Ids 1–DAYS_AHEAD, one per day below.
  await cancelBetween(1, DAYS_AHEAD)

  const reminder = await readReminder()
  // Daily suggestions switched off in Settings: nothing to remind about.
  if (!reminder.enabled || view?.state === 'off') return
  const [hour, minute] = reminder.time.split(':').map(Number)
  const now = new Date()

  const notifications = []
  for (let day = 0; day < DAYS_AHEAD; day++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour, minute)
    if (at <= now) continue
    const isToday = todayKey(at) === todayKey(now)
    if (isToday && view?.today?.done) continue
    notifications.push({
      id: day + 1,
      ...(isToday ? textFor(view) : WAITING),
      schedule: { at, allowWhileIdle: true },
      extra: { tab: 'daily' }
    })
  }
  if (notifications.length > 0) await LocalNotifications.schedule({ notifications })
}

let lastView: DailyView | null = null

/** Every fresh view of today renews the reminders, so they carry today's text. */
async function withReminders(view: Promise<DailyView>): Promise<DailyView> {
  const result = await view
  lastView = result
  void schedule(result).catch(() => {})
  return result
}

async function allowNotifications(): Promise<boolean> {
  const { display } = await LocalNotifications.requestPermissions()
  return display === 'granted'
}

/* ---------- Quiz nudges and the streak widget ---------- */

/** The home-screen widget (android/…/WidgetPlugin.java): redraws it from Preferences. */
const Widget = registerPlugin<{ refresh: () => Promise<void> }>('Widget')

const NO_STREAK: QuizStreak = { current: 0, doneToday: false, lastQuizDay: null }
let lastStreak: QuizStreak | null = null

/** One at a time: two stats reads close together must not interleave their cancel and schedule. */
const quizQueue = createQueue()

function scheduleQuiz(streak: QuizStreak): Promise<void> {
  return quizQueue(async () => {
    await cancelBetween(QUIZ_IDS.first, QUIZ_IDS.last)
    const reminder = await readQuizReminder()
    if (!reminder.enabled) return
    const notifications = planQuizReminders({ now: new Date(), time: reminder.time, streak }).map(
      ({ id, at, title, body }) => ({ id, title, body, schedule: { at, allowWhileIdle: true }, extra: { tab: QUICK_QUIZ } })
    )
    if (notifications.length > 0) await LocalNotifications.schedule({ notifications })
  })
}

/**
 * Every fresh read of the quiz stats — after each answer, and on each visit
 * through daily.get — redraws the widget and resets the nudges, so the fifth
 * answer of the day silences today's at once. A quiz done on another device
 * counts too: the streak is worked out in the cloud.
 */
async function refreshQuiz(stats: QuizStats): Promise<void> {
  // A cloud deployed before the streak existed doesn't send one: nothing to show yet.
  if (!stats.streak) return
  lastStreak = stats.streak
  await Preferences.set({ key: KEYS.widget, value: JSON.stringify(stats.streak) })
  // The widget is a nicety: failing to redraw it must not stop the nudges.
  await Widget.refresh().catch(() => {})
  await scheduleQuiz(stats.streak)
}

/* ---------- The API ---------- */

const data = cloudMethods(call)

export const androidApi: AppApi = {
  platform: 'android',
  ...data,
  daily: {
    ...data.daily,
    get: () => {
      // Every visit (load, refresh, return to the app) also renews the quiz nudges and the widget.
      void data.questions.stats().then(refreshQuiz).catch(() => {})
      return withReminders(data.daily.get())
    },
    generate: () => withReminders(data.daily.generate()),
    reroll: () => withReminders(data.daily.reroll()),
    setDone: (id, done) => withReminders(data.daily.setDone(id, done))
  },
  questions: {
    ...data.questions,
    stats: async () => {
      const stats = await data.questions.stats()
      void refreshQuiz(stats).catch(() => {})
      return stats
    }
  },
  settings: {
    ...data.settings,
    // The cloud's shared settings with this phone's reminders on top.
    get: async () => ({
      ...(await data.settings.get()),
      reminder: await readReminder(),
      quizReminder: await readQuizReminder()
    }),
    update: async (patch) => {
      const { reminder, quizReminder, closeToTray: _tray, openAtLogin: _login, ...shared } = patch ?? {}
      void _tray
      void _login
      if (reminder !== undefined) {
        await saveReminder(KEYS.reminder, reminder)
        await schedule(lastView)
      }
      if (quizReminder !== undefined) {
        await saveReminder(KEYS.quizReminder, quizReminder)
        await scheduleQuiz(lastStreak ?? NO_STREAK)
      }
      const info = Object.keys(shared).length > 0 ? await data.settings.update(shared) : await data.settings.get()
      return { ...info, reminder: await readReminder(), quizReminder: await readQuizReminder() }
    }
  },
  cloud: {
    get: cloudInfo,
    set: setConnection,
    upload: async () => {
      throw new Error('Only the desktop app has old files to upload.')
    }
  },
  frame: { setTheme: async () => {} },
  export: {
    // Written to the app's cache, then handed to the share sheet: Drive, Files, mail…
    history: async () => {
      const fileName = exportFileName()
      const { uri } = await Filesystem.writeFile({
        path: fileName,
        data: await call<string>(IPC.exportMarkdown),
        directory: Directory.Cache,
        encoding: Encoding.UTF8
      })
      await Share.share({ title: 'Career App history', files: [uri] })
      return { saved: true, fileName }
    },
    reveal: async () => {},
    // The same way, to whichever app the user picks — also how an attachment opens.
    note: async (fileName, kind, data) => {
      if (kind === 'pdf') throw new Error('PDF export is in the desktop app.')
      const text = kind === 'md' || kind === 'txt'
      const { uri } = await Filesystem.writeFile({
        path: fileName,
        data,
        directory: Directory.Cache,
        // Without an encoding, Filesystem takes the data as base64.
        ...(text ? { encoding: Encoding.UTF8 } : {})
      })
      await Share.share({ title: fileName, files: [uri] })
      return { saved: true, fileName }
    }
  },
  // Scheduled with Android, so it rings even with the app in the background.
  alarm: async (at, title, body) => {
    await LocalNotifications.cancel({ notifications: [{ id: FOCUS_ALARM_ID }] }).catch(() => {})
    if (at === null || at <= Date.now() || !(await allowNotifications())) return
    await LocalNotifications.schedule({
      notifications: [{ id: FOCUS_ALARM_ID, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }]
    })
  },
  reminder: {
    // Today's reminder as it would look, right now. Never generates.
    test: async (kind) => {
      if (!(await allowNotifications())) return { shown: false }
      if (kind === 'quiz') {
        const streak = lastStreak ?? (await data.questions.stats()).streak
        await LocalNotifications.schedule({
          notifications: [
            {
              id: QUIZ_IDS.test,
              ...quizNudge(streak, todayKey()),
              schedule: { at: new Date(Date.now() + 1000) },
              extra: { tab: QUICK_QUIZ }
            }
          ]
        })
        return { shown: true }
      }
      const view = lastView ?? (await data.daily.get())
      await LocalNotifications.schedule({
        notifications: [{ id: 999, ...textFor(view), schedule: { at: new Date(Date.now() + 1000) }, extra: { tab: 'daily' } }]
      })
      return { shown: true }
    }
  },
  on: {
    dailyChanged: () => () => {},
    // A tap on a reminder opens its tab: Daily, or a quiz (QUICK_QUIZ, handled in App).
    navigate: (callback) => {
      const handle = LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const tab = (action.notification.extra as { tab?: unknown } | undefined)?.tab
        if (typeof tab === 'string') callback(tab)
      })
      return () => void handle.then((listener) => listener.remove())
    }
  }
}
