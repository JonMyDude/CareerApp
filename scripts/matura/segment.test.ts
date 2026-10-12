import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  contextPages,
  examMinutes,
  isPartMarker,
  segmentEssays,
  segmentNaloge,
  segmentNavodila,
  segmentPola,
  transcriptsOf,
  type PageText,
  type TextItem
} from './segment.ts'

const item = (str: string, x: number, y: number, h = 10): TextItem => ({ str, x, y, h })
const portrait = (...items: TextItem[]): PageText => ({ items, width: 595, height: 842 })
/** As the Slovenščina navodila read since 2013. */
const landscape = (...items: TextItem[]): PageText => ({ items, width: 842, height: 595 })
/** Every page carries a barcode and a page number above the content. */
const header = (n: number): TextItem[] => [
  item(`*P251C10111${n}*`, 223, 792, 30),
  item(`${n}/8`, 497, 792, 8)
]

const blocksOf = (blocks: ReturnType<typeof segmentNavodila>): number[][] =>
  blocks.map((block) => [block.part, block.number, block.points ?? -1])

test('a pola splits at margin numbers, restarts per part, and skips blank pages', () => {
  const pages: PageText[] = [
    portrait(
      ...header(1),
      item('Sobota, 7. junij 2025 / 120 minut', 220, 500),
      item('1.', 264, 214),
      item('2.', 295, 214)
    ),
    // The formula sheet: the context.
    portrait(...header(2), item('FORMULE', 250, 760), item('Trikotnik: S = …', 85, 700)),
    portrait(
      ...header(3),
      item('1. DEL', 71, 754),
      item('1.', 71, 695),
      item('Naj bosta a in b …', 92, 695),
      item('(4 točke)', 486, 535),
      // Number and dot as separate items.
      item('2', 71, 400),
      item('.', 77, 400),
      item('Izračunajte …', 92, 400),
      item('6 točk)', 494, 300)
    ),
    // An answer page: nothing but the header.
    portrait(...header(4)),
    portrait(
      ...header(5),
      item('2', 71, 754),
      item('. DEL', 78, 754),
      item('1.', 71, 695),
      item('(Skupaj15 točk)', 461, 660),
      item('a)', 92, 640),
      item('(5 točk)', 494, 620),
      item('1.1.', 92, 600)
    ),
    // "1", "5" and "." as three items — and an old blank page.
    portrait(...header(6), item('Poklicna matura, Poklicna matura, Poklicna matura', 71, 500)),
    portrait(...header(7), item('Prazna stran', 174, 456, 36))
  ]
  const blocks = segmentPola(pages)
  assert.deepEqual(
    blocks.map((block) => [
      block.part,
      block.number,
      block.points,
      block.regions.map((region) => region.page)
    ]),
    [
      [1, 1, 4, [3]],
      // Runs over the blank answer page to the part-2 marker, which isn't part of it.
      [1, 2, 6, [3]],
      // "(Skupaj15 točk)" wins over its sub-labels; the blank pages after are skipped.
      [2, 1, 15, [5]]
    ]
  )
  // Task 1 ends just above task 2's line.
  assert.ok(blocks[0].regions[0].bottom > 400 && blocks[0].regions[0].bottom < 420)
  assert.equal(examMinutes(pages), 120)
  assert.deepEqual(
    contextPages(pages, 3).map((region) => region.page),
    [2]
  )
})

test('split digits still make a task number', () => {
  const pages = [
    portrait(
      item('1.', 71, 700),
      item('Prvo …', 92, 700),
      item('1', 71, 500),
      item('5', 76, 500),
      item('.', 81, 500)
    )
  ]
  // 15 is out of sequence after 1, so it is ignored — but it is read as 15, not 1.
  assert.deepEqual(
    segmentPola(pages).map((block) => block.number),
    [1]
  )
  const next = [
    portrait(item('1', 71, 700), item('.', 76, 700), item('2', 71, 500), item('.', 77, 500))
  ]
  assert.deepEqual(
    segmentPola(next).map((block) => block.number),
    [1, 2]
  )
})

test('maths navodila: both layouts, sub-blocks, and the general rules before "1. del" ignored', () => {
  const recent: PageText[] = [
    portrait(...header(1), item('1.', 71, 634), item('Osnovno pravilo …', 85, 634)),
    portrait(
      ...header(2),
      item('1. DEL', 71, 760),
      item('1. DEL', 71, 676),
      item('Naloga', 74, 581, 8),
      item('1', 87, 566),
      item('1', 122, 566),
      item('Skupaj', 75, 454, 8),
      item('4', 122, 454),
      item('Naloga', 74, 415, 8),
      item('2. 1', 78, 400),
      item('1', 122, 400),
      item('Skupaj', 75, 300, 8),
      item('6', 122, 300)
    ),
    portrait(
      ...header(3),
      item('2. DEL', 71, 760),
      item('Naloga', 74, 734, 8),
      item('1.1', 82, 719),
      item('Skupaj', 75, 574, 8),
      item('5', 122, 574),
      item('Naloga', 74, 535, 8),
      item('1.2', 82, 519),
      item('Skupaj', 75, 359, 8),
      item('5', 122, 359)
    )
  ]
  assert.deepEqual(blocksOf(segmentNavodila(recent)), [
    [1, 1, 4],
    [1, 2, 6],
    [2, 1, 5],
    [2, 1, 5]
  ])
  // The "Naloga" header row is part of its block.
  assert.ok(segmentNavodila(recent)[0].regions[0].top > 581)

  const older: PageText[] = [
    portrait(
      ...header(1),
      item('1. del', 285, 761),
      item('1.', 71, 660),
      item('Skupaj (4 točke)', 92, 660),
      item('• Zapis …', 106, 640)
    ),
    portrait(
      ...header(2),
      item('2. del', 285, 761),
      item('1.', 71, 723),
      item('Skupaj 15 to', 92, 723)
    )
  ]
  assert.deepEqual(blocksOf(segmentNavodila(older)), [
    [1, 1, 4],
    [2, 1, 15]
  ])
})

test('Slovenščina navodila: sections per pola, a table row per task, points from the Točke cell or the right edge', () => {
  // Since 2013: landscape, a "Naloga" table per task; one-row tasks have no "Skupaj".
  const recent: PageText[] = [
    landscape(
      item('2', 71, 553),
      item('P251-A101-1-3', 700, 553),
      item('IZPITNA POLA 1', 71, 513),
      item('Naloga', 75, 378, 8),
      item('1', 88, 362),
      item('2', 128, 362),
      item('po smislu …', 160, 362),
      // "3.2" finds the same header again: a row of task 3, not a block of its own.
      item('Naloga', 75, 233, 8),
      item('3.1', 81, 218),
      item('1', 128, 218),
      item('3.2', 81, 200),
      item('1', 128, 200),
      item('Skupaj', 76, 78, 8),
      item('2', 128, 77)
    ),
    landscape(item('IZPITNA POLA 2', 71, 513), item('1. Vsebina', 80, 400))
  ]
  assert.deepEqual(
    blocksOf(segmentNavodila(recent)).filter(([part]) => part === 1),
    [
      [1, 1, 2],
      [1, 3, 2]
    ]
  )

  // Before 2013: one long table, "N." in the first column, the task's points at the right.
  const older: PageText[] = [
    portrait(
      ...header(2),
      item('IZPITNA POLA 1', 71, 760),
      // A date in an example answer is not task 20.
      item('20. 10. 2010', 85, 740),
      item('1. Mojca Zupan, Šolski razgledi', 87, 719),
      item('2', 503, 719),
      item('2.', 87, 692),
      item('1', 334, 692),
      item('3', 503, 692),
      // A numbered list in an answer, in the column the old layout's points are not in.
      item('5', 113, 680),
      item('1', 113, 668),
      item('3. – kultura', 81, 600),
      item('2', 503, 600)
    )
  ]
  assert.deepEqual(blocksOf(segmentNavodila(older)), [
    [1, 1, 2],
    [1, 2, 3],
    [1, 3, 2]
  ])
})

test('Angleščina: "N. naloga" headings, side-by-side answers, points, and the transcripts', () => {
  const touching = (str: string, x: number, y: number, w: number): TextItem => ({
    str,
    x,
    y,
    h: 10,
    w
  })
  const pola = [
    portrait(
      ...header(1),
      item('1.', 71, 700),
      item('NALOGA: POVEZOVANJE', 85, 700),
      item('Read the text …', 71, 680),
      item('2. naloga', 71, 400),
      item('Fill in the gaps …', 71, 380)
    ),
    // A sentence mentioning a task is not a heading.
    portrait(
      ...header(2),
      item('Naloga 3: Kratki odgovori', 71, 700),
      touching('(7 to', 489, 700, 21),
      touching('č', 510, 700, 6),
      touching('k)', 516, 700, 9),
      item('3. naloga je zadnja.', 71, 600)
    )
  ]
  assert.deepEqual(
    segmentNaloge(pola).map((block) => [block.pola, block.part, block.number, block.points ?? -1]),
    [
      [1, 1, 1, -1],
      [1, 1, 2, -1],
      // The label survives being split into three touching items.
      [1, 1, 3, 7]
    ]
  )

  const navodila = [
    portrait(
      ...header(1),
      item('IZPITNA POLA 1', 71, 760),
      item('1. NALOGA: IZBERI ODGOVOR', 71, 700),
      item('2. NALOGA: TVORBA BESED', 300, 700),
      item('Možno število točk: 8', 90, 680),
      item('Možno število točk: 7', 320, 680),
      item('1.', 75, 660),
      item('A', 100, 660),
      item('1.', 305, 660),
      item('traditional', 330, 660)
    ),
    portrait(
      ...header(2),
      item('IZPITNA POLA 2', 71, 760),
      item('Del A', 71, 700),
      item('1', 75, 680),
      item('2', 75, 660),
      item('3.1', 75, 640),
      item('Transkripciji', 71, 500),
      item('Del A', 71, 480),
      item('Host: Snails are everywhere.', 71, 460),
      item('Del B', 71, 400),
      item('Deborah: A lot has changed.', 71, 380),
      item('It is digital now.', 71, 368)
    )
  ]
  assert.deepEqual(
    segmentNaloge(navodila, 0).map((block) => [
      block.pola,
      block.part,
      block.number,
      block.points ?? -1
    ]),
    [
      [1, 1, 1, 8],
      [1, 1, 2, 7],
      // No label, no "Možno": its numbered answer rows, not the sub-part 3.1.
      [2, 1, 1, 2]
    ]
  )
  assert.deepEqual(Object.fromEntries(transcriptsOf(navodila)), {
    1: 'Host: Snails are everywhere.',
    2: 'Deborah: A lot has changed.\nIt is digital now.'
  })
})

test('essays: prompts after the cover, answer pages skipped, criteria per pola section', () => {
  const pola = [
    // The cover lists the parts; that is not a prompt.
    portrait(item('A) Krajši pisni sestavek (60–70 besed)', 195, 516)),
    portrait(
      ...header(2),
      item('A) KRAJŠI PISNI SESTAVEK', 71, 754),
      item('Napišite …', 71, 730),
      item('(10 točk)', 486, 180)
    ),
    // Nothing but answer lines.
    portrait(...header(3), item('_'.repeat(60), 76, 600), item('_'.repeat(60), 76, 575)),
    portrait(...header(4), item('B) Daljši pisni sestavek', 71, 754), item('(20 točk)', 486, 400))
  ]
  assert.deepEqual(
    segmentEssays(pola).map((block) => [
      block.number,
      block.points,
      block.regions.map((region) => region.page)
    ]),
    [
      [1, 10, [2]],
      [2, 20, [4]]
    ]
  )

  const navodila = [
    portrait(item('IZPITNA POLA 1', 71, 760), item('Samostojna interpretacija je …', 71, 700)),
    portrait(
      item('IZPITNA POLA 2', 71, 760),
      item('1. Vodena interpretacija (VI): Kosmač', 71, 740),
      item('0', 80, 700)
    ),
    portrait(
      item('b) SAMOSTOJNA INTERPRETACIJA PRVEGA ALI DRUGEGA ODLOMKA', 71, 760),
      item('Skupaj: 30 točk', 71, 300)
    )
  ]
  assert.deepEqual(
    segmentEssays(navodila, 2).map((block) => [
      block.number,
      block.points ?? -1,
      block.regions.map((region) => region.page)
    ]),
    [
      [1, -1, [2]],
      [2, 30, [3]]
    ]
  )
})

test('a symbol-font bullet above its row does not cut the row in half', () => {
  // Računalništvo's answer table: "◆" (U+F0BF) 3pt above each row's baseline.
  const pages = [
    portrait(
      item('1. DEL', 71, 760),
      item('Naloga', 75, 734, 8),
      item('\uF0BF', 148, 641, 6),
      item('1', 87, 638),
      item('1', 120, 638),
      item('C', 156, 638),
      item('\uF0BF', 148, 627, 6),
      item('2', 87, 623),
      item('1', 120, 623),
      item('C', 156, 623)
    )
  ]
  const row = segmentNavodila(pages).find((block) => block.number === 1)!
  // The row starts above its own text, not at its baseline.
  assert.ok(row.regions[0].top > 641, String(row.regions[0].top))
})

test('exponents above a task line belong to it, not to the task before', () => {
  // Matematika 2020: root indices 4 units above task 1's baseline and an exponent on
  // top of them; exponents above task 2's.
  const pages = [
    portrait(
      item('1. DEL', 71, 754),
      item('Rešite vse naloge.', 71, 730),
      item('−1', 340, 703, 6.5),
      item('4', 334, 696.9, 6.5),
      item('1.', 71, 692.8),
      item('Brez računala izračunajte vrednost izraza', 85, 692.8),
      item('(4 točke)', 485, 674.6)
    ),
    portrait(
      item('3', 247, 758.3, 6.4),
      item('−2', 195, 755.1, 6.4),
      item('2.', 71, 751, 16.9),
      item('Poenostavite izraz', 85, 751),
      item('(4 točke)', 485, 727.7)
    )
  ]
  const [first, second] = segmentPola(pages)
  assert.ok(first.regions[0].top > 709, String(first.regions[0].top))
  assert.deepEqual(
    first.regions.map((region) => region.page),
    [1]
  )
  assert.ok(second.regions[0].top > 765, String(second.regions[0].top))
})

test('part markers', () => {
  for (const text of ['1. del', '2. DEL', '2 . DEL', 'del', 'IZPITNA POLA 1'])
    assert.equal(isPartMarker(text), true, text)
  for (const text of [
    'Rešite vse naloge.',
    '2. Izračunajte del poti',
    'Izpitna pola vsebuje 22 nalog.'
  ]) {
    assert.equal(isPartMarker(text), false, text)
  }
})
