# Plan: the study update

Status: phases 2–5 built 2026-10-13, as changed below; phase 1 not started.
Builds on the `notes-workspace` branch.

Changes made while building:
- Phase 2 became an exam calendar in the Quiz tab (date, subject, what it
  covers). An exam with a description aims that subject's quiz questions at
  it; without one the quiz is exactly as before. No Today screen, no Matura
  tagging, no Daily weighting.
- Phase 3: a mock only when switched on before starting; graded on the 50/63/
  76/89 % scale as an estimate.
- Phase 5: the focus timer lives in the rail (More on a phone), not on Today.

The app has good study tools that don't talk to each other: quiz mistakes,
Matura scores, notes and the daily pick each live in their own tab, and
nothing decides what to study today or brings back what is about to be
forgotten. This update links them up around the two habits with the best
evidence behind them: **spaced retrieval** and **studying towards a date**.

Out of scope: offline use on the phone.

## Ground rules (from CLAUDE.md, unchanged)

- AI calls only in the cloud (`src/core/ai.ts`), exposed as named ops; the key
  never reaches a client. Every new route goes through `runOp` behind Access.
- Storage stays flat JSON documents in the Durable Object, through `Docs`.
- No new tab. The phone bar stays at Daily · Quiz · Matura · Notes · More.
  The Daily tab grows into **Today**, the one place that says what to do.
- Colours in `theme.css`; every tab but Notes renders inside `Page`.
- Each phase ships on its own and is usable before the next starts.

## Phase 1 — Review queue (spaced repetition)

**What.** One review session of about ten minutes a day, scheduled with FSRS
(the scheduler Anki added as an option in 2023). Cards come from three places:

| Source | A card is | Graded by |
| --- | --- | --- |
| Quiz | a question answered wrong (today's `mistakes`) | the answer: wrong = Again, right = Good |
| Matura | a task last scored below full marks (`isMissed`) | the self-score: <50 % Again, <100 % Hard, full Good |
| Notes | a `question :: answer` line in any note | the user, after revealing: Again / Hard / Good / Easy |

**Cloud.**
- `src/shared/fsrs.ts` — the scheduler, pure and tested. Use `ts-fsrs` (MIT,
  no dependencies) if it bundles cleanly in the Worker; otherwise the FSRS-5
  formulas are ~80 lines.
- `src/core/review.ts` — document `review`: `{ cards: Card[] }`, where
  `Card = { id, source, ref, due, stability, difficulty, reps, lapses, state, last }`.
  `ref` points back at the source (mistake hash, Matura task id, note id +
  line hash) so nothing is copied.
- Ops: `review:due` (today's cards, oldest due first, capped: 20 new a day),
  `review:grade(id, rating)`, `review:stats`.
- Feeding the queue: `quizHistory.recordAnswer` upserts a quiz card on a
  wrong answer; `matura.recordMatura` upserts or grades a Matura card;
  `notes.saveNote` re-parses `::` lines and adds, keeps or retires cards (a
  card keeps its schedule while its question text is unchanged). One-off
  migration: today's open quiz mistakes and missed Matura tasks become cards.
- Quiz's "Ponovi napake" becomes "review the due quiz cards". A right answer
  no longer deletes the mistake: the card graduates and comes back later.

**UI.** Today shows "12 to review · ~6 min" with a Start button. A session
mixes sources: a quiz card is the existing question card, a Matura card is the
task view (reveal + self-score), a note card is front/back. Notes: a `::` line
renders with a small card mark. A "Make cards" button in a note asks Gemini
(`notes:suggest-cards`) for `::` lines and inserts them for editing, so the
note stays the source of truth.

**Android.** The existing quiz nudge counts due cards instead ("12 cards due,
keep your 9-day streak"); the streak widget counts a finished review.

**Tests.** FSRS intervals against the reference values; the three feeders;
`::` parsing (not inside code blocks, escaped `\::` ignored); migration.

**Effort:** L. **Open:** daily cap on new cards (default 20?).

## Phase 2 — Exam countdown and "what next"

**What.** Exam dates per Matura subject, a weak-spot map, and a daily target
on Today.

- Settings → **Matura**: a date per subject (shared, in the `settings`
  document). Today shows "Matematika in 47 days".
- Weak-spot map per subject: quiz accuracy per topic (already in
  `getQuizStats().weakTopics`) plus Matura scores per sitting and per pola.
- Today's target, made without AI: the due reviews, then "3 Matematika tasks
  in Matura" for the weakest subject, weighted by how close its exam is. The
  button opens the Matura tab with that subject and "missed first" set.
- The Daily suggestion can draw a Matura subject as if it were an interest,
  more often as the exam nears (a weight in the shuffle bag, so nothing else
  changes).

**Gap.** Matura tasks have no topic tags, so the map is per pola and task
type, not per topic. Tagging options, to decide before building: (a) by hand
in `scripts/matura/overrides.json`; (b) a one-off cloud op that asks Gemini
to tag each task from its images and stores the tags in a `matura-tags`
document. (b) keeps the papers in the cloud, as the rules require.

**Effort:** M. **Open:** tagging (a) or (b); the exam dates.

## Phase 3 — Mock exams

**What.** Matura's "Cela pola" already runs a whole sitting with a
countdown. A mock exam adds exam conditions and a result:

- No solutions until the time is up or the pola is handed in; then a scoring
  pass over every task in order.
- A result card: points, %, time used, the tasks lost the most points on.
- Document `matura-mocks`: `{ subject, sitting, pola, points, max, minutes, at }[]`.
- Per subject, a small trend of mock results on the Matura setup screen and
  on Today ("last mock 64 %, up from 51 %").
- Every task below full marks goes into the review queue (Phase 1).

**Effort:** M. **Open:** show a grade? The thresholds change by year, so I'd
show % only unless you want to enter them.

## Phase 4 — AI tutor: hints and writing feedback

**Hints before answers.**
- Matura: `matura:hint(taskId, level)`. Gemini gets the task's images and
  its navodila (it reads images) and returns a level 1–3 hint, never the
  final answer. Cached per task and level in `matura-hints`, so each hint is
  paid for once.
- Quiz: no AI. "Hint" strikes out one wrong answer and shows the topic.

**Writing feedback** (Slovenščina esej, Angleščina writing).
- Write in a note linked to the essay task (the essay view gets "Write in
  Notes", which makes the note).
- `writing:feedback(noteId, taskId)` sends the text, the task and its
  assessment criteria (merila) to Gemini and returns, as JSON: points per
  criterion with reasons, three strengths, three fixes, and comments tied to
  quoted sentences. Shown beside the note; cached by text hash; a new usage
  feature `feedback` in the token meter.
- The prompt says plainly that the score is an estimate.

**Effort:** M–L. **Open:** a word limit per request; whether feedback replies
in Slovenian for the esej (I'd say yes).

## Phase 5 — Small links and a focus timer

- **Save to notes.** "Save to notes" on an explanation, an answered quiz
  question and a Matura task appends to a note you pick (default: an "Inbox"
  note). A Matura task is saved as a `matura:<taskId>` link that opens the
  task, never a copy of the paper. New op `notes:append`; the editor renders
  `matura:` links as chips (as it does `attachment:`).
- **Focus timer.** On Today: 25/5 or custom, per subject. Sessions go in a
  `focus` document `{ subject, minutes, at }[]`; Today shows minutes per
  subject this week. The desktop tray shows time left; the phone gets an
  ongoing notification while it runs.

**Effort:** S + S.

## Order and size

| # | Phase | Effort | Depends on |
| --- | --- | --- | --- |
| 1 | Review queue | L | — |
| 2 | Countdown + what next | M | 1 (due count), tagging decision |
| 3 | Mock exams | M | 1 (lost tasks → review) |
| 4 | Hints + writing feedback | M–L | Notes |
| 5 | Save to notes + focus timer | S | Notes |

Phases 4 and 5 don't depend on 1–3 and can move earlier.

## Before Phase 1

1. Merge `notes-workspace` and `npm run deploy`.
2. Decide the open questions above: new cards per day, Matura tagging (a or
   b), exam dates, grades or % on mocks.
