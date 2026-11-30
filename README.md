# Career App

Windows desktop app, and the same app on the web, for tracking learning
interests and generating daily prompts to explore them. Both show the same data,
kept in your own free Cloudflare account — see [Web version](#web-version).
Scope and rules live in [CLAUDE.md](./CLAUDE.md) — read that first.

## Stack

| Concern       | Choice                        | Why |
|---------------|-------------------------------|-----|
| Shell         | Electron 44                   | Chosen for step 1 |
| Build         | electron-vite + Vite 7        | One config for main / preload / renderer, HMR in dev |
| UI            | React 19 + TypeScript         | |
| Components    | Chakra UI v3                  | |
| Colours       | CSS variables                 | Light/dark is a pure CSS swap — see below |
| State         | Zustand                       | One small store per feature |
| Storage       | JSON documents in a Cloudflare Durable Object | Flat lists, no database needed; one copy for every device |
| Cloud         | Cloudflare Workers + Access (free plan) | Never sleeps, keeps the Gemini key server-side, email-code login |
| Animation     | Motion for React              | See the Animations section |

## Running it

```bash
npm run dev
```

Other scripts:

- `npm run build` — bundle main, preload and renderer into `out/`
- `npm start` — run the built bundle without packaging
- `npm run typecheck` — `tsc --noEmit`, for the app and for the Worker
- `npm test` — the checks in `src/**/*.test.ts`, on Node's built-in test runner
- `npm run build:win` — produce the NSIS installer and a portable `.exe` in `dist/`
- `npm run build:web` — the browser build of the UI, into `dist-web/`
- `npm run dev:web` — build it and run the whole cloud locally (`wrangler dev`, http://127.0.0.1:8787; `.dev.vars` skips the Access check there)
- `npm run deploy` — build it and publish the Worker to Cloudflare

## How the pieces fit

```
src/
  shared/            imported everywhere
    types.ts, ipc.ts   types and channel names (IPC and the cloud API share them)
    progress.ts        streaks and done rates (pure)
    reminder.ts        when the daily reminder fires (pure)
  core/              the data logic, run in the cloud. No Electron, no filesystem.
    docs.ts          the storage seam: read/write one named JSON document
    ops.ts           every operation a client may call, by channel name
    interests.ts     interests: read, validate, write
    daily.ts         suggestions, done flags, notes, explanations
    questions.ts     quiz batches: seen topics, validation
    quizHistory.ts   every answer, and mistakes to review
    usage.ts         tokens per day and feature
    settings.ts      the shared settings: Gemini key, model, budget
    ai.ts            every Gemini call — the only file that sends the key
    markdown.ts      the history as Markdown
  worker/            Cloudflare Worker: serves the web UI, POST /api/<channel>,
                     checks the Access token, holds the data in a Durable Object
  main/              the desktop's Node side: everything that is this computer's
    index.ts         window creation, security flags, single-instance lock
    remote.ts        calls the cloud, with the Access service token
    ipc.ts           one named handler per operation; data ones go to the cloud
    cloud.ts         the cloud address, and the one-time upload of old files
    config.ts        config.json: reminder, tray, cloud address and token
    exportFile.ts    saves the Markdown export via a save dialog
    windowTheme.ts   caption-button colours, cached in window-theme.json
    background.ts    tray, hide-on-close, Start with Windows
    reminder.ts      the daily notification
    jsonFile.ts      atomic write, for the files that stay local
  preload/           contextBridge. The only surface the UI can reach.
  renderer/src/      React, for both clients. webApi.ts is the browser's stand-in
                     for the preload; the desktop renderer makes no network calls.
    theme/           theme.css (all colours), system.ts (Chakra -> CSS vars),
                     styles.ts (card and button presets), motion.ts
    store/           Zustand stores, the only callers of window.api
    components/      the Page frame, cards, rail, meter, forms
    lib/             hotkeys, history filter, quiz stats helpers
    tabs/            one file per tab, listed once in tabs/config.tsx
```

### The security boundary

`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. The renderer
gets exactly the functions listed in `src/preload/index.ts` and nothing else — no
`require`, no `ipcRenderer`, no arbitrary channel. The Gemini key is stored in
the cloud by `src/core/settings.ts`, used only by `src/core/ai.ts`, and never
sent to any client; only the generated text is. The cloud's API is the same
list of named operations (`src/core/ops.ts`), behind Cloudflare Access.

Main → renderer messages go the same way: the preload subscribes to two fixed
event channels (`on.dailyChanged`, `on.navigate`) and never hands the raw IPC
event over. The exposed `window.api` object is frozen, so page code can't swap
a function out either.

Anything a client sends is validated where it is stored — the cloud or main —
before it is written: model names (they go into the request URL), budgets,
reminder times, window colours, quiz answers, the cloud address (https only).

## Web version

The same React app runs in any browser, and the desktop app reads and writes the
same data, so both always show the same thing.

```
 browser ─┐                        Cloudflare Worker (src/worker), behind Cloudflare Access
          ├─ POST /api/<channel> ─► checks the Access token ─► Durable Object "UserData"
 desktop ─┘  (service token)       serves dist-web/ (the UI)     └─ src/core: the logic + Gemini
```

- **Why Cloudflare.** GitHub Pages is static only, so it can't hold data or keep
  the Gemini key secret. Firebase needs the paid Blaze plan for server code, and
  Supabase's free projects pause after a week idle. Cloudflare's free plan has
  100k requests/day, never sleeps, and includes Durable Objects (1 GB) and
  Access (free for up to 50 users).
- **One Durable Object holds everything**, each former JSON file as one
  document. All requests reach that one instance, so the write queues that kept
  the files consistent still serialise every writer.
- **Access is the login.** In a browser it asks for your email and sends a
  one-time code; the desktop uses a service token instead. The Worker also
  verifies the Access token itself (`src/worker/access.ts`), so a forgotten
  toggle can't expose the API: without `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`
  set it refuses every request.
- **"Today" follows the client's time zone.** The cloud runs on UTC, so each
  request sends `x-time-zone` and the day keys are computed in it.
- **Staying in sync.** Each window re-reads the Daily and Interests data
  whenever it regains focus, without a spinner.
- **What stays on the desktop:** the tray, the reminder (it asks the cloud for
  today's suggestion), Start with Windows, the save dialog, and the window
  colours. The browser hides those settings.

### One-time setup

1. `npx wrangler login`, then `npm run deploy`. It prints the address,
   `https://career-app.<your-subdomain>.workers.dev`.
2. Cloudflare dashboard → Workers → career-app → Settings → Domains & Routes →
   **Enable Cloudflare Access**. Allow your email address (the one-time PIN login
   is the default).
3. Zero Trust → Access → Applications → the new application: copy the
   **Application Audience (AUD) Tag**. Zero Trust → Settings → your team domain
   (`<team>.cloudflareaccess.com`). Put both in `wrangler.jsonc` → `vars`
   and `npm run deploy` again.
4. Zero Trust → Access → Service credentials → **Create service token**, then
   add a policy to the application with Action **Service Auth** that includes it.
5. Desktop app → Settings → Cloud: the address, the token's Client ID and
   Client Secret → Connect → **Upload to the cloud** (once; it brings your
   interests, history, quiz data and Gemini key along, and the cloud refuses if
   it already has data).

After that, open the address in any browser and sign in with the emailed code.
Optional: in the Worker's Settings → Builds, connect the GitHub repo so every
push to `main` deploys.

### Dropdowns

There are no native `<select>`s: their open list is a Windows-drawn popup that
CSS barely reaches (square, system-blue highlight). `components/Dropdown.tsx`
wraps Chakra's Select instead — same keyboard use, drawn in app tokens. Every
part sets its own colours, since Chakra's recipe ones ignore `data-theme`, and a
real `''` option (e.g. "All interests") travels under a sentinel key, because
the select reads `''` as nothing picked.

### Colours and dark mode

Every colour is a CSS variable in `src/renderer/src/theme/theme.css`, in two
blocks: `:root` (light) and `:root[data-theme='dark']`. Chakra's tokens in
`system.ts` are thin wrappers — `app.surface` is literally `var(--app-surface)` —
so components say `bg="app.surface"` and the value is resolved by CSS.

To restyle the app, edit `theme.css` only. To add a colour, add the variable to
both blocks and register it once in `system.ts`.

`useColorMode` (a small zustand store in `theme/useColorMode.ts`, changed from
Settings) resolves the `system` preference to a concrete value and stamps
`data-theme` on `<html>`, so the stylesheet only ever needs those two blocks. The
choice persists in `localStorage`.

**Chakra's own palette ignores `data-theme`.** Built-in styles that pull from
Chakra's colour palette rather than our tokens — a ghost Button's `_expanded`
state, the stock `Switch` — stay light in dark mode. So the collapsible toggles
are plain `chakra.button`s, the switches are the token-only `ToggleSwitch` /
`SwitchTrack`, and every Chakra focus ring reads `gray.focusRing`, which
`system.ts` points at `--app-accent`. Set colours from `app.*` tokens wherever
Chakra would otherwise choose.

### The look

The design is "Career App – Modernist v2" from Claude Design: Archivo, a
labelled rail, no header bar, and every tab as a page with its main content
first and the extra information in a side column (`components/Page.tsx`). In a
narrow window the side column drops under the main one, and below 1024px the
rail folds to its icons.

- **Archivo is bundled** through `@fontsource-variable/archivo`, imported in
  `main.tsx`. The CSP allows no remote fonts, and the app makes no network calls
  but Gemini's.
- `theme/styles.ts` holds the recurring pieces as style-prop objects — `card`,
  `kicker`, the four button looks and `field` — spread onto Chakra elements.
  They only name `app.*` tokens, so colour still lives in `theme.css` alone.
- The design is dark-only; light mode applies the same layout to the light
  palette. The streak's flame has its own warm `--app-streak`, so it reads as
  fire next to the blue accent.

### Data

The shared data lives in the cloud's Durable Object, one JSON document each,
serialised through a queue so two fast edits can't lose one:

| Document | Holds |
|---|---|
| `interests` | the interests list, each with an importance (1 Low, 2 Medium, 3 High; missing = Medium) |
| `daily` | every suggestion, with done, note and explanation, and the shuffle bag |
| `questions` | quiz topics and question hashes already shown |
| `quiz-history` | every quiz answer, and the mistakes to review |
| `usage` | Gemini tokens per day and feature |
| `settings` | Gemini key, model, budget |
| `geo-history` | GeoFind: per place, attempts, correct, the last answer and when |
| `brand-history` | Brand: the same, per question (`logo:audi`, `car:audi:1`) |

Each document carries a `version` so a shape change can migrate instead of
guessing. The desktop keeps only its own files in `%APPDATA%/career-app/`:

| File | Holds |
|---|---|
| `config.json` | reminder, tray, cloud address and service token — hand-editable |
| `window-theme.json` | the last caption-button colours |

The old data files stay there after the one-time upload, untouched, as a backup.

## Build order status

1. **Done** — shell, IPC bridge, storage, Interests tab (add / edit / delete).
2. **Done** — Daily Suggestion. Shuffle-bag picker, one Gemini call from the main
   process, cached per calendar day, plus no-key / no-interests / error states.
3. **Done** — Question Generator. Slovenian-curriculum quiz built to
   GEMINI_PROMPT_SPEC.md. Standalone: it shares nothing with the other two tabs
   beyond the API key, so it does not use the shuffle bag.
4. **Done** — Explanation tab. A step-by-step walkthrough of any daily
   suggestion, generated only when you press Explain on it.
5. **Done** — themed title bar, Settings page, keyboard shortcuts.
6. **Done** — Daily: reflection notes, progress & streaks, filter & search,
   export to Markdown.
7. **Done** — Quiz: review mistakes and per-subject stats.
8. **Done** — daily reminder, tray, Start with Windows.
9. **Done** — importance meter and filter on Interests, weighting the Daily picks;
   automatic retry of Gemini 5xx errors.
10. **Done** — the Modernist v2 restyle (see [The look](#the-look)): Interests
    grouped by importance with the shuffle-bag cycle beside them, a streak card,
    tickable explanation steps, a segmented quiz progress bar.
11. **Done** — the [web version](#web-version): the data moved to a Cloudflare
    Worker + Durable Object, the desktop became a client of it, and the same UI
    runs in any browser behind Cloudflare Access.
12. **Done** — the [Matura](#matura) tab: past poklicna matura tasks from Ric's
    papers, one at a time, self-scored, with listening and an essay menu.

## Daily Suggestion, how it works

`src/main/daily.ts` keeps two things in `%APPDATA%/career-app/daily.json`:

- `bag` — which interests have been drawn in the current cycle
- `entries` — every day's pick and suggestion, newest first, kept forever

The UI reads this as a feed: today's suggestion sits in a card at the top, and
every earlier one is a row in the "Earlier suggestions" list beneath it, its text
clamped to two lines until clicked. Progress, the streak, the reminder switch and
the export sit in the side column. While today is generating, the spinner
occupies only the top slot — the history below stays on screen.

The Interests tab groups interests by importance and shows, beside them, how far
the current cycle has got ("6 of 11 picks"). `DailyView.drawn` carries the bag's
ids for that; `cycleProgress()` in `shuffleBag.ts` counts them, with
`shuffleBag.test.ts` checking it against `drawFromBag`. Each row's "Last picked
26. sep. · 3 of 5 done" comes from the history the Daily tab already holds.

### File format v1 -> v6

v1 stored a single `today` object. v2 stored an `entries` array, one row per
date. v3 added `id` and `createdAt` per entry so a date can hold several. v4
added `done`. v5 added `explanation` (null until you press Explain). v6 added
`note` and `doneAt`; entries ticked before v6 get `doneAt` from the day they were
generated, the best guess there is.

`read()` normalises whatever it finds and the next write persists the current
version, so no past suggestion is lost. Legacy entries get a **derived** id (`legacy-<date>-<generatedAt>`)
rather than a random one — normalise() runs on every read, and a fresh uuid each
time would give the same entry a different identity on every call.

The pick is persisted *before* the AI call. That way a failed or offline call is
retried against the same topic tomorrow-proof, instead of burning a draw and
silently re-rolling the day. Once generated, the suggestion is cached for the
rest of the calendar day, so reopening the app never re-rolls it.

`src/shared/shuffleBag.ts` is the picker: pure, injectable `random`, prunes ids
for deleted interests, and never hands out the same item twice in a row while
anything else is left.

### Importance weights the picks

Each interest has an importance, set with the 3-bar meter on the Interests tab:
Low, Medium (the default) or High. It is also the interest's weight in the bag,
so per cycle a Low interest comes up once, Medium twice and High three times.
With everything at Medium the spread is the same as an unweighted bag.

Draws are like pulling tokens from a real bag. An interest owed three draws is
three times as likely to come out next, so a High one's turns spread through the
cycle instead of bunching at the end. The bag file format is unchanged: `drawn`
already listed ids in order, and the weight is just how many times an id may
appear before the cycle refills.

Checked with a seeded random over 10 cycles: exactly 3/2/1 per cycle, one of each
per cycle with no weights, deleted ids pruned.

### When Gemini fails

`callGemini` in `src/main/ai.ts` (shared by daily, explain and quiz) retries HTTP
500/502/503/504 twice, after 1 s and then 3 s. Those are nearly always "model
overloaded" and clear within seconds. It does not retry a bad key (400/403), a
missing model (404), the rate limit (429), being offline, or the 45 s timeout,
because those would fail the same way again.

If it still fails, the banner shows the status and Google's own words, e.g.
"(503: The model is overloaded. Please try again later)". Try again and Open
Settings sit directly under it; at the bottom of a long feed they went unseen.
Re-entering the API key only ever "fixed" a 5xx because saving a key retries today.

### Reroll

The shuffle icon on today's card draws a different interest and generates an
additional suggestion. The one you skipped is **kept** — it drops into the feed
below rather than being overwritten, so a day can hold several entries. The
previous pick stays marked as drawn in the bag, so rerolling moves forward
through the cycle instead of re-offering what you just skipped.

Because a date no longer identifies an entry, each one carries its own `id` and
a `createdAt` that drives the newest-first ordering. Entries from today show a
time instead of a date so they can be told apart.

If a reroll's API call fails it leaves a null entry; the feed keeps featuring
the last entry that actually has a suggestion, and the next reroll clears the
dead one out.

### Ticking suggestions off, and deleting them

Today's card has **Mark as done** and every history row a checkbox, both
persisted as `done` on the entry. History rows also get a delete button (with an
inline confirm); today's has the reroll instead, since rerolling is the way to
replace it.

`done` is the point of the whole feature: it is what tells the model which
suggestions you actually followed through on.

### Writes during an AI call

`daily.ts` never holds a read-modify-write open across a Gemini call, because a
call takes seconds and you can tick or delete cards meanwhile. Every AI-backed
operation (`generateDaily`, `rerollDaily`, `explainEntry`) is split into
*read → AI call → `mutate()`*. `mutate` is a write queue: it re-reads the file,
finds the entry by id and applies only its own change. Before this, saving the
AI result wrote back a stale copy of the file, which silently undid a tick made
while a reroll was generating. If the entry was deleted in the meantime, the
result is thrown away.

### One generation at a time

`generateDaily()` shares a call that is already in flight. The daily reminder can
fire while the Daily tab is loading; without this both would draw the same pick,
both would call the model, and the second answer would overwrite the first.
Checked with the real `daily.ts` and a counting fake `fetch`: two concurrent
calls, one model call.

### Why the model gets a history

`generateDailySuggestion(topic, prior)` is stateless: the API has no memory
between calls. Given only a topic it returns near-identical answers day after
day ("open pgAdmin and create a table", three days running), and every reroll
would be a reworded duplicate.

So `daily.ts` passes the last 5 suggestions **for that same interest**, each
tagged with its `done` flag, split into two labelled lists:

- **COMPLETED** — build on these and go a step further
- **NOT done** — try a different angle, these evidently didn't land

A reflection note goes in under its item, in either list, as `Their note: "…"`,
followed by "Take the user's notes into account." With no notes the prompt is
byte-for-byte what it was before.

Cost is negligible: a few hundred tokens on a once-a-day call, plus 20–80 for
any notes.

### Reflection notes

Ticking a suggestion off opens a one-line field under it: "How did it go?".
Enter saves, Esc or Skip closes. Skipping writes nothing. A saved note shows
under the suggestion after a NOTE label. The pencil (top right of today's card,
and among each history row's actions) adds or edits one, since a note on a
skipped suggestion ("too hard") is just as useful to the model. Unticking keeps
the note.

Main collapses whitespace and caps notes at 280 characters
(`MAX_REFLECTION_LENGTH`) — they go into the prompt. The editor sits outside the
card's faded "done" layer, so it doesn't look disabled right when it asks for
input.

### Progress & streaks

A Progress card in the Daily side column: "12/20 done", the share finished, the
best streak, and a square per day for the last 30 days (brighter the more was
finished, today ringed). **By interest** opens per-interest bars and the
most-skipped interest; whether it's open is remembered.

Under it, the streak card: a flame that burns once today counts, glows dimmer
while the streak still needs today, and is out with no streak.

`src/shared/progress.ts` computes it from the entries already on screen — no IPC,
no tokens. Two choices:

- **Streaks count days something was ticked off (`doneAt`),** not the days
  suggestions were made: finishing Tuesday's suggestion on Wednesday is
  Wednesday's work. The streak stays alive through today if yesterday counted.
- **Interests are grouped by id**, so renaming one doesn't split its history.

Checked against hand-computed values, across a month boundary.

### Filter & search

Above the history: a search box, an interest select, and All / Done / Open.
Search covers the suggestion, the topic and the note, ignoring case and
accents (`fold()` in `lib/historyFilter.ts`), so "sumniki" finds "Šumniki". Today's
card is never filtered. The filter waits for a 150 ms pause in typing, then the
list crossfades as a whole rather than playing a burst of row exits, and the
section heading counts what's shown ("3 of 7"). Hidden while the history has
fewer than two entries.

### Export to Markdown

**Export to Markdown** in the Daily side column, or Settings → Data, opens a
native save dialog and writes
the whole history: newest first, grouped by day, each with done state,
suggestion, note (as a quote) and explanation. `src/main/exportHistory.ts`.

- Plain text that happens to start a line with `#`, `>`, `- ` or `1.` is escaped
  so it doesn't turn into a heading or list. A digit can't be backslash-escaped
  in Markdown, so `1.` becomes `1\.`.
- "Show in folder" takes no path from the renderer: main remembers where it
  last wrote.

### The API key

Stored in `%APPDATA%/career-app/config.json` — never in the repo, never in the
packaged bundle. `src/main/config.ts` loads it and only `src/main/ai.ts` uses it.
The renderer can set a key (Settings, or the Daily tab's first-run panel) and ask
whether one exists (`settings:get` returns `hasApiKey`), but there is no IPC
route that returns the key itself.

## Explanation tab

Every daily suggestion, today's and each older one, has an Explain button
("Explain step by step" on today's card, a book icon on history rows). Pressing
it switches to the Explanation tab, which shows a numbered step-by-step
walkthrough of the task, with the suggestion and the key concepts you will meet
doing it in the side column. Nothing is generated until you press the button.

- **One call per suggestion**, about 600–800 tokens (607–801 measured). The call
  uses JSON output with a `responseSchema`: `steps` is an array of strings, and
  `concepts` is an array of `{ term, definition }`.
- **Cached on the entry** as `explanation`, so opening it again is instant and
  free. When a card's explanation is already cached, its button is drawn in
  the accent colour; when pressing it would spend tokens, the tooltip ends in
  "(uses AI)". **Regenerate**, under Key concepts, writes a new one.
- **Steps tick off.** Click a step to mark it done; a count and a bar sit above
  the list. Ticks live in localStorage, keyed by the suggestion and the
  explanation's `generatedAt`, so a regenerated explanation starts clean. They
  are a reading aid, so they stay out of `daily.json` and the export.
- **Finish** under the steps ticks the suggestion itself off, as on the Daily
  tab, so progress and the streak follow. It stays disabled until every
  step is ticked, and shows "Done" once the suggestion is.
- **One at a time.** The tab holds only which entry is open
  (`store/useExplainStore.ts`). The explanation itself lives on the entry in the
  Daily store, so there is one copy. Deleting the suggestion on the Daily tab
  takes its explanation with it, and the tab says so.
- Code: `generateExplanation()` in `src/main/ai.ts`, `explainEntry(id, force)`
  in `src/main/daily.ts`, and the IPC channel `daily:explain`. Switching tabs from Daily
  goes through `store/useNavStore.ts`.

### Code in explanations

The prompt asks for code, commands, paths, shortcuts and symbols in single
backticks, exactly as typed. `components/InlineCode.tsx` renders each matched
pair as monospace, and a stray backtick is left alone. The rule is that specific
because each looser version failed:

- "Plain text" alone made the model write "ampersand str" instead of `&str`.
- After that it doubled braces, writing a function body as `{{ … }}`, which is
  invalid Rust. Telling it "never escape quotes" made it drop the quotes
  instead, since JSON output has to escape them.
- The current rule gives one concrete example, `println!("{}", x);`, to be kept
  character for character. It produced 3 of 3 clean regenerations of a Rust
  entry.

Doubled braces are not collapsed after the fact: Vue and Jinja templates use
`{{ }}` legitimately.

The main process strips a leading "1.", "Step 2:" or "- " if the model adds one
anyway. A space after the marker is required, so "3-4 times" and "-O2" keep
their start.

Cards carry `data-entry-id`, which the CDP tests use to target one card.

## Question Generator

Built to `GEMINI_PROMPT_SPEC.md`. The spec is written client/server; here the
"server" half is the main process.

- `src/shared/curriculum.ts` — the fixed class and subject lists. The subject
  list differs between primary school and gimnazija, so changing the class
  clears a subject that doesn't exist at the new level.
  Computer science is **not** in the spec's list; it was added on request under
  its real curriculum name for each level — `Računalništvo` in primary school,
  `Informatika` in gimnazija. Keeping the level-correct name matters because the
  system prompt tells the model to follow the Slovenian syllabus for that
  subject and class.
- `src/main/ai.ts` — `generateQuizQuestions` sends the spec's system prompt
  verbatim, with `responseMimeType: application/json`, `temperature: 1.0` and
  the spec's `responseSchema`.
- `src/main/questions.ts` — validation, memory, retry.

### What is remembered

`%APPDATA%/career-app/questions.json` holds, per subject:

- `topics` — the newest 30 become `izogni_se`, so the model spreads across the
  syllabus instead of drilling one chapter
- `hashes` — of questions already shown, normalised per the spec (lowercase, no
  punctuation, no carons), so a reworded repeat is still caught

The spec's `seen_topics` table has a `user_id`; dropped, because this app is
single-user and local, so every row would hold the same value.

### Validation

Every rule from the spec's Validacija section is enforced in `validate()`. A
failing element is discarded silently and the call is repeated for the shortfall
(bounded to 3 attempts). An error only reaches the user if *nothing* usable came
back — a short batch is still shown. On top of the spec, a question carrying
escape debris (a literal `ž`, or a backslash before a non-ASCII letter) is
dropped too: it can't be typeset or read.

### Maths and formatting

The prompt asks for maths in LaTeX between `$…$` in the question, the answers
and the explanation (e.g. `$\frac{\sqrt{6}+\sqrt{2}}{4}$`), and allows
`**bold**` for emphasis.

- `components/RichText.tsx` typesets the maths with **KaTeX**. KaTeX is
  bundled, fonts included, so nothing is fetched.
- It understands `$…$` inline, and `$$…$$` or `\[…\]` on their own line. An
  answer written as bare LaTeX with no `$` (as older questions were) is
  typeset too.
- A text that is only a formula gets full-size fractions. A display formula
  wider than a phone scrolls sideways inside its card.
- Around the maths it renders `**bold**`, `*italic*` and `` `code` ``.
  Underscores stay literal, so English "___" gaps survive.
- The splitting is in `lib/richText.ts` (`richText.test.ts`). A formula KaTeX
  can't read shows as red source, not an error.

### Calculator and blackboard

The same tools as in Matura (see Matura → Računalo in tabla):

- **Calculator:** on Matematika questions, via **Računalo** next to Končaj kviz
  and on the board's toolbar.
- **Blackboard:** on every question, as a card under Ta krog. Each question
  gets its own board for the round.
- **Shared, but separate:** the calculator and the boards are shared with the
  Matura tab, but each tab only shows its own. Boards are scoped
  (`quiz:` / `matura:` in `useBoardStore`), so starting a quiz never clears the
  Matura boards. While either is open, the quiz's answer keys (1–4, A–D, Enter)
  stand back.

### Answers are shuffled locally

The model puts the correct answer first almost every time — measured at **29 of
30** across three subjects, which makes the quiz gameable by always picking A.
The spec doesn't cover this (its own example has `"pravilen":0`), so
`shuffleAnswers()` reorders the four options and follows the correct one to its
new index. Verified over 8000 shuffles: even distribution, correct answer still
correct.

### Random, and remembered settings

Both dropdowns carry a **Naključno** entry. `resolveSelection()` in
`curriculum.ts` turns a selection containing RANDOM into a concrete pair, and
the subject wins over the class: Sociologija is gimnazija-only and DKE is
primary-only, so with a fixed subject and a random class it draws only from
classes that actually teach it.

The store keeps the raw selection separately from the resolved `config`, so a
random pick draws a fresh subject each round rather than locking to whatever
came up first. The quiz screen shows the drawn subject and class, which is the
only way to know what you got.

The setup screen's selection is saved to localStorage on every change (see
`store/quizPrefs.ts`) and restored on launch — Electron persists localStorage
under userData, so it survives a restart, not just a reload.

### Prefetch, and why it is not eager

The spec asks for a prefetch. Doing it on every round costs more than it saves:
a batch is ~1540 tokens and the input half (670, of which 635 is the system
prompt) is fixed overhead, so a speculative fetch the user never reaches doubles
the price of a round.

So the first "Naslednji krog" is fetched **on demand** — a short wait — and only
once the user has actually continued does the app fetch ahead during play. A
batch that has been paid for is never discarded either: if it is still unused
when the user restarts with the same settings, it is consumed instead of buying
another.

A failed prefetch is swallowed; the next round is simply fetched on demand.

### Progress bar

`components/QuizProgress.tsx` — one segment per question: green or red once
answered, the accent for the question on screen, grey for those ahead. It
changes the moment an answer is given, not on "Naprej", so the click has
immediate feedback. The score screen shows the same row, with nothing current.

Beside the question, **Ta krog** counts right and wrong so far and gives the
subject's accuracy over every round, read again from `quiz-history.json` after
each answer (a local read, no AI). In a new round a **Ponovi napake** card
appears there too when the selection has open mistakes; it ends the round and
starts the review.

### Ending a round early

A quiet "Končaj kviz" sits in the quiz header, away from the primary
Naprej/Zaključi button. It scores only what was answered — the summary reads
"2 od 2", not "2 od 6" — because answers are given in order, so the answered
questions are always a prefix and trimming to that length keeps the answer
indices aligned. Ending before answering anything just returns to setup, since
there is no score worth showing. Any prefetched batch survives: it is already
paid for.

### seen_topics is committed only when a batch is shown

`generateQuestions` does not write to disk. The renderer calls
`questions.markSeen()` when a batch actually becomes the round on screen.

Without this, a prefetched batch the user never reached would permanently burn
its questions — marked as seen, never generated again — and its topics would
inflate `izogni_se` (~10 tokens per topic on every later call). An in-memory set
of issued hashes still stops a prefetch from duplicating the batch on screen;
it is dropped on restart, so genuinely unseen questions can come back.

### Token economics

Measured against `gemini-3.5-flash-lite`:

| | tokens |
|---|---|
| Quiz system prompt | 635 — 95% of a request's input |
| `izogni_se` at 30 topics | +291 |
| Daily system prompt | 109 |
| Daily avoid-list at 5 priors | +295 |

Input is fixed per call, so batch size dominates the per-question cost: 875 at
`stevilo=1`, 405 at 3, 308 at 5, 240 at 10. Hence the default of 10.

Implicit caching does not apply — two identical calls both billed the full 670
input tokens and `cachedContentTokenCount` never appears, because these requests
sit below Gemini's minimum for it. Do not assume the repeated system prompt is
free.

### Review mistakes (Ponovi napake)

Every answer is logged to `quiz-history.json` (`src/main/quizHistory.ts`). A wrong
one also stores the **whole question**, keyed by the same hash `questions.ts`
uses, so it can be asked again with no AI call at all.

- "Ponovi napake (N)" sits next to "Začni", counting mistakes for the chosen
  class and subject ("Naključno" counts all). Hidden when there are none.
- A review round takes the oldest mistakes first, up to the round size, with the
  answers reshuffled so a remembered position gives nothing away. Each carries
  its own subject and class, shown in the header.
- A mistake is cleared the first time it's answered correctly; a wrong answer
  again just counts another miss. The score screen says how many are left.
- Reviews skip prefetch and `markSeen`, and "Poskusi znova" after a failed
  review retries the review — it never quietly turns into an AI round.

Caps: 5,000 answers and 300 mistakes, oldest dropped first. Stats and reviews
read through the same queue as the writes, so a round's last answer is always
counted.

### Statistika

A card beside the setup: answers and share correct overall and a bar per
subject; click a subject for its classes, its three weakest topics (at least 3
answers each) and its open mistakes. Slovenian plurals are handled —
"3 odgovori", "5 odgovorov", "1 odprta", "2 odprti" — by the last two digits.

### Keyboard

`1–4` (number row or numpad) or `A–D` answer; `Enter` or `→` goes on once
answered. Only while the quiz is the tab on screen and a question is up — every
tab stays mounted, so the listener checks. Keys from a text field are ignored,
and so is Enter on a focused button, which the browser already clicks: handling
it too would skip a question.

### Exams (Preverjanja)

Below the quiz setup, a calendar of tests, oral exams and the matura
(`components/ExamCalendar.tsx`, `core/exams.ts`, one `exams` document): a
month grid with a dot on each exam day, the coming ones with a countdown
("čez 3 dni", orange within three days), and a form for date, subject,
optional class and what the exam covers. Click a day to see it; Dodaj adds one
on that day.

An exam that says what it covers aims the quiz: a round in its subject, until
the day of the exam, sends that description as `fokus`, and only then does
the prompt get its FOCUS_RULES block (`core/ai.ts`). The nearest such exam
wins (`focusExam` in `shared/exams.ts`). No exams, or none with a
description, and the request and prompt are byte for byte what they were
before exams existed — a test checks this. The setup shows the exam it would
practise for, with a switch to leave it out of one round; ▶ on an exam starts
a round for it; and Android's 5-question nudge practises for any exam in the
next seven days. A focused round doesn't pass `izogni_se` (the exam's topics
are the point); repeats are still caught by the question hashes.

### Angleščina

The spec's prompt asks for one fact per question, all in Slovenian. For English
that produced Slovenian trivia *about* English. `englishRules` in
`src/core/ai.ts` is appended to the system prompt for Angleščina only, and the
spec's prompt itself stays verbatim. It asks for use-of-English items in
English, with the explanation in Slovenian, at the class's CEFR level:
gimnazija goes from B1 in 1. letnik to B2 in 4. letnik (splošna matura), and
each letnik has its own grammar. The `tema` is a grammar or vocabulary
category, so `izogni_se` spreads questions across the syllabus.

## Matura

The fifth tab: real past **poklicna matura** tasks (Slovenščina, Matematika,
Angleščina, Računalništvo) from Ric's published papers, never AI-generated. You pick filters,
see one task at a time, reveal the official *navodila za ocenjevanje* and score
yourself. The data is about 3,200 tasks from 2004–2025 (Računalništvo has only been
published since 2020).

### Where the content comes from

The papers are © Državni izpitni center. They are downloaded once, on this PC,
into the gitignored `matura-data/`, and then live only in your own Cloudflare
account, behind Access. The app never contacts ric.si.

```bash
npm run matura:fetch
```

```bash
npm run matura:build
```

1. `scripts/matura/fetch.ts` scrapes the three subject pages and downloads each
   sitting's Slovenian pole, priloga and navodila to
   `matura-data/pdf/<subject>/<year>-<rok>/`. It is resumable.
2. `scripts/matura/build.ts` reads each PDF with pdf.js (text with positions),
   finds every task, and renders each region as a WebP crop (2×, blank answer
   space squeezed out). It writes `matura-data/out/catalog.json` and
   `matura-data/review.html`, a contact sheet with any warnings at the top.
   - Images are named by a hash, so a rerun renders only what changed.
   - Pass `mat`, `slo` or `ang` to rebuild one subject.
3. `npm run deploy` (and `dev:web`) copies `matura-data/out` into
   `dist-web/matura` via `scripts/matura/publish.ts`.

Tasks are shown as images, not text: maths formulas don't survive text
extraction, and a crop is faithful for every year. Text is used only to find
where each task starts and ends.

### Segmentation (`scripts/matura/segment.ts`)

Pure functions over pdf.js text items, unit-tested on synthetic pages
(`segment.test.ts`; no copyrighted text is committed).

| Subject | Paper | Answers |
|---|---|---|
| Matematika, Računalništvo | `N.` at the margin, restarting per part | `segmentNavodila`: the rubric table's first column |
| Slovenščina IP1 | the same, longest run of numbers (the reading text has numbered paragraphs) | the same, under `IZPITNA POLA 1` |
| Angleščina IP1/IP2 | `segmentNaloge`: "1. naloga", "Naloga 1:", "Del A" | the same, matched by pola, part and number; listening transcripts via `transcriptsOf` |
| Essays (Slovenščina IP2, Angleščina's last pola) | `segmentEssays`: "1. Vodena interpretacija", "A) Krajši pisni sestavek" | the same headings under the essay pola's section |

Papers vary a lot over 22 years, and the code handles each of these:

- pages that are rotated or printed sideways;
- 2004 fonts whose character codes are shifted by 29;
- numbers split into separate items, and the old watermark;
- answer tables printed side by side;
- symbol-font bullets (◆, private-use code points) that would cut a table row
  in half, so they're dropped as text.

Points come from the navodila, checked against the paper. Each subject's total
adds up for every sitting, and the build reports 0 warnings. To fix a bad cut,
use `scripts/matura/overrides.json`, keyed by task id:

- `skip`, `points` or `rubric` (the navodila's number for the task);
- `regions` and `solution` (page, top and bottom, in PDF units).

### In the app

- **Serving**: `matura:catalog` and `matura:image` are answered by the Worker
  from its static assets, after the Access check, as base64. That way the
  desktop and Android get them the same way as the web. `/matura/*` is never
  served directly.
- **History**: the `matura-history` document holds the last and best score and
  the number of attempts per task. "Ponastavi napredek", under the Napredek
  bars and in Settings → Matura, empties it (`matura:reset`) after asking. It
  can't be undone, and it applies on every device.
- **Picking** (`src/shared/matura.ts`, `pickTasks`) has three modes:
  - **Naključno**: tasks never attempted first, then the least recently
    attempted.
  - **Cela pola**: one sitting in exam order, with an optional countdown set to
    the real exam time.
  - **Ponovi zgrešene**: tasks last scored below full marks.
- **Listening** (Angleščina from 2024): there is no recording, so "Predvajaj
  posnetek" reads the official transcript aloud with the device's
  `speechSynthesis`. Where there is no voice (most Android WebViews), the
  transcript is offered as text. Otherwise it stays hidden until the solution is
  shown.
- **Pisni sestavki**: a menu below the setup lists the essay prompts per
  sitting. Each one is timed to its own writing time (Angleščina's A and B
  differ), "Pokaži merila" reveals the official criteria, and the score goes
  into the same history.

### Poskusna matura (mock exams)

Only when switched on before starting, and only for Cela pola. Writing: every
task of the sitting, in any order (numbered buttons in the side column), under
the real time limit (`mockLimit`: each pola's writing time once), with no
solutions, hints or Enter-to-reveal. Oddaj polo (confirmed) or the clock
running out hands it in; then each task is scored against the navodila as
usual. The result: points, %, time used, the three tasks that cost the most,
and a grade on the common school scale — 50, 63, 76 and 89 % for 2, 3, 4 and 5
(`mockGrade`). It says plainly that this is an estimate: the Državni izpitni
center sets the real thresholds per subject and sitting, and the final grade
combines every pola. Mocks are kept in `matura-mocks` and listed per subject
on the setup screen with the change since the last one; "reset progress"
clears them too.

### The tutor: hints and essay feedback

AI on request only, and each answer is paid for once (`core/tutor.ts`).

- **Namig** on a task, before its solution: three levels — a direction, a
  first step, most of the working — never the answer. Gemini gets the task's
  pages and its navodila as images. Cached per task and level in
  `matura-hints`. Not offered in a mock.
- **Essay feedback.** "Piši v zapiske" on an essay opens a note (the one
  already linked to it, or a new one starting with a `matura:` link back).
  In that note, ✨ sends the text, the task and its marking criteria to Gemini
  and shows points per criterion, strengths, what would earn more, comments
  on quoted sentences and a summary, in Slovenian. The same text is assessed
  once (`writing-feedback`, last 40). Between 200 and 20,000 characters.

The pages reach Gemini from the cloud: the Durable Object reads the papers
through the Worker's assets binding (`setAssets`), so they never pass through
a client. Both count as "Matura tutor" in the token meter.

### Računalo in tabla

Two tools for solving the task on screen instead of on paper. Both are built
for the phone and work on the desktop and the web too.

**Računalo** (Matematika and Računalništvo tasks, whose exams allow a pocket
calculator; the button sits next to Pokaži rešitev,
and on the board's toolbar):

- Duolingo Math's keypad: x■, √, ⁿ√, ← →, digits, brackets, × ÷ + −, ⌫, %, =.
  A power, root or bracket goes in as a box you fill. → or `)` steps out of it,
  and ⌫ never leaves half a structure behind. Holding ⌫ clears everything, and
  so does **C** at the display's top right (shown once there's something to
  clear).
- A click or tap in the display puts the cursor there: the left half of a
  character before it, the right half after it, empty space at the end. Each
  drawn piece carries its two gaps (`data-gap`), so this works inside boxes too
  (log₂(|8)). Like ← →, it reopens a calculation already worked out.
- **Znanstveno** adds inv, sin, cos, tan, DEG/RAD, ln, log, logₐ, π, e and n!.
  With inv, the functions turn into sin⁻¹ … and eˣ, 10ˣ. The mode and DEG/RAD
  are remembered.
- **logₐ** (log■) is a logarithm with any base. It works like ⁿ√: the base box
  first, then → or `)` into the argument, so log₃ 81 is log■ 3 ) 81. The base
  must be positive and not 1. A whole answer stays exactly whole (log₃ 81 = 4,
  not 4,000000000000001).
- Results use a decimal comma and 12 significant digits, so 0,1 + 0,2 = 0,3 and
  sin 180° = 0. A live result shows while typing. After =, an operator carries
  the answer on and a digit starts afresh. Impossible calculations say why
  (division by 0, an even root of a negative number, tan 90°…).
- On a phone it's a bottom sheet over the tab bar, and the page gets room to
  scroll the task clear of it. On a wide screen it's a card at the bottom right
  that also takes the keyboard (digits, `+ - * / ^ ( ) % !`, Enter, Backspace,
  ← →, Esc). While it's open, Enter and the digits don't reveal or score the
  task underneath.
- `src/shared/calc.ts` holds the expression model, the parser and the
  formatting, all tested in `calc.test.ts`. There's no `eval`.

**Tabla**, on every subject: a card under Ta krog with a preview of the task's
board. Tapping it opens the board fullscreen: endless and squared like a maths
notebook, every fifth line stronger.

- **S Pen / pen:** draws with pressure. Holding the side button erases. Once a
  pen has touched the board, fingers stop drawing, so a resting palm can't
  scribble.
- **Fingers:** one finger draws until a pen is used, then it pans. Two fingers
  pinch-zoom (25–600 %) and pan.
- **Mouse:** the left button draws and the middle one pans. Ctrl+wheel (and a
  trackpad pinch) zooms at the cursor, and the wheel pans.
- **Tools:** four chalk colours, an eraser, thin or thick lines, undo/redo
  (Ctrl+Z / Ctrl+Y, 100 steps), clear (undoable too), and the zoom % button
  fits the view to the drawing.
- Lines are sized at the zoom they're drawn at, so zooming in lets you write
  finer.
- **Per task, for the round:** each task has its own board, and a new round
  starts with clean ones. Nothing is saved to the cloud.
- The board's colours are in `theme.css` (`--app-board`, `--app-chalk-*`) and
  are the same in both themes. The geometry is in `lib/board.ts`
  (`board.test.ts`), the boards in `store/useBoardStore.ts`.

**Back** (Android's button, or the browser's) closes the topmost overlay, so the
calculator before the board: `lib/backButton.ts`, with an
`OnBackPressedCallback` in `MainActivity.java`. With nothing open, Back leaves
the app as before.

## Android

The same UI as an Android app (Capacitor, `android/`), a third client of the
cloud. `src/renderer/src/androidApi.ts` is its `window.api`: the browser's data
calls, sent to the cloud's full address with the Access service token, as the
desktop does. Native HTTP (`CapacitorHttp`) means no CORS; the connection, the
reminders and the widget's streak live in the app's private Preferences. The
Gemini key never reaches the phone.

- **Reminder:** local notifications set two weeks ahead each time the app loads
  today's suggestion — today's with the real text, the rest "your suggestion is
  waiting". Android doesn't guarantee exact timing; it may be a few minutes late.
- **Quiz nudges:** Settings → Quiz reminder (off by default, 19:00), Duolingo-style.
  A quiz day is a local day with at least 5 answers, and the streak counts them in
  a row. It's worked out in the cloud and returned with the quiz stats
  (`QuizStats.streak`, rules in `src/shared/quizReminders.ts`). Each time the phone
  reads the stats (after every answer, and on every visit) it resets the nudges:
  - none on a day that's already done;
  - a 21:00 last call while a streak is about to break;
  - after five idle days, one "taking a break" message, then nothing until the
    next quiz.

  Tapping one opens the Quiz tab on a 5-question round with the last setup.
  Notification ids are 100–199; Daily's reminders keep 1–14.
- **Streak widget:** "Quiz streak" in the launcher's widget list shows a flame
  and the day count. The flame is blue-to-pink once today's quiz is done and grey
  until then, and the count drops to 0 once the streak breaks.
  `StreakWidget.java` reads the streak the app saves in Preferences
  (`widgetStreak`), `WidgetPlugin.java` lets the app redraw it, and Android's
  half-hourly update catches midnight. Tapping it opens the app.
- **Export:** the Markdown file goes to the share sheet (Drive, Files, mail).
- **Phone layout:** below 768px the rail is a bottom tab bar (this also applies
  to the website on a phone).

Build and install (phone plugged in, USB debugging on):

```bash
npm run build:android
npm run install:android
```

The APK is signed with `%APPDATA%\career-app-android\release.jks` (password in
`keystore.properties` beside it) — keep both backed up: an update must be signed
with the same key, or Android refuses it. Then Settings → Cloud on the phone:
address + service token, as on the desktop.

## Notes

A notes workspace (`tabs/NotesTab.tsx`, `components/notes/`), not a `Page`: it
fills the window edge to edge. The list is on the left (search ignores case and
accents, pinned notes first, then the latest edit; each row shows its checklist
and file counts), the open note fills the rest, and on wide windows a column
beside it shows checklist progress, the outline and the note's files. No AI
call anywhere.

**Editor.** Milkdown's Crepe (`MarkdownEditor.tsx`): WYSIWYG Markdown with a `/`
menu for blocks, a drag handle and + on every block, a toolbar on selection,
checklists, tables, code blocks, maths and image blocks. Its AI feature is off
(it would call out). The note is stored as Markdown; Crepe may tidy it as it
loads (`*` for bullets), and that tidying is not counted as an edit. Its colours
are mapped onto the app's in `theme.css`; titles and headings use the bundled
Newsreader serif. Spellcheck is off: notes mix Slovenian and English.

**Saving.** A note saves itself 0.8 s after typing stops, before another note
opens, and when the window loses focus. `Ctrl+S` saves at once. A new note is
stored on its first change, so an empty one leaves nothing behind. A note that
changed on another device is shown as soon as it arrives, unless there are
unsaved edits here. All notes share one Durable Object value (2 MB on the
SQLite backend; `core/notes.ts` refuses a save past ~1.9 MB with a message);
a note is capped at 100,000 characters.

**Attachments** (paperclip, a drop, or a pasted screenshot) are copies stored in
the cloud with the note, on every device, up to 25 MB each. They are kept apart
from the notes document, in chunks of 768 KiB (`note-file:<id>:<n>`, listed in
`note-attachments`): every chunk is one request, under a Durable Object value's
2 MB and quick for the free plan's Worker. 768 KiB is a multiple of 3, so the
base64 chunks join into one `data:` URL. In the Markdown an attachment is
`attachment:<id>/<name>`; an image is a Crepe image block. Images are fetched
through the API and shown as `data:` URLs (the CSP allows no `blob:` ones). On
the desktop an attachment opens from the temp folder, marked as downloaded from
the internet so Windows warns before running it; elsewhere it downloads or goes
to the share sheet. Removing one from a note is undoable; the file itself is
deleted with the note.

**PC files** (desktop only) are `file:///` links, opened in place. Files picked
with the screen button, or dropped on the "Link the file on this PC" target,
open at once: the preload turns the picked `File`s into paths
(`webUtils.getPathForFile`), and main remembers them in `config.json` →
`linkedFiles`. A page can't make up such a `File`, so it can't add a path. Any
other `file:` link — added on another PC, or typed — gets a native "Open …?"
dialog first, before the path is even touched (a `\server` path would reach
out). Right-click a file for Open / Show in Explorer / Copy path / Remove.

Milkdown blanks any link `href` that isn't http, mailto and the like when it
draws a link, so the link schema is extended (`MarkdownEditor.tsx`) to keep the
address in `data-href` and read it back on paste.

**Export** (`lib/noteExport.ts`): Markdown (attachments become plain file
names), plain text, Word (.docx, built with `docx` from the editor's own
Markdown tree: headings, lists, ☐/☑, tables, links, images) and PDF on the
desktop (the renderer writes HTML, main prints it in a hidden window with
scripts off, A4 with page numbers). Exported files are paper, so their few
colours live in the export module, not in `theme.css`.

**Expand** (`Ctrl+E`, `Esc` to leave) hides the rail and the list. Other keys:
`Ctrl+N` new note, `Ctrl+F` search. On a phone the list and the note take turns,
an open note hides the tab bar, and Back returns to the list.

### Save to notes, and links back

"Shrani v zapiske" / "Save to notes" on an answered quiz question, an
explanation and a Matura task appends to the Inbox note (made on first use) or
one of the five latest notes (`notes:append`, done in the cloud so it can't
race an open editor). A Matura task is saved as a `matura:<id>` link, never a
copy of the paper; in a note it's an orange chip that opens the task.

Links end where they end: typing after a link is plain text (`inclusive:
false` on the link mark), so writing after the link in an essay note doesn't
grow the link.

### The phone's tab bar

Eight tabs plus Settings were too many icons for a phone's bottom bar. It shows
Daily, Quiz, Matura and Notes, and a **More** button that opens a small menu
with the tabs marked `inMore` in `tabs/config.tsx` (Interests, Explanation, GeoFind,
Brand), then Settings. More is highlighted while one of those is open, and Back closes
the menu. The desktop rail is unchanged.

## GeoFind

Learn where places are. Pick **Vasi** (Slovenian villages), **Mesta** (cities
and towns) or **Države** (the world's countries), 5, 10 or 20 of them, and
**Naključno** or **Ponovi zgrešene**. Each turn names a place; find it on the
map and click its dot (a country: anywhere in it). Wrong: the map glides to
show both, with the distance in km. **Skrij imena**, set before the round,
draws every name as "• • •" so it tests memory, not reading; the two names
involved are revealed after each answer. **Pokrajine** (Slovenian maps only)
draws the traditional regions faintly under everything: dashed borders and
spaced capitals in `--app-map-region`, a hint you can read past. A round shows
only the dots it asks for, plus towns and cities as landmarks: a Mesta round
has no village dots at any zoom. **Končaj** ends a round early: the result
counts the places answered so far (with none, it's back to the setup). No AI
anywhere.

Picking: places never asked come first, shuffled, then the least recently
asked; "Ponovi zgrešene" takes the ones last answered wrong, oldest first
(`shared/geo.ts`). Answers go to the `geo-history` document through
`geo:history`, `geo:record` and `geo:reset`.

### The map

One `<canvas>` (`components/geo/GeoMap.tsx`), drawn imperatively: thousands of
dots as React elements would crawl. Web Mercator into a ~1000-unit frame, then
a pan/zoom view (`lib/geoMap.ts`, tested). Drag pans, the wheel or a trackpad
pinch zooms at the cursor, two fingers pinch on a phone, and +/−/fit buttons.
Labels are drawn in screen space at a constant size, with level of detail
(cities always, towns from 1×, villages from 4.5× in a village round) and a collision grid so
they never overlap. Colours are the `--app-map-*` variables in `theme.css`.
Country names are the browser's own Slovenian ones (`Intl.DisplayNames`).

### Map data

Built once on the PC, committed, loaded by dynamic import when the tab first
opens (its own chunk). The app makes no map requests at all.

```bash
npm run geo:build
```

`scripts/geo/build.ts` downloads into a temp cache and writes
`src/renderer/src/geo/slovenia.json` and `world.json` (~0.7 and ~0.55 MB):

| Layer | Source |
|---|---|
| Cities, towns, villages (`place=city/town/village`), main rivers, lakes | © OpenStreetMap contributors, via Overpass (ODbL) |
| Slovenia's outline, 212 municipalities, the neighbouring countries | geoBoundaries (CC BY 4.0) |
| World countries | Natural Earth 50m admin 0 (public domain) |

Shapes are simplified (Douglas–Peucker, `scripts/geo/shapes.ts`, tested) and
coordinates rounded. Overpass is often busy: the script tries three mirrors,
three rounds a minute apart. Each village gets its municipality, shown as a
hint when two places share a name. The credits are on the map itself.

The regions (Gorenjska, Primorska, Notranjska, Osrednja Slovenija, Dolenjska,
Bela krajina, Štajerska, Koroška, Prekmurje) are whole municipalities, listed
in `REGIONS` in `build.ts` in geoBoundaries' own spelling (it lost č, š and
ž); every one not listed is Štajerska's. Traditional borders cut through a few
municipalities, so the lines are approximate. They are the edges two regions'
municipalities share, joined into lines before simplifying
(`borderLines`, `shapes.ts`, tested), so they meet exactly.

## Brand

Recognise brands. Pick the category (**Avtomobili** for now), the question —
**Logo** (a logo) or **Avto** (a photo of one of its cars) — 5, 10 or 20 of
them, and **Naključno** or **Ponovi zgrešene**. Each turn shows the image and
four brand names; click one or press `1`–`4`, then **Naprej** or `Enter`.
**Končaj** ends a round early, counting the questions answered.
After each answer the right name, the car's model and the image's credit
appear (the credit only then: a logo's author is often the brand itself). No
AI anywhere.

Rounds are picked exactly like GeoFind's, with the same `pickTargets`
(`shared/geo.ts`); the three wrong names are drawn at random from the other
brands (`shared/brand.ts`). Answers go to the `brand-history` document through
`brand:history`, `brand:record` and `brand:reset`, keyed `logo:<brand>` and
`car:<brand>:<n>`.

### Images

Built once on the PC, committed, never fetched by the app: CLAUDE.md allows it
only its own cloud, so it can't link to images elsewhere.

```bash
npm run brand:build
```

`scripts/brand/build.ts` reads the hand-made list `scripts/brand/cars.json`
(`{ id, name, logo: "File:….svg", photos: [{ file: "File:….jpg", model }] }`),
asks the Wikimedia Commons API for each file's licence, and keeps a file only
if Commons reports **public domain, CC0, CC BY or CC BY-SA**. It downloads
Commons' own thumbnail (SVGs come rasterised), fits it with `@napi-rs/canvas`
(logos into 256 px, photos into 640 px) and writes WebP to
`src/renderer/src/brand/cars/` plus `cars.json`, the list the app reads. It
prints the counts and every file it skipped, and why. Downloads are cached in
the temp folder (`career-app-brand`).

Brand logos are trademarks. The licence filter keeps only what Commons hosts
as free — mostly simple emblems and wordmarks, so some logos spell out the
answer, and detailed crests (Ferrari, Lamborghini, Porsche, Alfa Romeo) are
wordmarks or badge photos instead. A brand with nothing free is left out. The
set is ~6 MB: static assets of the Vite build, well inside the Workers free
plan (20,000 files, 25 MiB each), and the same on Android's APK.

The tab loads `cars.json` and the credits by dynamic import the first time it
opens; the image URLs are plain strings in the bundle, so an image is read only
when it is shown. Logos sit on the `--app-paper` tile, white in both themes,
so dark logos stay visible in dark mode.

### Attribution

`src/renderer/src/brand/attribution.json` lists every image: the file, its
Commons page, the author and the licence. The tab shows the line for the image
on screen after each answer. The CC BY-SA photos stay under that licence.

### Adding a category

Write `scripts/brand/<category>.json` in the same shape, add the category to
`BRAND_CATEGORIES` and `BRAND_CATEGORY_LABELS` in `shared/brand.ts`, and run
`npm run brand:build`. The category control shows it; nothing else changes.
For clothing the "Avto" question becomes a product photo, and those are rarely
free on Commons, so expect that question to be thin.

## Ptice in Rože

Common Slovenian birds (43) and flowers (44), a tab each: a photo and four
Slovene names, then the Latin name and the photo's credit. Count, Naključno /
Ponovi zgrešene, `1`–`4`, `Enter`, **Končaj** — all as in Brand, because they
*are* Brand: `ImageQuiz` in `tabs/BrandTab.tsx` takes the tab's categories,
questions and texts, and a choice only shows when there is more than one.
Each tab has its own round store (`useBirdStore`, `useFlowerStore` in
`store/useBrandStore.ts`) and its own progress document (`bird-history`,
`flower-history`), so forgetting one doesn't touch the others. All four quiz
tabs' documents are one factory in the cloud, `core/history.ts`.

**Samo znane** (a switch in the setup) cuts a round to the species anyone
should know, Slovenian or not: 18 birds (kos, taščica, vrabec, sraka, lastovka,
štorklja, labod, sova, vodomec…) and 17 flowers (zvonček, regrat, marjetica,
mak, sončnica, planika, sivka…). The three wrong options come from the same
short list. The lists are `BRAND_ESSENTIAL` in `shared/brand.ts`, by id;
progress is shared with the full set, as the question ids are the same.

The images are Brand categories `birds` and `flowers`. The lists,
`scripts/brand/birds.json` and `flowers.json`, were made from Wikidata: each
species' main image (P18) by its Latin name, and its Slovene label where that
is the proper name ("plavica" and "marjetica" are kept as people say them).
The Latin name rides in the `model` field. Build one category without
touching the others' files and credits:

```bash
npm run brand:build -- birds flowers
```

## Meso

The cuts of beef, pork and chicken. Pick the animal (**Govedo**, **Prašič**,
**Piščanec** or **Vse**), the question — **SLO → ANG** (a Slovene name, pick
the English), **ANG → SLO**, or **Na živali** (a cut lit on the animal, pick
its Slovene name) — 5, 10 or 20, and **Naključno** or **Ponovi zgrešene**.
The three wrong options are always cuts of the same animal. After each answer
the drawing lights the cut and both names show; `1`–`4` answer, `Enter` moves
on, **Končaj** ends early. No AI anywhere.

The 31 cuts (12 beef, 12 pork, 7 chicken) are in `src/shared/meat.ts`, with
the common names; butchers' names vary by region and shop, so add or rename
there. Each cut's `id` is also its shape in `components/meat/AnimalDiagram.tsx`:
a stylised butcher's chart, side on, head left, a polygon (or two: a shank is a
front and a hind leg) per cut on a 380 × 250 grid. Parts that aren't cuts are
drawn quieter. Answers go to the `meat-history` document through
`meat:history`, `meat:record` and `meat:reset`, keyed
`<question>:<animal>:<cut>`. Brand and Meso share one round store
(`store/roundStore.ts`).

## Focus timer

The **Focus** item in the rail (on a phone: More → Focus, and a floating pill
while one runs): a subject — the coming exams' first — and 25, 45 or 60
minutes. The time left shows in the rail. A finished session is logged in the
`focus` document; one stopped early logs the whole minutes it ran. The panel
shows today's minutes and the week's per subject, and offers a 5-minute break.

The running session is this device's (localStorage), so a restart picks it
up. Its end is checked by an interval in the store, not by what is on screen,
and the platform rings: a Windows notification timed in the main process
(`main/focusAlarm.ts`, not throttled like a hidden window), an Android local
notification, nothing in a browser.

## Window frame

The native title bar is hidden (`titleBarStyle: 'hidden'`), which drops its icon
and "Career App" text. Electron draws the three caption buttons over the right
end of an empty 34px strip above the page (`TITLE_BAR_HEIGHT` in
`windowTheme.ts`). That strip and the rail's empty space are the drag handles
(`-webkit-app-region: drag`): drag, double-click to maximise, snap.

The buttons follow the theme without main owning any colour: `useColorMode`
reads `--app-bg` and `--app-text-muted` from the page and sends them
(`frame:set-theme`). Main validates `#rrggbb`, recolours the overlay, and caches
the set in `window-theme.json`, so the next launch opens dark with no light
flash. The only hex in main is the first-run fallback.

Anything clickable added to the strip or the rail needs `WebkitAppRegion: 'no-drag'`.

## Settings

The gear at the bottom of the rail (`Ctrl+,`). It isn't in the tab list, but it
shows the same selected background. Each field saves on its own and is validated in
main; the page then shows the settings read back from disk.

- **Appearance**: Light / Dark / System.
- **Gemini**: API key (write-only), model (checked against
  `/^[a-z0-9][a-z0-9.-]{0,63}$/i` because it is interpolated into the request
  URL; a hand-edited bad one falls back to the default), daily token budget.
- **Daily suggestions**: a switch, shared by every device (`dailyEnabled` in the
  cloud's settings). Off, `generatable()` in `core/daily.ts` answers `off`, so
  no device generates or rerolls, the desktop and Android daily reminders stay
  quiet, and the Daily tab says so. The history stays.
- **Daily reminder**: see below.
- **Data**: export to Markdown.

`config.json` stays hand-editable: writes change only their own keys and keep
anything else in the file.

## Keyboard shortcuts

| Keys | Does |
|---|---|
| `Ctrl+1` … `Ctrl+8` | Interests, Daily, Explanation, Quiz, Matura, Notes, GeoFind, Brand (the rail shows each) |
| `Ctrl+S` / `Ctrl+N` / `Ctrl+F` / `Ctrl+E` | Notes: save now, new note, search, expanded view (`Esc` leaves it) |
| `Ctrl+,` | Settings |
| `1–4` / `A–D`, `Enter` / `→` | answer and continue, in the quiz |
| `1–4`, `Enter` | answer and continue, in Brand |

The Ctrl chords work from inside text fields, since they type nothing. They are
matched on `event.code`, so the digits work on any keyboard layout.

## Daily reminder, tray and Start with Windows

**The reminder** (`src/main/reminder.ts`) is a Windows notification at the time
set in Settings, with today's topic and suggestion; clicking it opens the Daily
tab. If today isn't generated yet it is generated then — the same single call
opening the app would make. Nothing is shown once today is ticked off.

When to fire is `shouldFire()` in `src/shared/reminder.ts`: fire when today's
moment falls between the previous 30-second check and this one, at most once a
day. So a launch after the time doesn't fire, waking from sleep past it fires
once, and moving the time earlier than now waits for tomorrow. 13 cases tested,
including a month boundary.

**The tray** (`src/main/background.ts`): with "Keep running in the tray" on,
closing the window hides it instead of quitting, and the tray menu has Open and
Quit. A second launch brings a hidden window back. Turning the tray off while
hidden shows the window, since there would be no way back to it.

**Start with Windows** registers the app with `--hidden`; with the tray on, a
sign-in launch waits there instead of opening a window. It's for the installed
build only — in dev it would register a bare `electron.exe`, so the switch is
disabled and main refuses the call. The portable build registers its real .exe
(`PORTABLE_EXECUTABLE_FILE`), not the temporary copy it runs from.

**A new day while open**: the Daily tab reloads when the window regains focus on
a new calendar day, or when the reminder has generated today's suggestion.

"Send a test notification" shows today's reminder immediately. It never
generates, so it never spends tokens, and it reports whether Windows showed it.
Notifications need the AppUserModelId set in `index.ts`. If one doesn't appear,
check Focus assist and the app's notification setting in Windows.

The tray and notification icon is `build/icon.ico`, shipped to
`resources/icon.ico` by electron-builder's `extraResources`.

## Animations

Motion for React (`motion`) throughout, tuned to be **purposeful**: each
animation explains a state change, and none runs longer than ~250 ms. No
celebration effects or count-ups.

`src/renderer/src/theme/motion.ts` holds every preset — springs, the `fadeUp`,
`crossfade`, `slideAcross`, `listItem` and `popIn` variants, and the `shake`,
`pop` and `tick` keyframes. It plays the role `theme.css` plays for colour:
retune the feel of the whole app in one file.

| Where | What moves |
|---|---|
| Tabs | The incoming panel fades up |
| Token panel | Scales out of the rail from its bottom-left corner, and back |
| Quiz screens | Setup, loading, play, score and error crossfade |
| Quiz questions | Old question leaves left, new one arrives from the right |
| Quiz answers | The right answer pops, a wrong pick shakes |
| Quiz reveal | Explanation and Naprej fade up; the score scales in |
| Daily | Today's card and the spinner crossfade; a tick pops the checkbox or the Done button |
| Notes | The note field fades up under a suggestion when it's ticked |
| Progress | By interest opens and closes by height; the chevron turns |
| Streak | The flame pops when today's tick lights it |
| History filter | A new filter crossfades the whole list |
| Lists | Rows slide in; a deleted row leaves and the rest close the gap |
| Confirms | Trash icon and "Delete? Yes/No" crossfade |

### Rules the code follows

- **Transform and opacity only.** List removal uses
  `<AnimatePresence mode="popLayout">` with `layout` on each row: the leaving
  row is lifted out of the flow and its siblings close the gap by transform,
  never by animating `height`. The list container must be `position: relative`.
  The one exception is the collapsible By interest panel: it animates `height`
  from 0 to `auto` in a 160 ms tween, because nothing else can reveal it
  without the content below jumping.
- **No entrance on launch.** `initial={false}` wherever content is already on
  screen at first paint.
- **Never mutate refs during render.** An earlier spring-driven quiz bar read a
  ref during render, and React's double-invoked render left it a step behind.
- **Motion on a wrapper, not the Chakra element.** Both want a `transition`
  prop; the wrapping `motion.div` avoids the clash. A wrapped element loses
  whatever stretching its old flex parent gave it — a `<button>` then shrinks to
  its text, which is how the quiz answers briefly lost their full width. Give it
  `w="full"`.

### Structural choices worth knowing

- **The progress segments and the "Vprašanje N od M" heading sit outside the
  sliding question body**, in `QuestionGeneratorTab`, so they hold still. The
  topic travels with its question.
- **Tab panels stay mounted.** The Daily tab generates on mount, so unmounting
  inactive tabs would re-trigger it. Only the entrance animates, since inactive
  panels are `display: none`. Verified: six tab switches, zero AI calls.
- **Editing an interest uses `popLayout`, not `wait`.** `wait` would delay the
  input by 160 ms and drop keystrokes typed straight after clicking the pencil.
- **Daily history rows carry their own rule** instead of a `Stack separator`,
  whose injected dividers would be orphaned while a row plays its exit.
- **The checkbox has its own `tick`** (scale 1.25): `pop`'s 4% bump moves a
  20px box by less than a pixel.

### Reduced motion

`<MotionConfig reducedMotion="user">` in `main.tsx` drops transform and layout
animation for users with reduced motion on, and keeps the opacity fades.

Motion reads the preference **when each component mounts**. Launch with reduced
motion on and everything is correct; flip the Windows setting while the app is
open and components already on screen keep animating transforms until the next
launch.

### A minimised window freezes transitions

Chromium produces no frames for a minimised window, so a transition in flight
pauses — and in `mode="wait"`, the next screen only mounts once the old one has
finished exiting. A quiz that finishes loading while minimised appears the
moment the window is restored. Nothing is lost: the store has already moved on.

To drive the app over CDP while it is hidden, launch it with
`--disable-backgrounding-occluded-windows --disable-renderer-backgrounding`
and keep the window occluded rather than minimised.

## App icon

`build/icon.ico` is the icon: a multi-size Windows icon (16, 24, 32, 48, 64,
128, 256). The bars on a transparent background, drawn from a 1080px export of
the artwork, except the 32x32, which is a hand-made bitmap kept as drawn. The
rail's `src/renderer/src/logo.png` is the same artwork at 447px.

`electron-builder.yml` stamps the `.ico` into the `.exe`, and
`src/main/index.ts` passes it to BrowserWindow in dev, where there is no
packaged `.exe` to take it from.

**It must be an .ico, not the PNG.** Electron accepts a PNG and Windows really
does set it — but as a single icon at the PNG's own size. With the 447x447 logo,
`WM_GETICON` returned a 447x447 icon, which Windows cannot use for the title bar
or taskbar, so it silently fell back to the `electron.exe` atom. With the .ico it
returns a proper 32x32.

`app.setAppUserModelId('com.jon.careerapp')` is set on Windows to match the
electron-builder appId, so the taskbar treats the app as itself rather than as
whatever binary launched it.

### Regenerating it

The `.ico` is generated, so it does not follow edits to the artwork on its own.
electron-builder produces one from a >=256px PNG: point `win.icon` at the PNG,
run a build, and copy `dist/.icon-ico/icon.ico` back to `build/icon.ico`.
electron-builder refuses an `.ico` without a 256x256 image, so a single-size
icon can't be dropped in as it is.

### Android

The phone's launcher icon comes from `assets/icon-only.png` (1000x1000, full
bleed). `android/app/src/main/res/mipmap-*/` holds it at each density:
`ic_launcher_foreground` full size (the adaptive icon's 16.7% inset makes it fill
the visible 72dp), `ic_launcher` with a 1/24 margin, `ic_launcher_round` clipped
to a circle. The `drawable*/splash.png` launch screens are the icon, centred at
28% of the short side on `#0E1014`. All of them are generated: redraw them from
the PNG with `@napi-rs/canvas` (already a dev dependency) when it changes.

### Dev still shows the Electron icon in the taskbar

Expected, and only in dev. The running binary is `node_modules/electron/dist/electron.exe`,
and the Windows taskbar keys its button to that executable. The packaged app has
the icon embedded in its own `.exe` — verified by extracting it back out — so
installs, shortcuts and Explorer all show the logo.

## Token usage meter

The rail shows Gemini tokens spent today, above Settings. Clicking it
opens a small panel with the input/output split and a per-feature breakdown.

Numbers come from the `usageMetadata` block Gemini returns on every response —
what Google actually counted, not an estimate. `src/main/usage.ts` records each
call into `%APPDATA%/career-app/usage.json`, keyed by local calendar day and
tagged by feature, keeping the last 60 days. Writes are queued so two calls
finishing together can't lose one, and a failure to record never breaks the
feature the user was actually using.

### Why there is no percentage by default

Google exposes no per-key quota endpoint, so there is nothing to show a
percentage *of*. Rather than invent a ceiling, the meter shows the raw count and
draws no bar. Set a self-chosen ceiling in **Settings → Daily token budget** (or
`"dailyTokenBudget": 50000` in config.json) to get one; the meter's panel links
there.

With a budget the bar fills, and turns red once it is passed. This is your own
budget, not a limit Google enforces.

## Testing

Changes are checked in a sandbox, never against real data: the built app is
launched with `--user-data-dir` pointing at a scratch folder and
`--remote-debugging-port`, and driven over CDP. Keep that window occluded or
off-screen, not minimised (see above).

The cloud is checked with `npm run dev:web` (add `--persist-to <scratch dir>`
to `wrangler dev` for a clean store): the browser at http://127.0.0.1:8787, and
a scratch desktop profile connected to the same address in Settings → Cloud.
`npm test` runs `src/core/ops.test.ts` (every operation on in-memory storage
with a fake Gemini) and `src/worker/access.test.ts` (the Access token check);
`scripts/test-hooks.mjs` lets Node resolve the app's `@shared/*` imports.

- **No tokens for UI states.** The preload API is frozen, so it can't be stubbed.
  Tests find the zustand stores through a CDP heap query
  (`Runtime.queryObjects` on `Object.prototype`, filtered by
  `getState`/`setState`/`subscribe`) and put, say, a quiz with canned questions
  on screen.
- **Pure logic** — `computeProgress`, `shouldFire`, `buildMarkdown`,
  `buildDailyPrompt` — is bundled with esbuild (electron aliased to a stub) and
  run against hand-computed cases.
- **Native bits** — the title bar hit-test, the save dialog, close-to-tray — are
  driven with Win32 window messages, which touch nothing else on screen.
