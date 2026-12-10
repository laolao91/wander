import type { Category } from './category.js'
import { APP_IDENTITY } from './identity.js'
import { toWikiLang } from './wikiLang.js'

const ENDPOINT = 'https://api.geoapify.com/v2/places'
// Usually takes about 2 seconds; some searches need more than 3.
const TIMEOUT_MS = 5000
const LIMIT = 60

type PlaceCategory = Exclude<Category, 'landmark'>

/** A place before it is tailored to one user (distance, open now). */
export type RawPlace = {
  id: string
  name: string
  category: PlaceCategory
  lat: number
  lng: number
  websiteUrl: string | null
  hoursRaw: string | null
}

export type PlaceQuery = {
  lat: number
  lng: number
  radiusM: number
  categories: Set<Category>
  lang: string
}

// When a place fits several rows, the first one wins.
const ROWS: Array<[PlaceCategory, string[]]> = [
  ['park', ['leisure.park', 'national_park']],
  ['museum', ['entertainment.museum', 'entertainment.culture.gallery', 'entertainment.culture.arts_centre']],
  ['religion', ['religion.place_of_worship']],
  ['art', ['tourism.attraction.artwork']],
  ['library', ['education.library']],
  ['food', ['catering.restaurant', 'catering.cafe', 'catering.fast_food']],
  ['nightlife', ['catering.bar', 'catering.pub', 'catering.taproom', 'adult.nightclub']],
]

type Properties = {
  name?: string
  lat?: number
  lon?: number
  place_id?: string
  categories?: string[]
  website?: string
  opening_hours?: string
  datasource?: {
    raw?: {
      osm_id?: number
      osm_type?: string
      website?: string
      'contact:website'?: string
      opening_hours?: string
    }
  }
}

/** Throws on any failure. Messages never include the request URL: it holds the key. */
export async function searchGeoapify(q: PlaceQuery): Promise<RawPlace[]> {
  const apiKey = process.env.GEOAPIFY_API_KEY
  if (!apiKey) throw new Error('GEOAPIFY_API_KEY is not set')

  const rows = ROWS.filter(([category]) => q.categories.has(category))
  const isoLang = toWikiLang(q.lang) // Geoapify wants ISO codes, like Wikipedia
  const params = new URLSearchParams({
    categories: rows.flatMap(([, keys]) => keys).join(','),
    filter: `circle:${q.lng},${q.lat},${Math.round(q.radiusM)}`,
    bias: `proximity:${q.lng},${q.lat}`,
    limit: String(LIMIT),
    conditions: 'named',
    lang: /^[a-z]{2}$/.test(isoLang) ? isoLang : 'en', // longer codes are rejected
    apiKey,
  })

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  let status: number
  let body: string
  try {
    const r = await fetch(`${ENDPOINT}?${params.toString()}`, {
      headers: { 'User-Agent': APP_IDENTITY, Accept: 'application/json' },
      signal: ctrl.signal,
    })
    status = r.status
    body = await r.text()
  } catch {
    throw new Error('geoapify request failed or timed out')
  } finally {
    clearTimeout(timer)
  }
  if (status !== 200) throw new Error(`geoapify -> ${status}`)

  let features: Array<{ properties?: Properties } | null> | undefined
  try {
    features = (JSON.parse(body) as { features?: typeof features }).features
  } catch {
    throw new Error('geoapify sent something other than data')
  }
  if (!Array.isArray(features)) throw new Error('geoapify sent no places list')

  return features
    .map((f) => toPlace(f?.properties ?? {}, rows))
    .filter((p): p is RawPlace => p !== null)
}

function toPlace(p: Properties, rows: typeof ROWS): RawPlace | null {
  const row = rows.find(([, keys]) =>
    keys.some((key) => p.categories?.some((c) => c === key || c.startsWith(`${key}.`))),
  )
  if (!row || typeof p.name !== 'string' || !p.name || typeof p.lat !== 'number' || typeof p.lon !== 'number') return null

  const raw = p.datasource?.raw
  // OpenStreetMap IDs match the ones Overpass gave, so old favorites still match.
  const id =
    raw?.osm_id && raw.osm_type
      ? `osm_${raw.osm_type[0].toLowerCase()}${raw.osm_id}`
      : p.place_id && `geo_${p.place_id}`
  if (!id) return null

  const website = p.website ?? raw?.website ?? raw?.['contact:website']
  return {
    id,
    name: p.name,
    category: row[0],
    lat: p.lat,
    lng: p.lon,
    websiteUrl: website && /^https?:\/\//i.test(website) ? website : null,
    hoursRaw: p.opening_hours ?? raw?.opening_hours ?? null,
  }
}
