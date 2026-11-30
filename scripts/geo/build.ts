import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PlaceKindCode, PlaceRow, Shape, SloveniaMap, WorldMap } from '../../src/shared/geo.ts'
import {
  borderLines,
  clipRing,
  inPolygon,
  lineLength,
  pack,
  polygonsOf,
  ringArea,
  simplify,
  simplifyRing,
  type Box,
  type Point
} from './shapes.ts'

/**
 * Builds the GeoFind maps into src/renderer/src/geo/, run on this PC:
 *
 *   npm run geo:build
 *
 * The app ships these two files and never fetches map data itself — CLAUDE.md
 * allows it only its own cloud. Downloads are cached in the temp folder, so a
 * rerun is quick; delete it there for fresh data.
 *
 * Sources, all open:
 *   - Slovenia's places, rivers and lakes: OpenStreetMap via Overpass (ODbL)
 *   - Slovenia, its municipalities and its neighbours: geoBoundaries
 *   - the world's countries: Natural Earth 1:50m (public domain)
 */

const CACHE = join(tmpdir(), 'career-app-geo')
const OUT = join(import.meta.dirname, '../../src/renderer/src/geo')
const HEADERS = { 'user-agent': 'career-app-geo-build/1.0 (personal study app)', accept: 'application/json' }
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
]
const NATURAL_EARTH =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson'
const SLOVENIA = '[out:json][timeout:180];area["ISO3166-1"="SI"][admin_level=2]->.si;'

/** The area the Slovenia map can show: Slovenia and a margin of its neighbours. */
const AROUND: Box = { west: 12.6, south: 44.8, east: 17.4, north: 47.4 }

async function cached(name: string, load: () => Promise<string>): Promise<string> {
  const file = join(CACHE, name)
  if (existsSync(file)) return readFileSync(file, 'utf-8')
  const text = await load()
  mkdirSync(CACHE, { recursive: true })
  writeFileSync(file, text)
  return text
}

async function download(url: string): Promise<string> {
  const response = await fetch(url, { headers: HEADERS })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response.text()
}

/** The first Overpass server that answers with JSON; they are often busy, so three rounds a minute apart. */
async function overpass(query: string): Promise<string> {
  for (let round = 0; round < 3; round++) {
    if (round > 0) await new Promise((resolve) => setTimeout(resolve, 60_000))
    const text = await overpassOnce(query)
    if (text) return text
  }
  throw new Error('No Overpass server answered. Try again later.')
}

async function overpassOnce(query: string): Promise<string | null> {
  for (const server of OVERPASS) {
    try {
      const response = await fetch(server, {
        method: 'POST',
        headers: { ...HEADERS, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: SLOVENIA + query })
      })
      const text = await response.text()
      // A busy server can answer with nothing at all: that's a failure too.
      if (
        response.ok &&
        text.trimStart().startsWith('{') &&
        (JSON.parse(text) as { elements: unknown[] }).elements.length > 0
      ) {
        return text
      }
      console.warn(`  ${server} said no (${response.status}), trying the next`)
    } catch (error) {
      console.warn(`  ${server} unreachable: ${(error as Error).message}`)
    }
  }
  return null
}

/**
 * The rivers worth drawing at this scale, by name: every named river with
 * its full shape is too much for Overpass and for the map. A name matches its
 * branches too ("Sava" is also Sava Dolinka and Sava Bohinjka).
 */
const RIVERS = [
  'Sava',
  'Drava',
  'Mura',
  'Soča',
  'Krka',
  'Kolpa',
  'Savinja',
  'Ljubljanica',
  'Sora',
  'Poljanska Sora',
  'Selška Sora',
  'Vipava',
  'Idrijca',
  'Dravinja',
  'Sotla',
  'Mirna',
  'Paka',
  'Pesnica',
  'Ščavnica',
  'Meža',
  'Reka',
  'Rižana',
  'Dragonja',
  'Kamniška Bistrica',
  'Bača',
  'Nadiža',
  'Pivka',
  'Unica',
  'Gradaščica',
  'Temenica',
  'Mislinja',
  'Ledava',
  'Bolska',
  'Voglajna',
  'Hudinja',
  'Lahinja',
  'Rinža',
  'Kokra',
  'Tržiška Bistrica',
  'Polskava',
  'Krupa',
  'Učja',
  'Koritnica',
  'Branica',
  'Bistrica'
]

/**
 * The traditional regions (pokrajine), each a list of municipalities in
 * geoBoundaries' own spelling (its names lost their č, š and ž). Traditional
 * borders cut through a few municipalities; here each is wholly in one region.
 * Every municipality not listed is Štajerska's. `label` is [lon, lat].
 */
export const REGIONS: { name: string; label: [number, number]; municipalities: string[] }[] = [
  {
    name: 'Gorenjska',
    label: [14.15, 46.37],
    municipalities: [
      'Bled', 'Bohinj', 'Cerklje na Gorenjskem', 'Gorenja vas-Poljane', 'Gorje', 'Jesenice', 'Jezersko', 'Kranj',
      'Kranjska Gora', 'Naklo', 'Preddvor', 'Radovljica', 'Vencur', 'Mkofja Loka', 'Trsic', 'Gelezniki', 'Siri',
      'Tirovnica', 'Kamnik', 'Komenda', 'Medvode', 'Vodice', 'Mengel', 'Trzin', 'Domcale', 'Lukovica', 'Moravce',
      'Zagorje ob Savi'
    ]
  },
  {
    name: 'Primorska',
    label: [13.72, 45.98],
    municipalities: [
      'Ajdovtcina', 'Ankaran / Ancarano', 'Bovec', 'Brda', 'Cerkno', 'Divaca', 'Hrpelje - Kozina', 'Idrija',
      'Izola / Isola', 'Kanal', 'Kobarid', 'Komen', 'Koper / Capodistria', 'Miren-Kostanjevica', 'Nova Gorica',
      'Nempeter-Vrtojba', 'Piran / Pirano', 'Rence-Vogrsko', 'Senana', 'Tolmin', 'Vipava'
    ]
  },
  {
    name: 'Notranjska',
    label: [14.3, 45.72],
    municipalities: [
      'Bloke', 'Borovnica', 'Cerknica', 'Ilirska Bistrica', 'Logatec', 'Loska Dolina', 'Pivka', 'Postojna', 'Vrhnika'
    ]
  },
  {
    name: 'Osrednja Slovenija',
    label: [14.47, 45.95],
    municipalities: [
      'Ljubljana', 'Brezovica', 'Dobrova-Polhov Gradec', 'Dol pri Ljubljani', 'Horjul', 'Ig', 'Ikofljica',
      'Log-Dragomer'
    ]
  },
  {
    name: 'Dolenjska',
    label: [15.0, 45.83],
    municipalities: [
      'Dolenjske Toplice', 'Kocevje', 'Kostel', 'Loski Potok', 'Mirna', 'Mirna Pec', 'Mokronog-Trebelno',
      'Novo mesto', 'Osilnica', 'Ribnica', 'Sodracica', 'Straca', 'Centjernej', 'Sentrupert', 'Ckocjan',
      'Smarjepke Toplice', 'Trebnje', 'Suremberk', 'Grosuplje', 'Ivancna Gorica', 'Dobrepolje', 'Velike La', 'Litija',
      'Rmartno pri Litiji', 'Krcko', 'Kostanjevica na Krki', 'Radece'
    ]
  },
  { name: 'Bela krajina', label: [15.25, 45.6], municipalities: ['Crnomelj', 'Metlika', 'Semic'] },
  {
    name: 'Koroška',
    label: [15.0, 46.56],
    municipalities: [
      'Crna na Koroakem', 'Dravograd', 'Mezica', 'Mislinja', 'Muta', 'Podvelka', 'Prevalje', 'Radlje ob Dravi',
      'Ravne na Korokkem', 'Ribnica na Pohorju', 'Slovenj Gradec', 'Vuzenica'
    ]
  },
  {
    name: 'Prekmurje',
    label: [16.2, 46.72],
    municipalities: [
      'Beltinci', 'Cankova', 'Crencovci', 'Dobrovnik', 'Gornji Petrovci', 'Grad', 'Hodoj', 'Kobilje', 'Kuzma',
      'Lendava', 'Moravske Toplice', 'Murska Sobota', 'Odranci', 'Puconci', 'Rogaoovci', 'Kalovci', 'Tigina',
      'Turnicce', 'Velika Polana'
    ]
  },
  { name: 'Štajerska', label: [15.55, 46.38], municipalities: [] }
]

/** The lines between the regions, from the municipalities' unsimplified shapes, where shared borders match exactly. */
export function regionBorders(names: string[], polygons: Point[][][][]): number[][] {
  const regionOf = new Map(REGIONS.flatMap((region, index) => region.municipalities.map((name) => [name, index])))
  if (regionOf.size !== REGIONS.flatMap((region) => region.municipalities).length) {
    throw new Error('A municipality is listed in two regions.')
  }
  const unknown = [...regionOf.keys()].filter((name) => !names.includes(name))
  if (unknown.length > 0) throw new Error(`Not municipalities in geoBoundaries: ${unknown.join(', ')}`)
  const rest = REGIONS.length - 1
  const rings = names.flatMap((name, index) =>
    polygons[index].flat().map((ring) => ({ group: regionOf.get(name) ?? rest, ring }))
  )
  return borderLines(rings)
    .map((line) => pack(simplify(line, 0.0004), 4))
    .filter((line) => line.length >= 4)
}

/** geoBoundaries' simplified GeoJSON for a country and level. */
async function boundaries(iso3: string, level: string): Promise<{ features: Feature[] }> {
  const text = await cached(`gb-${iso3}-${level}.geojson`, async () => {
    const meta = JSON.parse(await download(`https://www.geoboundaries.org/api/current/gbOpen/${iso3}/${level}/`)) as {
      simplifiedGeometryGeoJSON: string
    }
    return download(meta.simplifiedGeometryGeoJSON)
  })
  return JSON.parse(text)
}

interface Feature {
  properties: Record<string, unknown>
  geometry: { type: string; coordinates: unknown }
}

interface OsmElement {
  type: string
  id: number
  lat?: number
  lon?: number
  tags?: Record<string, string>
  geometry?: { lat: number; lon: number }[]
}

/** "Koper / Capodistria" is Koper here. */
const slovenianName = (tags: Record<string, string>): string => (tags['name:sl'] ?? tags.name).split(' / ')[0].trim()

/** Simplified, optionally clipped, packed polygons; tiny leftovers dropped. */
function shapes(polygons: Point[][][], epsilon: number, decimals: number, box?: Box): Shape[] {
  const out: Shape[] = []
  for (const polygon of polygons) {
    const rings: number[][] = []
    for (const ring of polygon) {
      const clipped = box ? clipRing(ring, box) : ring
      const simple = clipped && simplifyRing(clipped, epsilon)
      if (simple) rings.push(pack(simple, decimals))
      else if (rings.length === 0) break // no outer ring, no polygon
    }
    if (rings.length > 0) out.push(rings)
  }
  return out
}

async function buildSlovenia(): Promise<SloveniaMap> {
  console.log('Slovenia…')
  const [country, municipalities] = await Promise.all([boundaries('SVN', 'ADM0'), boundaries('SVN', 'ADM2')])
  const neighbours = await Promise.all(['ITA', 'AUT', 'HUN', 'HRV'].map((iso) => boundaries(iso, 'ADM0')))

  const places = JSON.parse(
    await cached('osm-places.json', () => overpass('node["place"~"^(city|town|village)$"]["name"](area.si);out body;'))
  ) as { elements: OsmElement[] }
  const rivers = JSON.parse(
    await cached('osm-rivers.json', () =>
      // A box, not Slovenia's area: much lighter on the server, and a river's
      // stretch just across the border is good context.
      overpass(`way["waterway"="river"]["name"~"^(${RIVERS.join('|')})( |$)"](45.35,13.3,46.95,16.7);out geom;`)
    )
  ) as { elements: OsmElement[] }
  const lakes = JSON.parse(
    await cached('osm-lakes.json', () =>
      overpass('way["natural"="water"]["water"~"^(lake|reservoir)$"](area.si);out geom;')
    )
  ) as { elements: OsmElement[] }

  const municipalityPolygons = municipalities.features.map((feature) => polygonsOf(feature.geometry))
  const KIND: Record<string, PlaceKindCode> = { city: 0, town: 1, village: 2 }
  const placeRows: PlaceRow[] = places.elements
    .filter((element) => element.tags && element.lat !== undefined && element.lon !== undefined)
    .map((element) => {
      const point: Point = [element.lon as number, element.lat as number]
      const municipality = municipalityPolygons.findIndex((polygons) =>
        polygons.some((polygon) => inPolygon(point, polygon))
      )
      const [lon, lat] = pack([point], 4)
      return [`n${element.id}`, slovenianName(element.tags!), KIND[element.tags!.place], lon, lat, municipality]
    })

  // The longest rivers only, by total length per name: the rest is clutter at this scale.
  const byName = new Map<string, Point[][]>()
  for (const way of rivers.elements) {
    if (!way.geometry || !way.tags) continue
    const name = slovenianName(way.tags)
    byName.set(name, [...(byName.get(name) ?? []), way.geometry.map((p): Point => [p.lon, p.lat])])
  }
  const longest = [...byName.values()]
    .map((lines) => ({ lines, length: lines.reduce((sum, line) => sum + lineLength(line), 0) }))
    .sort((a, b) => b.length - a.length)
    .slice(0, 45)
  const riverLines = longest
    .flatMap(({ lines }) => lines)
    .map((line) => pack(simplify(line, 0.0006), 4))
    .filter((line) => line.length >= 4)

  // Lakes from about a tenth of a square kilometre up.
  const lakeShapes = shapes(
    lakes.elements
      .filter((way) => way.geometry && way.geometry.length > 3)
      .map((way) => [way.geometry!.map((p): Point => [p.lon, p.lat])])
      .filter(([ring]) => ringArea(ring) > 1.2e-5),
    0.0002,
    4
  )

  return {
    land: shapes(
      country.features.flatMap((feature) => polygonsOf(feature.geometry)),
      0.0004,
      4
    ),
    municipalities: municipalities.features.map((feature, index) => ({
      name: String(feature.properties.shapeName),
      shapes: shapes(municipalityPolygons[index], 0.0004, 4)
    })),
    neighbours: neighbours.flatMap((gb) =>
      shapes(
        gb.features.flatMap((feature) => polygonsOf(feature.geometry)),
        0.001,
        3,
        AROUND
      )
    ),
    rivers: riverLines,
    lakes: lakeShapes,
    places: placeRows,
    regions: REGIONS.map(({ name, label }) => ({ name, label })),
    regionBorders: regionBorders(
      municipalities.features.map((feature) => String(feature.properties.shapeName)),
      municipalityPolygons
    )
  }
}

async function buildWorld(): Promise<WorldMap> {
  console.log('World…')
  const countries = JSON.parse(await cached('ne-50m-countries.geojson', () => download(NATURAL_EARTH))) as {
    features: Feature[]
  }
  return {
    countries: countries.features
      .filter((feature) => {
        const { TYPE, ISO_A2_EH } = feature.properties
        return (
          (TYPE === 'Sovereign country' || TYPE === 'Country') &&
          typeof ISO_A2_EH === 'string' &&
          /^[A-Z]{2}$/.test(ISO_A2_EH) &&
          ISO_A2_EH !== 'AQ'
        )
      })
      .map((feature) => {
        const code = String(feature.properties.ISO_A2_EH)
        const polygons = polygonsOf(feature.geometry)
        // Micro-states would simplify away to nothing: they keep their shape.
        const simple = shapes(polygons, 0.03, 3)
        return {
          id: `c${code}`,
          code,
          shapes: simple.length > 0 ? simple : shapes(polygons, 0, 3),
          label: [Number(feature.properties.LABEL_X), Number(feature.properties.LABEL_Y)] as [number, number]
        }
      })
  }
}

async function main(): Promise<void> {
  const slovenia = await buildSlovenia()
  const world = await buildWorld()
  mkdirSync(OUT, { recursive: true })
  for (const [name, data] of [
    ['slovenia.json', slovenia],
    ['world.json', world]
  ] as const) {
    const text = JSON.stringify(data)
    writeFileSync(join(OUT, name), text)
    console.log(`${name}: ${(text.length / 1024).toFixed(0)} KB`)
  }
  const kinds = [0, 1, 2].map((kind) => slovenia.places.filter((row) => row[2] === kind).length)
  console.log(
    `Places: ${kinds[0]} cities, ${kinds[1]} towns, ${kinds[2]} villages; ${slovenia.municipalities.length} municipalities, ` +
      `${slovenia.regions.length} regions in ${slovenia.regionBorders.length} border lines, ` +
      `${slovenia.rivers.length} river lines, ${slovenia.lakes.length} lakes; ${world.countries.length} countries.`
  )
  console.log(
    `Without a municipality: ${
      slovenia.places
        .filter((row) => row[5] < 0)
        .map((row) => row[1])
        .join(', ') || 'none'
    }`
  )
}

if (import.meta.main) await main()
