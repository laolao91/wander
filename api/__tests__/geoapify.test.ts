import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { searchGeoapify } from '../_lib/geoapify.js'
import { ALL_CATEGORIES, type Category } from '../_lib/category.js'

const fixture = readFileSync(new URL('./fixtures/geoapify.json', import.meta.url), 'utf8')
const KEY = 'secret-key'
const query = (categories: Category[] = ALL_CATEGORIES) => ({
  lat: 40.76, lng: -73.83, radiusM: 900, categories: new Set(categories), lang: 'cz',
})

beforeEach(() => vi.stubEnv('GEOAPIFY_API_KEY', KEY))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

const stub = (body: string, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(body, { status }))

describe('searchGeoapify', () => {
  it('asks for the nearest 60 places in the circle', async () => {
    const spy = stub(fixture)
    await searchGeoapify(query(['food', 'landmark']))
    const url = new URL(String(spy.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v2/places')
    expect(url.searchParams.get('filter')).toBe('circle:-73.83,40.76,900')
    expect(url.searchParams.get('bias')).toBe('proximity:-73.83,40.76')
    expect(url.searchParams.get('limit')).toBe('60')
    expect(url.searchParams.get('lang')).toBe('cs')
    expect(url.searchParams.get('categories')).toBe(
      'catering.restaurant,catering.cafe,catering.fast_food',
    )
  })

  it('maps places and drops the ones Wander cannot show', async () => {
    stub(fixture)
    expect(await searchGeoapify(query())).toEqual([
      { id: 'osm_n111', name: 'Corner Cafe', category: 'food', lat: 40.7597, lng: -73.8301, websiteUrl: 'https://cafe.example', hoursRaw: 'Mo-Su 08:00-18:00' },
      { id: 'osm_w222', name: 'Town Museum Garden', category: 'park', lat: 40.7601, lng: -73.8302, websiteUrl: 'https://museum.example', hoursRaw: '24/7' },
      { id: 'geo_abc4', name: 'Rooftop Bar', category: 'nightlife', lat: 40.7603, lng: -73.8304, websiteUrl: null, hoursRaw: null },
    ])
  })

  it('never returns a category the user turned off', async () => {
    stub(fixture)
    const places = await searchGeoapify(query(['museum']))
    expect(places.map((p) => [p.name, p.category])).toEqual([['Town Museum Garden', 'museum']])
  })

  it.each([401, 429, 500])('throws on HTTP %i without revealing the key', async (status) => {
    stub('{}', status)
    await expect(searchGeoapify(query())).rejects.toThrow(String(status))
  })

  it('drops places whose name is not text', async () => {
    stub(JSON.stringify({ features: [{ properties: { name: 5, lat: 1, lon: 2, place_id: 'x', categories: ['leisure.park'] } }, null] }))
    expect(await searchGeoapify(query())).toEqual([])
  })

  it('throws on a web page', async () => {
    stub('<html>')
    await expect(searchGeoapify(query())).rejects.toThrow()
  })

  it('throws when the answer has no places list', async () => {
    stub('{}')
    await expect(searchGeoapify(query())).rejects.toThrow()
  })

  it('throws when the key is missing', async () => {
    vi.stubEnv('GEOAPIFY_API_KEY', '')
    const spy = stub(fixture)
    await expect(searchGeoapify(query())).rejects.toThrow()
    expect(spy).not.toHaveBeenCalled()
  })

  it('gives up after 3 seconds', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    )
    const result = expect(searchGeoapify(query())).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(3000)
    await result
  })

  it('keeps the key out of error messages', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      throw new Error(`failed: ${String(url)}`)
    })
    const err = await searchGeoapify(query()).catch((e: Error) => e)
    expect((err as Error).message).not.toContain(KEY)
  })
})
