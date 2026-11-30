# Career App — Project Brief

Read this before writing any code. It's the current, agreed scope, drop it in the
project root as `CLAUDE.md` so it's loaded automatically.

## What this is

A Windows desktop app, the same app on the web, and an Android app
(Capacitor, `android/`), built in React, for
tracking learning interests and generating daily prompts to explore them. Both
read and write one copy of the data in the user's own Cloudflare account. Eleven tabs plus a Settings page
(the gear at the bottom of the rail; on a phone, Interests, Explanation,
GeoFind, Brand, Meso, Ptice, Rože and Settings sit behind the bottom bar's More button).

## The tabs

1. **Interests** — flat list. Add, edit, delete an interest, and rate its
   importance (Low / Medium / High, filterable). Importance also weights the
   Daily picks. That's it. No click-to-expand, no generated roadmap, no AI call
   on this tab. Its only job is to hold data the Daily tab reads from.

2. **Daily Suggestion** — on launch, picks one interest for the day (non-repeating
   random selection, "shuffle bag" style so nothing repeats until the full list
   has cycled) and calls the AI API to generate one small thing to read, watch,
   or try today about that interest. Result is cached per day so reopening the
   app doesn't re-roll it. Also: reroll, tick off (with an optional one-line
   reflection note the model sees next time), delete, progress & streaks,
   filter & search, export to Markdown, and an optional daily reminder.

3. **Explanation** — a step-by-step walkthrough plus key concepts for one daily
   suggestion, generated only when the user presses Explain on it, and cached.

4. **Question Generator** — an AI-generated Slovenian-curriculum quiz, per
   GEMINI_PROMPT_SPEC.md (see the build order note below). Also: review past
   mistakes (no AI call) and accuracy stats per subject. Maths in questions is
   LaTeX, typeset with bundled KaTeX; Matematika questions get the Matura
   calculator, and every question a blackboard under Ta krog. On Android, a
   Duolingo-style daily nudge to do a 5-question quiz, with a quiz streak and a
   home-screen streak widget. Below the setup, an exam calendar (date,
   subject, what it covers) with countdowns: an exam with a description aims
   that subject's questions at it until the day; with none, the quiz is
   exactly as before.

5. **Matura** — real past poklicna matura tasks (Slovenščina, Matematika,
   Angleščina, Računalništvo) cut from Ric's papers by `scripts/matura`, never AI. One task at
   a time, reveal the official navodila, self-score. Includes listening (from
   the transcript), an essay menu, a Duolingo-style calculator with a
   scientific mode on Matematika and Računalništvo tasks, and a squared blackboard per task (S Pen,
   pinch-zoom) under the Ta krog card. A mock exam (poskusna matura) when
   switched on before a Cela pola: no solutions until handed in, then a
   grade estimate. Hints and essay feedback are AI on request, cached in the
   cloud — the tasks themselves never are. The papers are © Državni izpitni center:
   they stay in the gitignored `matura-data/` and the user's own cloud, and
   are never committed. See README.md → Matura.

6. **Notes** — a Markdown notes workspace (Milkdown Crepe): checklists,
   headings, tables, code, search, pins, autosave, an expanded view. Files can
   be attached (stored in the cloud in chunks) or, on the desktop, linked from
   the PC and opened in place. Export to Markdown, text, Word and (desktop)
   PDF. "Save to notes" from the quiz, explanations and Matura appends to an
   Inbox note. The only AI call is feedback on a Matura essay written in a
   note. It fills the window instead of using `Page`. See README.md → Notes.

7. **GeoFind** — a map game: given a Slovenian village or town, or a world
   country, find it on a pannable, zoomable canvas map and click its dot.
   "Skrij imena" swaps every name on the map for "• • •"; "Pokrajine" draws
   the traditional regions faintly. Progress per place
   in the `geo-history` document. No AI call. The map data is bundled open
   data (OpenStreetMap, geoBoundaries, Natural Earth) built once by
   `npm run geo:build` (`scripts/geo`) into `src/renderer/src/geo/*.json` and
   committed; the app never fetches map data. Fills the window like Notes.
   See README.md → GeoFind.

8. **Brand** — a recognition quiz: one logo ("Logo") or one car photo
   ("Avto") and four brand names to pick from; 1–4 answer, Enter moves on.
   v1 has one category, Avtomobili (60 brands); clothing is meant to be one
   more data file. Progress per question in the `brand-history` document.
   No AI call. The images are freely licensed Wikimedia Commons files, built
   once by `npm run brand:build` (`scripts/brand`) into WebP in
   `src/renderer/src/brand/` with `attribution.json`, and committed; the app
   never fetches an image. See README.md → Brand.

9. **Meso** — the cuts of beef, pork and chicken: a Slovene name to put in
   English, the reverse, or a cut lit on the animal to name; four options.
   After each answer a butcher's-chart drawing of the animal shows where the
   cut is. The cuts are in `src/shared/meat.ts`, the drawings (SVG shapes per
   cut) in `components/meat/AnimalDiagram.tsx`. Progress per question in the
   `meat-history` document. No AI call. See README.md → Meso.

10. **Ptice** and 11. **Rože** — Brand's photo question on common Slovenian
   birds (43) and flowers (44): a photo, four Slovene names, the Latin name
   after answering. Same component as Brand (`ImageQuiz` in `BrandTab.tsx`),
   images built the same way (`scripts/brand/birds.json`, `flowers.json`),
   progress in `bird-history` and `flower-history`. No shortcut: Ctrl+1–9 are
   taken. See README.md → Ptice in Rože.

A **Focus** timer in the rail logs study minutes per subject.

## Explicitly out of scope (don't build this)

We scrapped the original idea of clicking an interest to auto-generate a
breakdown/subtree of steps to complete it. The Interests tab is dumb storage,
nothing more. If you find yourself building a tree UI or a "generate subtasks"
prompt for the Interests tab, stop, that's not part of this app anymore.

## Hard constraints

- Network calls go to two places only: the app's own cloud (the Cloudflare
  Worker in `src/worker`, decided 2026-09-29 so desktop and web stay in sync)
  and, from the cloud, the AI API. Nothing else: no update checks, analytics or
  third-party fetching.
- The AI API key must never reach a client — not the renderer, not the desktop.
  All AI calls happen in the cloud (`src/core/ai.ts`) and are exposed as named
  operations (`src/core/ops.ts`), e.g. `daily:generate`.
- The cloud is behind Cloudflare Access, and the Worker verifies the Access
  token itself (`src/worker/access.ts`). Never add an API route that skips it.
- The provider has since been decided — see "AI provider — decided" below.

## Stack — decided, don't re-open

Picked 2026-09-02. These are settled, build against them. README.md has the
file-by-file layout.

- **Desktop shell**: Electron, with electron-vite for the build and
  electron-builder for packaging.
- **UI**: React + TypeScript. Chakra UI v3 for components.
- **State manager**: Zustand, one small store per feature in
  `src/renderer/src/store/`. `useInterestsStore.ts` is still the only caller of
  `window.api.interests`.
- **Storage**: one JSON document per former file (interests, daily, questions,
  quiz-history, usage, settings, matura-history, notes, note-attachments,
  plus attachment chunks, exams, matura-mocks, matura-hints, writing-feedback,
  focus, geo-history, brand-history, meat-history, bird-history, flower-history) in a single Cloudflare Durable Object, owned
  by `src/core` through the `Docs` seam in `core/docs.ts`. Deliberately not a
  relational schema — they're flat lists, don't over-engineer it. The desktop
  keeps only its own `config.json` and `window-theme.json` in
  `%APPDATA%/career-app/`.
- **Cloud**: Cloudflare Workers free plan — Worker + Durable Object + Access.
  README.md → Web version has the setup.
- **Styling**: every colour is a CSS variable in
  `src/renderer/src/theme/theme.css`, in two blocks — `:root` for light and
  `:root[data-theme='dark']` for dark. Chakra's tokens in `theme/system.ts` are
  thin wrappers over those variables, so `app.surface` *is* `var(--app-surface)`.
  To restyle, edit theme.css; don't hardcode colours in components. The window's
  caption buttons read their colours from these variables too. Watch for Chakra
  styles that use its own palette (e.g. a Button's `_expanded`, the stock
  Switch): they ignore `data-theme` and stay light in dark mode. The look is
  Claude Design's "Career App – Modernist v2" (Archivo, bundled locally): every
  tab renders inside `components/Page.tsx`, and the card and button presets are
  in `theme/styles.ts`.

## AI provider — decided

Google Gemini, picked 2026-09-02.

- Endpoint: `generativelanguage.googleapis.com/v1beta`, `generateContent`.
- Model: `gemini-3.5-flash-lite` (~1s, no thinking overhead). Override it by
  setting the model in Settings. Note `gemini-2.5-flash` is closed to new keys.
- The key lives in the cloud's `settings` document (or a `GEMINI_API_KEY` Worker
  secret) — outside the repo and every bundle. Never hardcode it in source.
- The key is read by `src/core/settings.ts` and used only in `src/core/ai.ts`.
  It must never leave the cloud: `settings:get` returns
  `hasApiKey: boolean`, never the key itself. It can be set from the Settings
  page, which is write-only.

## Suggested build order

Don't build all three tabs in parallel. Get one fully working end to end before
starting the next:

1. Desktop shell + IPC bridge + storage layer (CRUD on interests) + the
   Interests tab UI. Ship this as a working .exe to yourself first.
2. Daily Suggestion tab: shuffle-bag picker + the one AI call + caching
   today's pick + error/offline state.
3. Question Generator tab: BUILT, but not as originally sketched. It is an
   AI-generated Slovenian-curriculum quiz per GEMINI_PROMPT_SPEC.md, not a
   static JSON bank, and it is standalone — it shares nothing with the other
   tabs, so it does not use the shuffle bag. See README.md.
4. Since then, all BUILT: the Explanation tab; a themed title bar; the Settings
   page; keyboard shortcuts; reflection notes, progress & streaks, history
   filter/search and Markdown export on Daily; quiz mistake review and stats;
   the daily reminder with tray and Start with Windows; the web version with
   cloud sync; the Matura tab. README.md has a section for each.

## Full learning roadmap

The detailed technology-by-technology roadmap (packaging, IPC, data modeling,
prompt design, styling, secrets handling, etc.) lives in TickTick under
**📈 Career App**, organized as parent tasks per category with the specifics
as subtasks. Check there for the "why" behind each tech choice above.
