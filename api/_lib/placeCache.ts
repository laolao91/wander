import { getCache } from '@vercel/functions'
import type { PlaceQuery, RawPlace } from './geoapify.js'

const FRESH_MS = 24 * 3_600_000
const KEEP_SECONDS = 7 * 24 * 3600
// A slow cache must not eat the time needed to fetch real results.
const WAIT_MS = 500

type Entry = { savedAt: number; places: RawPlace[] }

/** The roughly 100 m square a point falls in. */
export function areaOf(lat: number, lng: number): { lat: number; lng: number } {
  const round = (n: number) => Math.round(n * 1000) / 1000
  return { lat: round(lat), lng: round(lng) }
}

/** Expects `lat`/`lng` already passed through `areaOf`. */
export function cacheKey(q: PlaceQuery): string {
  const categories = [...q.categories].sort().join(',')
  return `wander:places:v2:${q.lat}:${q.lng}:${Math.round(q.radiusM)}:${categories}:${q.lang}`
}

export async function readPlaces(key: string): Promise<{ places: RawPlace[]; fresh: boolean } | null> {
  const entry = (await quietly(() => getCache().get(key))) as Entry | null | undefined
  if (!entry || typeof entry !== 'object' || !Array.isArray(entry.places)) return null
  return { places: entry.places, fresh: Date.now() - entry.savedAt < FRESH_MS }
}

export async function savePlaces(key: string, places: RawPlace[]): Promise<void> {
  const entry: Entry = { savedAt: Date.now(), places }
  // Without a name, Vercel displays the key, which holds a location.
  await quietly(() => getCache().set(key, entry, { ttl: KEEP_SECONDS, name: 'places' }))
}

/** The cache is a bonus: errors and slowness become null. */
async function quietly<T>(task: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      task(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), WAIT_MS)
      }),
    ])
  } catch (err) {
    console.warn('[placeCache] unavailable', err instanceof Error ? err.message : err)
    return null
  } finally {
    clearTimeout(timer)
  }
}
