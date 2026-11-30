import { chakra } from '@chakra-ui/react'
import { MEAT_ANIMAL_LABELS, MEAT_CUTS, type MeatAnimal } from '@shared/meat'

/**
 * A butcher's chart: the animal side on, head left, each cut its own shape
 * (keyed by the cut's id in shared/meat.ts). Stylised, not anatomical — it
 * shows roughly where a cut comes from. Parts that aren't cuts (a head that
 * isn't sold, hooves, a beak) are drawn quieter. Colours are theme variables.
 */

type Points = string

interface Drawing {
  /** Per cut id, one or more polygons (a shank is a front and a hind leg). */
  cuts: Record<string, Points[]>
  /** Not cuts: head, hooves, ears, tail tips. */
  rest: Points[]
  /** The eye. */
  eye: [number, number]
}

const DRAWINGS: Record<MeatAnimal, Drawing> = {
  cow: {
    cuts: {
      vrat: ['85,70 125,58 125,125 92,120'],
      plecka: ['125,58 175,56 175,118 125,125'],
      'visoki-hrbet': ['175,56 220,58 220,112 175,118'],
      ledja: ['220,58 270,60 270,96 220,98'],
      pljucna: ['220,98 270,96 270,110 220,112'],
      ramstek: ['270,60 305,64 305,108 290,113 270,110'],
      stegno: ['305,64 335,68 348,95 345,150 318,166 290,160 290,113 305,108'],
      prsi: ['92,120 125,125 135,170 105,168 95,145'],
      rebra: ['125,125 175,118 220,112 220,172 135,170'],
      potrebusina: ['220,112 270,110 290,113 290,160 260,172 220,172'],
      goleno: ['105,168 135,170 132,200 110,200', '290,160 318,166 314,200 294,200'],
      rep: ['340,70 350,72 356,135 349,136']
    },
    rest: [
      '25,92 30,70 60,52 88,62 92,118 70,122 40,110',
      '58,54 66,38 76,56',
      '110,200 132,200 130,235 112,235',
      '294,200 314,200 312,235 296,235',
      '349,136 356,135 362,152 345,152'
    ],
    eye: [52, 78]
  },
  pig: {
    cuts: {
      glava: ['15,112 40,80 85,78 88,120'],
      podbradek: ['15,112 88,120 92,140 60,150 30,135'],
      vrat: ['85,78 130,74 130,118 88,120'],
      plecka: ['88,120 130,118 135,175 100,172 92,140'],
      'hrbtna-slanina': ['130,70 290,68 290,80 130,84'],
      ledja: ['130,84 290,80 290,101 225,104 225,114 130,118'],
      pljucna: ['225,104 290,101 290,112 225,114'],
      rebra: ['130,118 225,114 225,140 135,145'],
      trebuh: ['135,145 225,140 225,114 290,112 290,150 260,175 135,175'],
      stegno: ['290,68 320,74 338,105 335,160 300,180 260,175 290,150 290,112 290,80'],
      kolenica: ['100,172 135,175 132,198 108,198', '268,176 300,180 296,200 272,200'],
      parklji: ['108,198 132,198 130,220 110,220', '272,200 296,200 294,220 274,220']
    },
    rest: ['8,104 15,98 18,124 8,120', '48,82 58,60 72,80', '336,96 352,86 356,100 344,104'],
    eye: [52, 98]
  },
  chicken: {
    cuts: {
      vrat: ['95,72 118,62 142,96 116,112'],
      hrbet: ['142,96 210,78 300,82 330,96 300,118 200,105'],
      prsi: ['116,112 142,96 200,105 210,160 160,176 120,150'],
      bedro: ['200,105 300,118 290,165 240,182 210,160'],
      trtica: ['300,82 345,68 356,92 330,96'],
      perutnica: ['178,104 262,98 292,122 240,142 192,134'],
      kraca: ['226,176 260,172 262,206 238,208']
    },
    rest: [
      '72,58 90,38 112,48 118,62 95,72 78,72',
      '60,58 72,52 74,64',
      '86,38 92,26 98,36 104,28 108,44',
      '240,208 260,206 264,236 236,236'
    ],
    eye: [92, 54]
  }
}

export default function AnimalDiagram({
  animal,
  highlight
}: {
  animal: MeatAnimal
  /** The cut to light up, or none. */
  highlight: string | null
}): React.JSX.Element {
  const drawing = DRAWINGS[animal]
  const names = new Map(MEAT_CUTS[animal].map((cut) => [cut.id, `${cut.sl} · ${cut.en}`]))
  return (
    <chakra.svg
      viewBox="0 0 380 250"
      w="full"
      maxH="260px"
      role="img"
      aria-label={MEAT_ANIMAL_LABELS[animal]}
      data-meat-diagram={animal}
      css={{
        '& polygon': { strokeLinejoin: 'round', transition: 'fill 200ms ease' }
      }}
    >
      {drawing.rest.map((points) => (
        <polygon
          key={points}
          points={points}
          fill="var(--app-surface-subtle)"
          stroke="var(--app-border-strong)"
          strokeWidth="1.5"
        />
      ))}
      {Object.entries(drawing.cuts).map(([id, shapes]) =>
        shapes.map((points) => (
          <polygon
            key={points}
            points={points}
            fill={id === highlight ? 'var(--app-accent)' : 'var(--app-surface-hover)'}
            stroke="var(--app-border-strong)"
            strokeWidth="1.5"
            data-cut={id}
          >
            {/* The names on hover only once the cut is shown: it would give the answer away. */}
            {highlight && <title>{names.get(id)}</title>}
          </polygon>
        ))
      )}
      <circle cx={drawing.eye[0]} cy={drawing.eye[1]} r="3" fill="var(--app-text-muted)" />
    </chakra.svg>
  )
}
