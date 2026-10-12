/**
 * Finds the tasks in a pola, and their solutions in its navodila, from the
 * position of the text alone. Pure, so it is tested on synthetic pages.
 *
 * Coordinates are PDF units with y growing upwards, as the page is read: a
 * landscape page (the Slovenščina navodila since 2013) is 842 wide and 595 tall.
 * A region runs from `top` down to `bottom`.
 */

export interface TextItem {
  str: string
  x: number
  /** Baseline. */
  y: number
  /** Roughly the font size. */
  h: number
  /** Advance width, when known: items that touch are one word. */
  w?: number
}

export interface PageText {
  items: TextItem[]
  width: number
  height: number
}

export interface Region {
  /** 1-based. */
  page: number
  top: number
  bottom: number
}

export interface Block {
  part: number
  number: number
  regions: Region[]
  /** What the block says the task is worth, if it says. */
  points: number | null
}

/** Every page carries a barcode or a running header this far below its top edge. */
const HEADER = 55
export const CONTENT_BOTTOM = 28

const contentTop = (page: PageText): number => page.height - HEADER

/** A task number sits at the left margin, x≈71. */
const MARGIN_MIN = 64
const MARGIN_MAX = 80

/** The background text of blank pages, old and new. */
const WATERMARK = /Scientia Est Potentia|Poklicna matura, Poklicna matura/
const BLANK_LINE = /^(?:prazna stran|obrnite list\.?)$/i

interface Line {
  page: number
  y: number
  h: number
  /** x of the leftmost item. */
  x: number
  text: string
  items: TextItem[]
  /** Where each item starts in `text`. */
  offsets: number[]
}

/** Items sharing a baseline, left to right, top to bottom. Header and watermark left out. */
export function linesOf(pages: PageText[]): Line[] {
  const lines: Line[] = []
  pages.forEach((page, index) => {
    const content = page.items
      // Symbol-font bullets (U+F0BF, private use) are glyphs, not text: as a line of
      // their own, a hair above their row, they would cut that row in half (topOf).
      .filter(
        (item) =>
          item.str.replace(/[\s\uE000-\uF8FF]/g, '') && item.y < contentTop(page) && item.y > CONTENT_BOTTOM
      )
      .filter((item) => !WATERMARK.test(item.str))
      .sort((a, b) => b.y - a.y || a.x - b.x)
    let current: Line | null = null
    for (const item of content) {
      if (current && Math.abs(current.y - item.y) <= 2.5) {
        current.items.push(item)
        continue
      }
      current = {
        page: index + 1,
        y: item.y,
        h: item.h,
        x: item.x,
        text: '',
        items: [item],
        offsets: []
      }
      lines.push(current)
    }
  })
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x)
    line.x = line.items[0].x
    line.h = Math.max(...line.items.map((item) => item.h))
    line.text = ''
    line.items.forEach((item, index) => {
      // Items that touch are one word: "Skupa" + "j" is "Skupaj".
      const previous = line.items[index - 1]
      const touching =
        previous?.w !== undefined &&
        item.x - (previous.x + previous.w) < 0.6 &&
        !/\s$/.test(previous.str) &&
        !/^\s/.test(item.str)
      const piece = item.str.trim().replace(/\s+/g, ' ')
      if (index > 0 && !touching && piece) line.text += ' '
      line.offsets.push(line.text.length)
      line.text += piece
    })
  }
  return lines
}

/** Where a section starts: "1. del", "2. DEL" (maths) or "IZPITNA POLA 1" (navodila of several pole). */
export function isPartMarker(text: string): boolean {
  return /^(?:\d\s*\.\s*)?del$/i.test(text) || /^izpitna pola\s*\d$/i.test(text)
}

/** Pages with nothing on them but the header, a watermark or "Prazna stran". */
function blankPages(pages: PageText[], lines: Line[]): Set<number> {
  const blank = new Set<number>()
  pages.forEach((_, index) => {
    const page = index + 1
    if (lines.filter((line) => line.page === page).every((line) => BLANK_LINE.test(line.text)))
      blank.add(page)
  })
  return blank
}

interface Anchor {
  page: number
  /** Top of the block. */
  top: number
  part: number
  number: number
  points: number | null
}

interface Stop {
  page: number
  top: number
}

/**
 * The region from each anchor down to the next stop (the next anchor or a
 * section marker), across pages, skipping blank ones. The last runs to the end.
 */
function regionsBetween(
  anchors: Anchor[],
  stops: Stop[],
  pages: PageText[],
  blank: Set<number>
): Region[][] {
  return anchors.map((anchor) => {
    const next = stops
      .filter(
        (stop) =>
          stop.page > anchor.page || (stop.page === anchor.page && stop.top < anchor.top - 1)
      )
      .sort((a, b) => a.page - b.page || b.top - a.top)[0]
    const lastPage = next ? next.page : pages.length
    const regions: Region[] = []
    for (let page = anchor.page; page <= lastPage; page++) {
      if (page !== anchor.page && blank.has(page)) continue
      const top = page === anchor.page ? anchor.top : contentTop(pages[page - 1])
      const bottom = next && page === next.page ? next.top + 2 : CONTENT_BOTTOM
      // A thin strip above the next task on its page is margin, not the end of this one.
      const minimum = page === anchor.page ? 4 : 30
      if (top - bottom > minimum) regions.push({ page, top, bottom })
    }
    return regions
  })
}

/**
 * Where a block starting at this line begins: a little above its text, but
 * never into the line above it (in a tight table that is the previous task's row).
 */
function topOf(lines: Line[], line: Line): number {
  let index = lines.indexOf(line) - 1
  let top = line.y + line.h + 3
  // Exponents, root indices, numerators (and an exponent on a numerator): each a few
  // units above the last, a line of their own in linesOf, but part of this one.
  for (
    let below = line;
    lines[index]?.page === line.page &&
    lines[index].y - below.y < line.h * 0.8 &&
    lines[index].y - line.y < line.h * 1.6;
    below = lines[index--]
  ) {
    top = Math.max(top, lines[index].y + lines[index].h + 3)
  }
  const above = lines[index]
  return above && above.page === line.page ? Math.min(top, above.y - above.h * 0.3) : top
}

/** The joined text of the first items of a line, so "1", "5" and "." read as "15.". */
const head = (line: Line, upTo: number): string =>
  line.items
    .filter((item) => item.x < upTo)
    .map((item) => item.str.trim())
    .join('')

/** "N." at the left margin, also when its pieces are separate items. */
function marginNumber(line: Line): number | null {
  if (line.x < MARGIN_MIN || line.x > MARGIN_MAX) return null
  const match = /^(\d{1,2})\.(?!\d)/.exec(head(line, MARGIN_MAX + 25))
  return match ? Number(match[1]) : null
}

/**
 * Tasks of a pola laid out like the maths one and Slovenščina IP1: "N." at the
 * left margin starts a task; numbering restarting at 1 starts a new part.
 * A number out of sequence is ignored, so a stray "4." in a margin can't split a task.
 */
export function segmentPola(pages: PageText[], multipart = true): Block[] {
  const lines = linesOf(pages)
  const blank = blankPages(pages, lines)
  const candidates = lines.flatMap((line) => {
    const number = marginNumber(line)
    return number === null || isPartMarker(line.text)
      ? []
      : [{ page: line.page, top: topOf(lines, line), number }]
  })
  const anchors = multipart ? inParts(candidates) : longestRun(candidates)
  const markers = lines
    .filter((line) => isPartMarker(line.text))
    .map((line) => ({ page: line.page, top: topOf(lines, line) }))
  const regions = regionsBetween(anchors, [...anchors, ...markers], pages, blank)
  return anchors.map((anchor, index) => ({
    part: anchor.part,
    number: anchor.number,
    regions: regions[index],
    points: pointsFromPola(lines, regions[index])
  }))
}

interface Candidate {
  page: number
  top: number
  number: number
}

/** Maths: 1, 2, …, and a restart at 1 is the next part. A number out of sequence is ignored. */
function inParts(candidates: Candidate[]): Anchor[] {
  const anchors: Anchor[] = []
  let expected = 1
  let part = 1
  for (const candidate of candidates) {
    if (candidate.number === 1 && anchors.length >= 2) {
      part++
      expected = 1
    }
    if (candidate.number !== expected) continue
    expected++
    anchors.push({ ...candidate, part, points: null })
  }
  return anchors
}

/**
 * One part only (Slovenščina): the longest run 1, 2, 3, …. A numbered list
 * elsewhere — paragraphs of the reading text, a list inside a task — starts a
 * run of its own and loses. A number continues the run it most recently followed.
 */
function longestRun(candidates: Candidate[]): Anchor[] {
  const runs: { items: Candidate[]; at: number }[] = []
  candidates.forEach((candidate, index) => {
    const run = runs
      .filter((open) => open.items[open.items.length - 1].number === candidate.number - 1)
      .sort((a, b) => b.at - a.at)[0]
    if (run) {
      run.items.push(candidate)
      run.at = index
    } else if (candidate.number === 1) {
      runs.push({ items: [candidate], at: index })
    }
  })
  // Longest wins; between equals, the later one (the tasks come after the reading text).
  const best = runs.reduce<(typeof runs)[number] | undefined>(
    (chosen, run) => (!chosen || run.items.length >= chosen.items.length ? run : chosen),
    undefined
  )
  return (best?.items ?? []).map((candidate) => ({ ...candidate, part: 1, points: null }))
}

const inside = (lines: Line[], regions: Region[]): Line[] =>
  lines.filter((line) =>
    regions.some(
      (region) => region.page === line.page && line.y < region.top && line.y > region.bottom
    )
  )

/**
 * "(Skupaj 15 točk)" if the task has one, otherwise the sum of its "(N točk)"
 * labels. A label is on one line and ends in ")": "3" over a fraction bar
 * followed by "točka A leži …" on the next line is not one.
 */
function pointsFromPola(lines: Line[], regions: Region[]): number | null {
  const text = inside(lines, regions)
    .map((line) => line.text)
    .join('\n')
  const total = /Skupaj[ \t]*(\d+)[ \t]*toč/i.exec(text)
  if (total) return Number(total[1])
  const labels = [...text.matchAll(/(\d+)[ \t]*toč(?:k|ka|ki|ke)\)/gi)].map((match) =>
    Number(match[1])
  )
  return labels.length > 0 ? labels.reduce((sum, value) => sum + value, 0) : null
}

/** "Skupaj 4 točke", "Skupaj (4 točke)", "(Skupaj15 točk)", or "Skupaj" with the number in the next cell. */
const TOTAL = /Skupaj\s*\(?\s*(\d+)/i

/** The first column of a rubric table: "7", "1.1", "10. 1", or "5." with the answer after it. */
const FIRST_COLUMN_MIN = 72
const FIRST_COLUMN_MAX = 96
const TABLE_NUMBER = /^(\d{1,2})(?:\.\d+|\s*\.\s*\d+)*\.?(?!\d)/
const DATE = /^\d{1,2}\.\s*\d{1,2}\.\s*\d{4}/

/**
 * Solution blocks of a navodila, from its first section marker ("1. del",
 * "IZPITNA POLA 1"; the pages before are general rules). Layouts handled:
 *   - a table per task or per few tasks, the number in the first column
 *     ("7", "1.2" for a part of a task, "10. 1"), maybe under a "Naloga"
 *     header row, which is kept with the block: maths since ~2011, Slovenščina;
 *   - "7. Skupaj 4 točke" at the margin, then bullet points: maths before.
 * Points: a "Skupaj" row in the block, else the "Točke" cell beside the
 * number, else the total column at the right edge (Slovenščina before 2013).
 * Sub-blocks ("1.1", "1.2") are returned separately with the same task number.
 */
export function segmentNavodila(pages: PageText[]): Block[] {
  const lines = linesOf(pages)
  const blank = blankPages(pages, lines)
  const start = lines.findIndex((line) => isPartMarker(line.text))
  if (start === -1) return []

  const found: { line: number; table: boolean; anchor: Anchor }[] = []
  const markers: Stop[] = []
  let part = 0
  let lastNumber = 0
  for (let index = start; index < lines.length; index++) {
    const line = lines[index]
    if (isPartMarker(line.text)) {
      // The marker's own number, so a heading printed twice ("1. DEL", "1. DEL") stays part 1.
      const marked = /(\d)/.exec(line.text)
      part = marked ? Number(marked[1]) : part + 1
      lastNumber = 0
      markers.push({ page: line.page, top: topOf(lines, line) })
      continue
    }

    let number: number | null = null
    if (line.x >= FIRST_COLUMN_MIN && line.x <= FIRST_COLUMN_MAX) {
      const first = head(line, 105)
      const match = TABLE_NUMBER.exec(first)
      // A date in an example answer ("20. 10. 2010") is not a task.
      if (match && !DATE.test(first)) number = Number(match[1])
    } else if (/Skupaj/i.test(line.text)) {
      number = marginNumber(line)
    }
    // Only a plausible next number: the same one (another row or table of the
    // task) or a few ahead (in case one was missed). Anything else is a stray
    // number in an answer; parts change only at their markers.
    if (number === null || number < lastNumber || number > lastNumber + 3) continue

    // A "Naloga" header row just above belongs to the block. A formula on the
    // number's row can put a line of its own in between, so look a little higher.
    const header = lines
      .slice(Math.max(start, index - 3), index)
      .reverse()
      .find(
        (above) => above.page === line.page && /^Naloga\b/.test(above.text) && above.y - line.y < 30
      )
    const top = topOf(lines, header ?? line)
    // "12.2" in the same table as "12.1" is a row of that block, not a block of
    // its own; so is a row that finds the block's own header again. (Maths gives
    // each part of a task a table of its own, header and all: those stay separate.)
    const previous = found[found.length - 1]?.anchor
    const samePart = previous && previous.part === Math.max(part, 1) && previous.number === number
    if (samePart && (!header || (previous.page === line.page && previous.top === top))) continue
    lastNumber = number
    found.push({
      line: index,
      table: Boolean(header),
      anchor: { page: line.page, top, part: Math.max(part, 1), number, points: null }
    })
  }

  const anchors = found.map(({ anchor }) => anchor)
  const regions = regionsBetween(anchors, [...anchors, ...markers], pages, blank)
  return found.map(({ line, table, anchor }, index) => {
    const own = lines[line]
    // Every "Skupaj" row in the block counts: a block can hold two tables (1.1 and 1.2).
    const totals = inside(lines, regions[index])
      .filter((candidate) => /^Skupaj\b/.test(candidate.text))
      .map((candidate) => Number(TOTAL.exec(candidate.text)?.[1] ?? Number.NaN))
    const ownTotal = TOTAL.exec(own.text)?.[1]
    // The rightmost bare number in the column, on the first line that has one.
    const bare = (from: Line[], min: number, max: number): string | undefined => {
      for (const candidate of from) {
        const numbers = candidate.items.filter(
          (item) => item.x >= min && item.x <= max && /^\d{1,2}$/.test(item.str.trim())
        )
        if (numbers.length > 0) return numbers.sort((a, b) => b.x - a.x)[0].str
      }
      return undefined
    }
    // Under a "Naloga" header the points are in the "Točke" cell beside the
    // number; in the old one-table layout, in the total column at the right —
    // on the number's line, or a line or two below when the cell centres it.
    const cell = table
      ? (bare([own], 110, 145) ?? bare([own], 480, 560))
      : (bare([own], 480, 560) ??
        bare(
          inside(lines, regions[index]).filter(
            (below) => below.page !== own.page || below.y <= own.y + 1
          ),
          480,
          560
        ) ??
        bare([own], 110, 145))
    const points = ownTotal
      ? Number(ownTotal)
      : totals.length > 0 && totals.every(Number.isFinite)
        ? totals.reduce((sum, value) => sum + value, 0)
        : Number(cell ?? Number.NaN)
    return {
      part: anchor.part,
      number: anchor.number,
      regions: regions[index],
      points: Number.isFinite(points) ? points : null
    }
  })
}

/**
 * The pages between the cover and the first task (or, from 1, a whole priloga): the maths formula sheet,
 * or the Slovenščina reading text (the "priloga").
 */
export function contextPages(pages: PageText[], firstTaskPage: number, from = 2): Region[] {
  const blank = blankPages(pages, linesOf(pages))
  const regions: Region[] = []
  for (let page = from; page < firstTaskPage; page++) {
    if (!blank.has(page))
      regions.push({ page, top: contentTop(pages[page - 1]), bottom: CONTENT_BOTTOM })
  }
  return regions
}

/** "Sobota, 7. junij 2025 / 120 minut" on the cover. */
export function examMinutes(pages: PageText[]): number | null {
  const cover = linesOf(pages.slice(0, 1))
    .map((line) => line.text)
    .join(' ')
  const match = /(\d{2,3})\s*minut/i.exec(cover)
  return match ? Number(match[1]) : null
}

/* ---------- Angleščina: tasks under headings ---------- */

/**
 * "1. naloga: Povezovanje", "1. NALOGA: KRATKI ODGOVORI", "3. naloga 4. naloga"
 * (two side by side), "Naloga 1: … (8 točk)" (2011–2012), and the listening's
 * "Del A" (A is 1, B is 2). Not when a lowercase word follows: that is a sentence.
 */
const NALOGA_HEADING =
  /^(?:(\d)\s*\.\s*naloga\b(?!\s+[a-zčšž])|naloga\s*(\d)\b(?!\s+[a-zčšž])|del\s*([AB])\b(?!\s+[a-zčšž]))/i

export interface NalogaBlock extends Block {
  /** Which pola it belongs to: the navodila hold every pola, each under "IZPITNA POLA N". */
  pola: number
}

/**
 * The tasks of an English pola, or their answers in its navodila: each runs
 * from its heading to the next. Before 2011 the language part (B) numbers its
 * tasks from 1 again; that is part 2. Two headings can share a line (two
 * answer tables side by side, until 2014); both then get that band.
 *
 * Points, in the navodila: "(8 točk)" in the heading, else "Možno število
 * točk: 8" in the heading's column, else the numbered answer rows in it.
 */
export function segmentNaloge(pages: PageText[], startPola = 1): NalogaBlock[] {
  const lines = linesOf(pages)
  const blank = blankPages(pages, lines)
  const found: { line: Line; x: number; next: number; anchor: Anchor; pola: number }[] = []
  const stops: Stop[] = []
  // "Skupno je možno doseči 15 (8 + 7) točk": each task's points, in order, per part.
  const totals: { pola: number; part: number; values: number[] }[] = []
  let pola = startPola
  let part = 1
  let last = 0
  let inTranscripts = false
  for (const line of lines) {
    const top = topOf(lines, line)
    if (isPartMarker(line.text)) {
      // A navodila (startPola 0) moves on to the next pola; a pola file stays itself
      // whatever it says ("Izpitna pola 2" can be mentioned in pola 1).
      if (startPola === 0) {
        const marked = /(\d)/.exec(line.text)
        pola = marked ? Number(marked[1]) : pola + 1
        part = 1
        last = 0
      }
      inTranscripts = false
      stops.push({ page: line.page, top })
      continue
    }
    // Neither the transcripts after the listening answers nor a part's title
    // ("B) POZNAVANJE IN RABA JEZIKA") belong to the block before them.
    if (/^Transkripcij/i.test(line.text) || /^[AB]\s*[:)]\s*[A-ZČŠŽ ]{6,}$/.test(line.text)) {
      if (/^Transkripcij/i.test(line.text)) inTranscripts = true
      stops.push({ page: line.page, top })
      continue
    }
    // The transcripts have "Del A" headings of their own; they are not answers.
    if (inTranscripts) continue
    const sum = /možno doseči\s*\d+\s*\(([\d\s+]+)\)/i.exec(line.text)
    if (sum)
      totals.push({ pola, part, values: sum[1].split('+').map((value) => Number(value.trim())) })

    const headings = line.items.flatMap((item, index) => {
      // A heading starts the line, or a second column (x > 200). Matched on the
      // line's text from this item on: "1." and "NALOGA:" can be separate items.
      if (index > 0 && item.x < 200) return []
      const match = NALOGA_HEADING.exec(line.text.slice(line.offsets[index]))
      if (!match) return []
      const number = match[1] ?? match[2] ?? (match[3].toUpperCase() === 'A' ? '1' : '2')
      return [{ item, number: Number(number) }]
    })
    if (headings.length === 0) continue
    stops.push({ page: line.page, top })
    headings.forEach(({ item, number }, index) => {
      if (number === 1 && last >= 1 && index === 0) part++
      last = number
      found.push({
        line,
        x: item.x,
        next: headings[index + 1]?.item.x ?? Number.POSITIVE_INFINITY,
        pola,
        anchor: { page: line.page, top, part, number, points: null }
      })
    })
  }

  const regions = regionsBetween(
    found.map(({ anchor }) => anchor),
    stops,
    pages,
    blank
  )
  return found.map(({ line, x, next, anchor, pola: own }, index) => {
    // The heading's own column of the line's text: "(7 to" "č" "k)" join as "(7 točk)".
    const from = line.items.findIndex((item) => item.x === x)
    const to = line.items.findIndex((item) => item.x >= next)
    const heading = line.text.slice(line.offsets[from], to === -1 ? undefined : line.offsets[to])
    const block = inside(lines, regions[index]).filter((candidate) => candidate !== line)
    const label = /\((\d+)\s*toč/i.exec(heading)?.[1]
    const mozno = block
      .flatMap((candidate) =>
        candidate.items.map((item, at) => ({ item, after: candidate.items[at + 1] }))
      )
      // Not "Skupno možno število točk je 15": that is the part's total.
      .filter(({ item }) => /^Možno število točk/i.test(item.str.trim()))
      .sort((a, b) => Math.abs(a.item.x - x) - Math.abs(b.item.x - x))[0]
    const moznoPoints = mozno
      ? (/(\d+)/.exec(mozno.item.str)?.[1] ?? /^(\d+)$/.exec(mozno.after?.str.trim() ?? '')?.[1])
      : undefined
    // Numbered answer rows in this heading's column: "1", "1. F". Examples (0) don't count.
    const rows = new Set(
      block.flatMap((candidate) =>
        candidate.items
          .filter((item) => item.x >= x - 12 && item.x <= x + 25)
          .flatMap((item) => {
            // "3.1" is a part of task 3, not a row.
            const number = /^(\d{1,2})(?:\.(?!\d)|\s|$)/.exec(item.str.trim())?.[1]
            return number && number !== '0' ? [number] : []
          })
      )
    )
    const listed = totals.find((total) => total.pola === own && total.part === anchor.part)?.values[
      anchor.number - 1
    ]
    const points =
      label ??
      moznoPoints ??
      (listed !== undefined ? String(listed) : undefined) ??
      (rows.size > 0 ? String(rows.size) : undefined)
    return { ...anchor, pola: own, regions: regions[index], points: points ? Number(points) : null }
  })
}

/**
 * An essay heading: Slovenščina's "1. Vodena interpretacija", "b) SAMOSTOJNA
 * INTERPRETACIJA", "Vodena interpretacija: Kosmač, …" (the navodila); Angleščina's
 * "A) KRAJŠI PISNI SESTAVEK", "B: VODENI SPIS", "B) Daljši pisni sestavek".
 * Also "a) VODENA INTERPRETACIJA PRVEGA ALI DRUGEGA ODLOMKA" and "(VI):", but
 * not a sentence ("Samostojna interpretacija je …"): case matters here.
 */
const ESSAY_HEADING =
  /^(?:[ab12]\s*[.)]\s*)?(Vodena|VODENA|Samostojna|SAMOSTOJNA) (?:interpretacija|INTERPRETACIJA)(?:\s*\(\w+\))?(?:\s*:|\s*$|\s+[A-ZČŠŽ]{4,})|^([AB])\s*[:)]\s*(?:KRAJŠI|Krajši|DALJŠI|Daljši|VODENI|Vodeni)/

/** Lines of answer space: a page of nothing else isn't part of a prompt. */
const ANSWER_LINE = /_{8,}/

/**
 * The prompts of an essay pola, or (with `section`) their criteria in the
 * navodila, under "IZPITNA POLA <section>": each from its heading to the next.
 * Number 1 is the vodena interpretacija or part A, 2 the samostojna or part B.
 * Points from a "(10 točk)" or "Skupaj: 10 točk" in the block, if any.
 */
export function segmentEssays(pages: PageText[], section?: number): Block[] {
  const lines = linesOf(pages)
  const blank = blankPages(pages, lines)
  pages.forEach((_, index) => {
    const own = lines.filter((line) => line.page === index + 1)
    if (own.every((line) => ANSWER_LINE.test(line.text) || BLANK_LINE.test(line.text)))
      blank.add(index + 1)
  })
  // A pola's cover lists its parts ("A) Krajši pisni sestavek"); a navodila's other pole aren't essays.
  const start =
    section === undefined
      ? lines.findIndex((line) => line.page > 1)
      : lines.findIndex((line) => new RegExp(`^izpitna pola\\s*${section}$`, 'i').test(line.text)) +
        1
  if (start === -1 || (section !== undefined && start === 0)) return []
  const anchors: Anchor[] = []
  const stops: Stop[] = []
  for (const line of lines.slice(start)) {
    if (isPartMarker(line.text)) {
      stops.push({ page: line.page, top: topOf(lines, line) })
      break
    }
    const match = ESSAY_HEADING.exec(line.text)
    if (!match) continue
    const number = match[1]
      ? /^vodena$/i.test(match[1])
        ? 1
        : 2
      : match[2].toUpperCase() === 'A'
        ? 1
        : 2
    // The navodila repeat a heading over a continued table; the first one counts.
    if (anchors.some((anchor) => anchor.number === number)) continue
    const anchor = { page: line.page, top: topOf(lines, line), part: 1, number, points: null }
    anchors.push(anchor)
    stops.push(anchor)
  }
  const regions = regionsBetween(anchors, stops, pages, blank)
  return anchors.map((anchor, index) => {
    const text = inside(lines, regions[index])
      .map((line) => line.text)
      .join('\n')
    // Not "(0 točk)" from a criteria table.
    const points =
      /\(([1-9]\d*)\s*toč/i.exec(text)?.[1] ?? /Skupaj:?\s*([1-9]\d*)\s*toč/i.exec(text)?.[1]
    return { ...anchor, regions: regions[index], points: points ? Number(points) : null }
  })
}

/** "Število točk, ki jih lahko dosežete, je 30": the cover's total. */
export function coverPoints(pages: PageText[]): number | null {
  const cover = linesOf(pages.slice(0, 1))
    .map((line) => line.text)
    .join(' ')
  const points = /lahko dosežete,?\s*je\s*(\d+)/i.exec(cover)?.[1]
  return points ? Number(points) : null
}

/**
 * The listening transcripts printed in the navodila, after "Transkripciji":
 * the text under "Del A" and under "Del B", keyed 1 and 2.
 */
export function transcriptsOf(pages: PageText[]): Map<number, string> {
  const lines = linesOf(pages)
  const start = lines.findIndex((line) => /^Transkripcij/i.test(line.text))
  const transcripts = new Map<number, string>()
  if (start === -1) return transcripts
  let current: number | null = null
  for (const line of lines.slice(start + 1)) {
    if (isPartMarker(line.text)) break
    const del = /^Del\s*([AB])\b/i.exec(line.text)
    if (del) {
      current = del[1].toUpperCase() === 'A' ? 1 : 2
      transcripts.set(current, '')
      continue
    }
    if (current !== null) transcripts.set(current, `${transcripts.get(current)}${line.text}\n`)
  }
  for (const [key, text] of transcripts) transcripts.set(key, text.trim())
  return transcripts
}
