import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Category } from '../_lib/category.js'
import type { RawPlace } from '../_lib/geoapify.js'

const store = new Map<string, unknown>()
const set = vi.fn(async (key: string, value: unknown, _options?: { ttl?: number; name?: string }) => void store.set(key, value))
const get = vi.fn(async (key: string) => store.get(key))
vi.mock('@vercel/functions', () => ({ getCache: () => ({ get, set }) }))

const { areaOf, cacheKey, readPlaces, savePlaces } = await import('../_lib/placeCache.js')

const HOUR = 3_600_000
const places: RawPlace[] = [
  { id: 'osm_n1', name: 'Cafe', category: 'food', lat: 1, lng: 2, websiteUrl: null, hoursRaw: null },
]
const query = (over: object = {}) => ({
  ...areaOf(40.75962, -73.83003),
  radiusM: 900,
  categories: new Set<Category>(['food', 'park']),
  lang: 'en',
  ...over,
})

beforeEach(() => {
  vi.useFakeTimers()
  store.clear()
})
afterEach(() => vi.useRealTimers())

describe('placeCache', () => {
  it('shares a key between nearby points', () => {
    // About 30 m apart, inside one cell.
    expect(cacheKey(query())).toBe(cacheKey(query(areaOf(40.75988, -73.83003))))
    expect(cacheKey(query())).not.toBe(cacheKey(query(areaOf(40.77, -73.83))))
  })

  it('ignores category order', () => {
    expect(cacheKey(query())).toBe(cacheKey(query({ categories: new Set(['park', 'food']) })))
  })

  it.each([{ radiusM: 500 }, { lang: 'fr' }, { categories: new Set(['food']) }])(
    'separates %o',
    (over) => {
      expect(cacheKey(query(over))).not.toBe(cacheKey(query()))
    },
  )

  it('is fresh for a day and kept for a week', async () => {
    await savePlaces('k', places)
    expect(set.mock.calls.at(-1)?.[2]).toMatchObject({ ttl: 7 * 24 * 3600 })
    vi.advanceTimersByTime(23 * HOUR)
    expect(await readPlaces('k')).toEqual({ places, fresh: true })
    vi.advanceTimersByTime(2 * HOUR)
    expect(await readPlaces('k')).toEqual({ places, fresh: false })
  })

  it('does not reveal locations in the display name', async () => {
    await savePlaces(cacheKey(query()), places)
    expect(set.mock.calls.at(-1)?.[2]?.name).toBe('places')
  })

  it('returns null when nothing usable is saved', async () => {
    expect(await readPlaces('missing')).toBeNull()
    store.set('odd', 'text')
    expect(await readPlaces('odd')).toBeNull()
  })

  it('survives a broken cache', async () => {
    get.mockRejectedValueOnce(new Error('down'))
    set.mockRejectedValueOnce(new Error('down'))
    expect(await readPlaces('k')).toBeNull()
    await expect(savePlaces('k', places)).resolves.toBeUndefined()
  })

  it('does not wait on a hung cache', async () => {
    get.mockImplementationOnce(() => new Promise(() => {}))
    const result = readPlaces('k')
    await vi.advanceTimersByTimeAsync(500)
    expect(await result).toBeNull()
  })
})
