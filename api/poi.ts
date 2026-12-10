import type { VercelRequest, VercelResponse } from '@vercel/node'
import { resolveLang } from './_lib/lang.js'
import { applyCors } from './_lib/cors.js'
import { haversine, bearing } from './_lib/geo.js'
import { toWikiLang } from './_lib/wikiLang.js'
import { APP_IDENTITY } from './_lib/identity.js'
import { ALL_CATEGORIES, type Category } from './_lib/category.js'
import { searchGeoapify, type RawPlace } from './_lib/geoapify.js'
import { areaOf, cacheKey, readPlaces, savePlaces } from './_lib/placeCache.js'
import { isNonPlace } from './_lib/nonPlace.js'
import { isViolentEvent } from './_lib/violentEvent.js'
import { createRequire } from 'module'

const _require = createRequire(import.meta.url)

interface OpeningHoursInstance {
  getState(date?: Date): boolean
  getNextChange(date?: Date): Date | undefined
}
// opening_hours is a CJS module. Use createRequire (ESM-safe) so we can
// load it in the Vercel serverless environment where "type":"module" makes
// bare require() unavailable.
const OpeningHoursParser = _require('opening_hours') as {
  new(
    value: string,
    nominatim_object?: null,
    optional_conf_parm?: Record<string, unknown>,
  ): OpeningHoursInstance
}

/**
 * GET /api/poi?lat=&lng=&radius=&categories=&offset=
 *
 * Fetches + merges nearby points of interest from Wikipedia GeoSearch
 * and OpenStreetMap Overpass. Sorted ascending by walking distance.
 *
 * Response shape: `{ items: Poi[], hasMore: boolean }`.
 *   - `items` is the page slice [offset, offset+PAGE_SIZE).
 *   - `hasMore` is true iff a strictly later page would contain at least
 *     one item — the client uses this to decide whether to render the
 *     "More results" sentinel on POI_LIST. See WANDER_BUILD_SPEC.md §6.6.
 *
 * Pagination is best-effort: cursor stability isn't guaranteed across
 * calls because the underlying Wikipedia/Overpass response sets shift
 * (different OSM mirrors return slightly different result orderings).
 * For Phase 4d we accept the trade — pages are mostly stable and the
 * impact of a small shift mid-walk is minimal.
 *
 * See WANDER_BUILD_SPEC.md §4 and §5.
 */

const PAGE_SIZE = 20
// Hard upstream cap so a malicious or buggy client can't ask for an
// effectively unbounded merge+sort. Two pages past the spec radius is
// already more POIs than a pedestrian needs in a single browse session.
const MAX_RESULTS_TOTAL = 60
const DEFAULT_RADIUS_MI = 0.75
const MAX_RADIUS_MI = 1.5
const MILES_TO_METERS = 1609.344
const WALK_METERS_PER_MINUTE = 80 // ~5 km/h
const DEDUP_RADIUS_M = 25 // names must also be similar to merge
const WIKI_TIMEOUT_MS = 8000
// Ask for spares, because some pages turn out not to be places.
const WIKI_REQUEST_LIMIT = 60
const WIKI_KEEP = 30
// Wikipedia sends 20 summaries at a time.
const WIKI_MAX_FOLLOW_UPS = WIKI_REQUEST_LIMIT / 20 - 1
// Overpass mirrors are raced in parallel, so this is the max any single
// mirror gets before we give up on it. Must stay well under Vercel's
// serverless function limit (10s Hobby). Overpass's own timeout directive
// (`[timeout:N]`) is set lower to encourage fast fail.
const OVERPASS_TIMEOUT_MS = 7000
// Shorter when Geoapify has already used part of the time.
const OVERPASS_FALLBACK_TIMEOUT_MS = 4000
// Wider than half an area, so one saved search covers everyone inside it.
const AREA_MARGIN_M = 100
// The first app version that shows the credits Geoapify requires.
const GEOAPIFY_MIN_CLIENT = [1, 13, 3]

// Overpass main endpoint is frequently overloaded ("Dispatcher_Client timeout").
// Try mirrors in order until one returns parseable JSON. Kumi Systems is the
// go-to community mirror and is generally faster.
const OVERPASS_ENDPOINTS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

const CATEGORY_ICON: Record<Category, string> = {
  landmark: '\u2605', // ★
  park: '\u25A0', // ■
  museum: '\u25B2', // ▲
  religion: '\u2020', // †
  art: '\u25CB', // ○
  library: '\u25C9', // ◉
  food: '\u25C6', // ◆
  nightlife: '\u25CF', // ●
}

// Categories to query from Overpass. Wikipedia covers landmark/park/museum
// reasonably well on its own; Overpass fills the infrastructure gap.
const OVERPASS_QUERIES: Record<Exclude<Category, 'landmark'>, string[]> = {
  park: [
    'nwr[leisure=park]',
    'nwr[leisure=garden]',
    'nwr[leisure=nature_reserve]',
  ],
  museum: [
    'nwr[tourism=museum]',
    'nwr[tourism=gallery]',
    'nwr[amenity=arts_centre]',
  ],
  religion: ['nwr[amenity=place_of_worship]'],
  art: ['nwr[tourism=artwork]'],
  library: ['nwr[amenity=library]'],
  food: [
    'nwr[amenity=restaurant]',
    'nwr[amenity=cafe]',
    'nwr[amenity=fast_food]',
  ],
  nightlife: ['nwr[amenity=bar]', 'nwr[amenity=pub]', 'nwr[amenity=nightclub]'],
}

type Poi = {
  id: string
  name: string
  category: Category
  categoryIcon: string
  lat: number
  lng: number
  distanceMiles: number
  distanceMeters: number
  bearingDegrees: number
  walkMinutes: number
  wikiTitle: string | null
  wikiSummary: string | null
  websiteUrl: string | null
  openingHours: string | null
  isOpenNow: boolean | null
  source: 'wikipedia' | 'osm'
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (applyCors(req, res)) return

  const lat = parseFloat(req.query.lat as string)
  const lng = parseFloat(req.query.lng as string)

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Required numeric query params: lat, lng' })
    return
  }

  const radiusMi = clamp(
    parseFloat((req.query.radius as string) ?? '') || DEFAULT_RADIUS_MI,
    0.1,
    MAX_RADIUS_MI,
  )
  const radiusM = radiusMi * MILES_TO_METERS

  const offset = clamp(
    Number.isFinite(parseInt(req.query.offset as string, 10))
      ? parseInt(req.query.offset as string, 10)
      : 0,
    0,
    MAX_RESULTS_TOTAL,
  )

  const limitParam = clamp(
    typeof req.query.limit === 'string' && Number.isFinite(parseInt(req.query.limit, 10))
      ? parseInt(req.query.limit, 10)
      : PAGE_SIZE,
    1,
    PAGE_SIZE,
  )

  const sortParam = typeof req.query.sort === 'string' && req.query.sort === 'name'
    ? 'name'
    : 'proximity'

  const enabled = parseCategories(req.query.categories)
  // Diagnostic logging — visible in Vercel function logs. Added 2026-04-24
  // to investigate why a NYC test returned only 1 POI. Tag is short so it's
  // grep-friendly in the Vercel UI.
  console.log(
    '[poi] req',
    JSON.stringify({
      lat: roundCoord(lat),
      lng: roundCoord(lng),
      radiusMi,
      offset,
      enabled: Array.from(enabled),
      categoriesRaw: typeof req.query.categories === 'string' ? req.query.categories : null,
    }),
  )
  if (enabled.size === 0) {
    console.log('[poi] empty: no categories enabled')
    res.status(200).json({ items: [], hasMore: false })
    return
  }

  const lang = resolveLang(req.query.lang, req.headers['accept-language'])

  try {
    const wantsWikiCategories = enabled.has('landmark')
    const wantsPlaces = ALL_CATEGORIES.some((c) => c !== 'landmark' && enabled.has(c))

    // Two independent sources. Either can fail without failing the request:
    // installed apps replace the current screen on an error.
    const NOTHING: PlacesResult = { places: [], degraded: false }
    const [wiki, other] = await Promise.all([
      wantsWikiCategories
        ? fetchWikipedia(lat, lng, radiusM, lang).catch((err): WikiResult => {
            const msg = err instanceof Error ? err.message : 'unknown error'
            console.error('[poi] wikipedia source failed', msg)
            return { places: [], nonPlaces: [], degraded: true }
          })
        : Promise.resolve<WikiResult>({ places: [], nonPlaces: [], degraded: false }),
      wantsPlaces
        ? findPlaces({
            lat,
            lng,
            radiusM,
            categories: enabled,
            lang,
            useGeoapify: showsCredits(req.query.client),
          })
        : Promise.resolve(NOTHING),
    ])
    const degraded = wiki.degraded || other.degraded
    console.log(
      '[poi] sources',
      JSON.stringify({ wiki: wiki.places.length, other: other.places.length, degraded }),
    )

    // Installed apps replace the current screen, even mid-navigation, when
    // a refresh comes back empty. A radio station beats that.
    const found = [...wiki.places, ...other.places]
    const deduped = dedupe(found.length > 0 ? found : wiki.nonPlaces)
    const filtered = deduped.filter((p) => enabled.has(p.category))
    const allMerged = filtered
      .map((p) => enrichDistance(p, lat, lng))
      .sort((a, b) =>
        sortParam === 'name'
          ? a.name.localeCompare(b.name)
          : a.distanceMeters - b.distanceMeters
      )
      .slice(0, MAX_RESULTS_TOTAL)

    const items = allMerged.slice(offset, offset + limitParam)
    const hasMore = offset + limitParam < allMerged.length
    console.log(
      '[poi] result',
      JSON.stringify({
        deduped: deduped.length,
        filtered: filtered.length,
        merged: allMerged.length,
        items: items.length,
        hasMore,
        // Sample the first 3 names so logs are readable without dumping
        // every result.
        sample: items.slice(0, 3).map((p) => `${p.category}:${p.name}`),
      }),
    )

    // An outage answer must not outlive the outage.
    res.setHeader(
      'Cache-Control',
      degraded ? 'no-store' : 's-maxage=60, stale-while-revalidate=300',
    )
    res.setHeader('Vary', 'Accept-Language')
    res.status(200).json({ items, hasMore, ...(degraded ? { degraded: true } : {}) })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown error'
    console.error('[poi] fail', msg)
    res.status(502).json({ error: 'POI fetch failed', detail: msg })
  }
}

// ─── Places ────────────────────────────────────────────────────────────────

type PlacesResult = { places: LiteP[]; degraded: boolean }

/** True for app versions that display the credits Geoapify requires. */
function showsCredits(client: unknown): boolean {
  const match = typeof client === 'string' ? /^(\d+)\.(\d+)\.(\d+)$/.exec(client) : null
  if (!match) return false
  for (let i = 0; i < GEOAPIFY_MIN_CLIENT.length; i++) {
    const diff = Number(match[i + 1]) - GEOAPIFY_MIN_CLIENT[i]
    if (diff !== 0) return diff > 0
  }
  return true
}

/** Everything except landmarks: saved results, Geoapify, then Overpass. */
async function findPlaces(q: {
  lat: number
  lng: number
  radiusM: number
  categories: Set<Category>
  lang: string
  useGeoapify: boolean
}): Promise<PlacesResult> {
  if (!q.useGeoapify) {
    const places = await fetchOverpass(q.lat, q.lng, q.radiusM, q.categories, OVERPASS_TIMEOUT_MS)
    return { places: places ?? [], degraded: places === null }
  }

  const forUser = (raw: RawPlace[]): LiteP[] =>
    raw.filter((p) => haversine(q.lat, q.lng, p.lat, p.lng) <= q.radiusM).map(rawToPoi)

  const search = {
    ...areaOf(q.lat, q.lng),
    radiusM: q.radiusM + AREA_MARGIN_M,
    categories: q.categories,
    lang: q.lang,
  }
  const key = cacheKey(search)
  const saved = await readPlaces(key)
  if (saved?.fresh) return { places: forUser(saved.places), degraded: false }

  try {
    const raw = await searchGeoapify(search)
    await savePlaces(key, raw)
    return { places: forUser(raw), degraded: false }
  } catch (err) {
    console.error('[poi] geoapify failed', err instanceof Error ? err.message : 'unknown error')
  }
  if (saved) return { places: forUser(saved.places), degraded: true }

  const backup = await fetchOverpass(
    q.lat,
    q.lng,
    q.radiusM,
    q.categories,
    OVERPASS_FALLBACK_TIMEOUT_MS,
  )
  return { places: backup ?? [], degraded: true }
}

function rawToPoi(p: RawPlace): LiteP {
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    categoryIcon: CATEGORY_ICON[p.category],
    lat: p.lat,
    lng: p.lng,
    wikiTitle: null,
    wikiSummary: null,
    websiteUrl: p.websiteUrl,
    ...parseOpeningHours(p.hoursRaw),
    source: 'osm',
  }
}

// ─── Wikipedia ─────────────────────────────────────────────────────────────

type WikiResult = { places: LiteP[]; nonPlaces: LiteP[]; degraded: boolean }

async function fetchWikipedia(
  lat: number,
  lng: number,
  radiusM: number,
  lang: string,
): Promise<WikiResult> {
  // Wikipedia caps geosearch radius at 10000m.
  const safeRadius = Math.min(Math.round(radiusM), 10000)
  const params = new URLSearchParams({
    action: 'query',
    generator: 'geosearch',
    ggscoord: `${lat}|${lng}`,
    ggsradius: String(safeRadius),
    ggslimit: String(WIKI_REQUEST_LIMIT),
    prop: 'coordinates|extracts|description',
    // Defaults to 10, which silently drops every later page.
    colimit: 'max',
    exintro: '1',
    explaintext: '1',
    exlimit: 'max', // 20 per request; the rest come from the follow-ups below
    format: 'json',
    formatversion: '2',
    origin: '*',
  })
  // `lang` here is the ORS-flavored code (e.g. `gr`, `cz`) from
  // src/phone/lib/languages.ts's picker — map it to the ISO 639-1 code
  // Wikipedia's subdomain scheme actually uses before building the URL.
  // See api/_lib/wikiLang.ts for why this mapping exists.
  const wikiLang = toWikiLang(lang)

  type WikiPage = {
    pageid: number
    title: string
    description?: string
    extract?: string
    coordinates?: Array<{ lat: number; lon: number; primary?: string }>
  }
  type WikiReply = {
    continue?: Record<string, string | number>
    query?: { pages?: WikiPage[] }
  }

  // One time budget covers every request.
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), WIKI_TIMEOUT_MS)
  const request = async (extra: Record<string, string | number> = {}): Promise<WikiReply> => {
    const query = new URLSearchParams(params)
    for (const [key, value] of Object.entries(extra)) query.set(key, String(value))
    const r = await fetch(`https://${wikiLang}.wikipedia.org/w/api.php?${query.toString()}`, {
      headers: { 'User-Agent': APP_IDENTITY, Accept: 'application/json' },
      signal: ctrl.signal,
    })
    if (!r.ok) throw new Error(`wikipedia -> ${r.status}`)
    return (await r.json()) as WikiReply
  }

  let pages: WikiPage[]
  try {
    const first = await request()
    pages = first.query?.pages ?? []
    try {
      let next = first.continue
      for (let i = 0; next && i < WIKI_MAX_FOLLOW_UPS; i++) {
        const rest = await request(next)
        const extracts = new Map(rest.query?.pages?.map((p) => [p.pageid, p.extract]))
        pages = pages.map((p) => ({ ...p, extract: p.extract ?? extracts.get(p.pageid) }))
        next = rest.continue
      }
    } catch (err) {
      // Summaries are a bonus; losing them must not lose the places.
      console.warn('[poi] remaining wikipedia summaries failed', err)
    }
  } finally {
    clearTimeout(timer)
  }

  const toPois = (selected: WikiPage[]): LiteP[] =>
    selected.map((p) => {
      const coord = p.coordinates![0]
      const wikiTitle = p.title.replace(/\s/g, '_')
      return {
        id: `wiki_${p.pageid}`,
        name: p.title,
        category: 'landmark' as Category,
        categoryIcon: CATEGORY_ICON.landmark,
        lat: coord.lat,
        lng: coord.lon,
        wikiTitle,
        wikiSummary: truncateSummary(p.extract ?? null),
        websiteUrl: `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(wikiTitle)}`,
        openingHours: null,
        isOpenNow: null,
        source: 'wikipedia' as const,
      }
    })

  const distance = (p: WikiPage) => haversine(lat, lng, p.coordinates![0].lat, p.coordinates![0].lon)
  const nearest = pages
    .filter((p) => p.coordinates?.[0] && !isViolentEvent(p.title, p.description))
    .sort((a, b) => distance(a) - distance(b))
  return {
    places: toPois(nearest.filter((p) => !isNonPlace(p.description)).slice(0, WIKI_KEEP)),
    nonPlaces: toPois(nearest.filter((p) => isNonPlace(p.description)).slice(0, WIKI_KEEP)),
    degraded: false,
  }
}

// ─── Overpass ──────────────────────────────────────────────────────────────

async function fetchOverpass(
  lat: number,
  lng: number,
  radiusM: number,
  enabled: Set<Category>,
  timeoutMs: number,
): Promise<LiteP[] | null> {
  const radius = Math.round(radiusM)

  // Build a single Overpass query combining all enabled OSM categories.
  // Each `nwr` selector is tagged via a synthetic `:cat` suffix we parse back.
  const selectors: Array<{ cat: Exclude<Category, 'landmark'>; selector: string }> = []
  for (const [cat, sels] of Object.entries(OVERPASS_QUERIES) as [
    Exclude<Category, 'landmark'>,
    string[],
  ][]) {
    if (!enabled.has(cat)) continue
    for (const s of sels) selectors.push({ cat, selector: s })
  }
  if (selectors.length === 0) return []

  const unions = selectors
    .map(({ selector }) => `${selector}(around:${radius},${lat},${lng});`)
    .join('\n  ')

  // Overpass's own timeout — kept short so a slow mirror gives up server-side
  // before our per-mirror fetch timeout kills the connection.
  const query = `[out:json][timeout:5];
(
  ${unions}
);
out center tags 100;`

  // Race all mirrors in parallel. The first one that returns parseable JSON
  // wins. Sequential fallback used to blow Vercel's 10s function budget
  // when a mirror hung — parallelizing keeps worst-case at a single timeout.
  const elements = await raceOverpass(query, timeoutMs)
  if (elements === null) return null

  const results = elements
    .map((el) => {
      const tags = el.tags ?? {}
      const name = tags.name || tags['name:en']
      if (!name) return null
      const lat = el.lat ?? el.center?.lat
      const lon = el.lon ?? el.center?.lon
      if (lat == null || lon == null) return null

      const cat = categorizeOsm(tags)
      if (!cat || !enabled.has(cat)) return null

      const website =
        tags.website ||
        tags['contact:website'] ||
        tags.url ||
        null

      const ohRaw = tags.opening_hours ?? null
      const { openingHours, isOpenNow } = parseOpeningHours(ohRaw)

      return {
        id: `osm_${el.type[0]}${el.id}`,
        name,
        category: cat,
        categoryIcon: CATEGORY_ICON[cat],
        lat,
        lng: lon,
        wikiTitle: null,
        wikiSummary: null,
        websiteUrl: website,
        openingHours,
        isOpenNow,
        source: 'osm' as const,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  return results
}

/**
 * Fire the query at every Overpass mirror simultaneously and resolve with
 * the first one that returns real JSON. Returns null if all fail/timeout.
 *
 * Why: sequential fallback blew the 10s serverless budget whenever the
 * first mirror hung. Overpass is chronically flaky — racing costs a bit
 * of upstream load but makes us resilient to any single mirror being down.
 */
async function raceOverpass(
  query: string,
  timeoutMs: number,
): Promise<Array<{
  type: 'node' | 'way' | 'relation'
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}> | null> {
  type El = {
    type: 'node' | 'way' | 'relation'
    id: number
    lat?: number
    lon?: number
    center?: { lat: number; lon: number }
    tags?: Record<string, string>
  }

  const attempts = OVERPASS_ENDPOINTS.map(async (endpoint): Promise<El[]> => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': APP_IDENTITY, 'Content-Type': 'text/plain' },
        body: query,
        signal: ctrl.signal,
      })
      if (!r.ok) throw new Error(`${endpoint} -> ${r.status}`)
      const text = await r.text()
      // Overpass HTML error pages ("server too busy") come back at 200.
      if (text.trimStart().startsWith('<')) throw new Error('html response')
      const parsed = JSON.parse(text) as { elements?: El[] }
      return parsed.elements ?? []
    } finally {
      clearTimeout(timer)
    }
  })

  try {
    return await Promise.any(attempts)
  } catch {
    // AggregateError — every mirror failed.
    return null
  }
}

function categorizeOsm(tags: Record<string, string>): Category | null {
  if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.leisure === 'nature_reserve') return 'park'
  if (tags.tourism === 'museum' || tags.tourism === 'gallery' || tags.amenity === 'arts_centre') return 'museum'
  if (tags.amenity === 'place_of_worship') return 'religion'
  if (tags.tourism === 'artwork') return 'art'
  if (tags.amenity === 'library') return 'library'
  if (tags.amenity === 'restaurant' || tags.amenity === 'cafe' || tags.amenity === 'fast_food') return 'food'
  if (tags.amenity === 'bar' || tags.amenity === 'pub' || tags.amenity === 'nightclub') return 'nightlife'
  return null
}

// ─── Dedupe / enrich ───────────────────────────────────────────────────────

type LiteP = Omit<
  Poi,
  'distanceMiles' | 'distanceMeters' | 'bearingDegrees' | 'walkMinutes'
>

/**
 * Drop near-duplicate POIs. Two results collapse if they are within
 * DEDUP_RADIUS_M meters AND their names match. Wikipedia wins on ties.
 * Two Wikipedia pages are never duplicates. A Wikipedia page and a place
 * need the same name; two places only need similar ones.
 */
function dedupe(items: LiteP[]): LiteP[] {
  const kept: LiteP[] = []
  for (const item of items) {
    const dupIdx = kept.findIndex(
      (k) =>
        !(k.source === 'wikipedia' && item.source === 'wikipedia') &&
        haversine(k.lat, k.lng, item.lat, item.lng) < DEDUP_RADIUS_M &&
        (k.source === item.source
          ? namesLikelySame(k.name, item.name)
          : plainName(k.name) === plainName(item.name)),
    )
    if (dupIdx === -1) {
      kept.push(item)
    } else if (item.source === 'wikipedia' && kept[dupIdx].source === 'osm') {
      kept[dupIdx] = item
    }
  }
  return kept
}

/** Lowercase, without accents or punctuation. */
function plainName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

function namesLikelySame(a: string, b: string): boolean {
  const na = a.toLowerCase().replace(/[^a-z0-9]/g, '')
  const nb = b.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!na || !nb) return false
  if (na === nb) return true
  if (na.includes(nb) || nb.includes(na)) return true
  // Share first 6 chars
  const headLen = 6
  if (na.length >= headLen && nb.length >= headLen && na.slice(0, headLen) === nb.slice(0, headLen)) {
    return true
  }
  return false
}

function enrichDistance(p: LiteP, userLat: number, userLng: number): Poi {
  const distanceMeters = haversine(userLat, userLng, p.lat, p.lng)
  return {
    ...p,
    distanceMeters: Math.round(distanceMeters),
    distanceMiles: Math.round((distanceMeters / MILES_TO_METERS) * 100) / 100,
    bearingDegrees: Math.round(bearing(userLat, userLng, p.lat, p.lng)),
    walkMinutes: Math.max(1, Math.round(distanceMeters / WALK_METERS_PER_MINUTE)),
  }
}

function parseCategories(raw: unknown): Set<Category> {
  if (typeof raw !== 'string' || !raw.trim()) {
    // Default to all 8 categories — matches the client's
    // DEFAULT_SETTINGS so the server response is consistent whether the
    // client sends `categories=` or relies on the server fallback.
    // Field-test 2026-04-25 surfaced that the prior 5-category default
    // silently dropped art/library/nightlife results.
    return new Set(ALL_CATEGORIES)
  }
  const set = new Set<Category>()
  for (const token of raw.split(',').map((s) => s.trim().toLowerCase())) {
    if ((ALL_CATEGORIES as string[]).includes(token)) {
      set.add(token as Category)
    }
  }
  return set
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(Math.max(n, lo), hi)
}

// Rounds a coordinate to 2 decimal places (~1km precision) so server logs
// don't retain full-precision user location tied to a timestamp. Used only
// by the diagnostic log line above — not for any distance/geo calculations.
export function roundCoord(n: number): number {
  return Math.round(n * 100) / 100
}

function parseOpeningHours(raw: string | null): {
  openingHours: string | null
  isOpenNow: boolean | null
} {
  if (!raw) return { openingHours: null, isOpenNow: null }
  try {
    const oh = new OpeningHoursParser(raw, null, { mode: 0 })
    return { openingHours: raw, isOpenNow: oh.getState() }
  } catch {
    return { openingHours: raw, isOpenNow: null }
  }
}

function truncateSummary(s: string | null, max = 280): string | null {
  if (!s) return null
  const cleaned = s.replace(/\s+/g, ' ').trim()
  if (cleaned.length <= max) return cleaned
  const slice = cleaned.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  return (lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice) + '..'
}
