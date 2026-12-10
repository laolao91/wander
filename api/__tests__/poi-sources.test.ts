import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { VercelRequest, VercelResponse } from '@vercel/node'

const store = new Map<string, { savedAt: number; places: unknown[] }>()
vi.mock('@vercel/functions', () => ({
  getCache: () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: { savedAt: number; places: unknown[] }) => void store.set(k, v),
  }),
}))

const { default: handler } = await import('../poi.js')

type Item = { name: string; category: string; distanceMeters: number; isOpenNow: boolean | null }
type Reply = { items: Item[]; degraded?: boolean }

const CAFE = { name: 'Cafe', lat: 40.7001, lon: -73.9, place_id: 'c', categories: ['catering.cafe'] }
const OSM_PARK = { type: 'node', id: 1, lat: 40.7001, lon: -73.9, tags: { name: 'OSM Park', leisure: 'park' } }

let geoapify: () => Response
let overpass: () => Response
let wikipedia: () => Response
let spy: ReturnType<typeof vi.spyOn>

const geo = (...places: object[]) => () =>
  new Response(JSON.stringify({ features: places.map((properties) => ({ properties })) }))
const osm = (...elements: object[]) => () => new Response(JSON.stringify({ elements }))
const wiki = (...pages: object[]) => () => new Response(JSON.stringify({ query: { pages } }))
const broken = (status: number) => () => new Response('busy', { status })

beforeEach(() => {
  store.clear()
  vi.stubEnv('GEOAPIFY_API_KEY', 'test')
  geoapify = geo(CAFE)
  overpass = osm(OSM_PARK)
  wikipedia = wiki()
  spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const host = new URL(String(url)).host
    if (host === 'api.geoapify.com') return geoapify()
    if (host.endsWith('wikipedia.org')) return wikipedia()
    return overpass()
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function ask(query: Record<string, string> = {}) {
  const headers: Record<string, string> = {}
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) { this.statusCode = code; return this },
    setHeader(k: string, v: string) { headers[k] = v; return this },
    json(b: unknown) { this.body = b; return this },
    end() { return this },
  }
  await handler(
    { method: 'GET', headers: {}, query: { lat: '40.7', lng: '-73.9', radius: '0.5', client: '1.13.3', ...query } } as unknown as VercelRequest,
    res as unknown as VercelResponse,
  )
  const body = res.body as Reply
  return { status: res.statusCode, headers, degraded: body.degraded, items: body.items, names: body.items.map((i) => i.name) }
}

const calls = (part: string) => spy.mock.calls.filter((c: unknown[]) => new URL(String(c[0])).host.includes(part)).length

describe('place sources', () => {
  it.each([undefined, '', '1.13.2', '1.9.9', 'nonsense'])('client %s keeps the old source', async (client) => {
    const { names } = await ask(client === undefined ? { client: undefined as unknown as string } : { client })
    expect(calls('geoapify')).toBe(0)
    expect(names).toEqual(['OSM Park'])
  })

  it.each(['1.13.3', '1.14.0', '2.0.0'])('client %s uses Geoapify', async (client) => {
    const { names, degraded } = await ask({ client })
    expect(names).toEqual(['Cafe'])
    expect(degraded).toBeUndefined()
    expect(calls('overpass')).toBe(0)
  })

  it('does not call Geoapify for landmarks alone', async () => {
    await ask({ categories: 'landmark' })
    expect(calls('geoapify')).toBe(0)
  })

  it('reuses a fresh saved result', async () => {
    await ask()
    const { names } = await ask()
    expect(calls('geoapify')).toBe(1)
    expect(names).toEqual(['Cafe'])
  })

  it('falls back to an older saved result when the daily limit is reached', async () => {
    await ask()
    for (const entry of store.values()) entry.savedAt -= 25 * 3_600_000
    geoapify = broken(429)
    const { status, names, degraded } = await ask()
    expect(status).toBe(200)
    expect(names).toEqual(['Cafe'])
    expect(degraded).toBe(true)
    expect(calls('overpass')).toBe(0)
  })

  it('falls back to Overpass when nothing is saved', async () => {
    geoapify = broken(429)
    const { names, degraded, headers } = await ask()
    expect(names).toEqual(['OSM Park'])
    expect(degraded).toBe(true)
    expect(headers['Cache-Control']).toBe('no-store')
  })

  it('falls back to landmarks when every place source fails', async () => {
    geoapify = broken(500)
    overpass = broken(504)
    wikipedia = wiki({ pageid: 1, title: 'Tower', coordinates: [{ lat: 40.7, lon: -73.9 }] })
    const { status, names, degraded } = await ask()
    expect(status).toBe(200)
    expect(names).toEqual(['Tower'])
    expect(degraded).toBe(true)
  })

  it('marks missing landmarks as degraded', async () => {
    wikipedia = broken(500)
    const { names, degraded } = await ask()
    expect(names).toEqual(['Cafe'])
    expect(degraded).toBe(true)
  })

  it('does not treat a genuinely empty area as an outage', async () => {
    geoapify = geo()
    const { items, degraded, headers } = await ask()
    expect(items).toEqual([])
    expect(degraded).toBeUndefined()
    expect(headers['Cache-Control']).toContain('s-maxage')
  })

  it("uses each user's own distance, not the first user's", async () => {
    const a = await ask({ lat: '40.7000' })
    const b = await ask({ lat: '40.7004' })
    expect(calls('geoapify')).toBe(1)
    expect(a.items[0].distanceMeters).toBe(11)
    expect(b.items[0].distanceMeters).toBe(33)
  })

  it('never guesses open now, because the server does not know the local time', async () => {
    geoapify = geo({ ...CAFE, opening_hours: 'Mo-Su 08:00-18:00' })
    expect((await ask()).items[0]).toMatchObject({ isOpenNow: null, openingHours: 'Mo-Su 08:00-18:00' })
  })

  it.each([[[null]], [[{ name: 5 }]], [['text']]])('survives damaged saved places %o', async (places) => {
    await ask()
    for (const entry of store.values()) entry.places = places
    wikipedia = wiki({ pageid: 1, title: 'Tower', coordinates: [{ lat: 40.7, lon: -73.9 }] })
    const { status, names } = await ask()
    expect(status).toBe(200)
    expect(names).toContain('Tower')
  })

  it('tries Overpass when the older saved result is empty', async () => {
    geoapify = geo()
    await ask()
    for (const entry of store.values()) entry.savedAt -= 25 * 3_600_000
    geoapify = broken(429)
    expect((await ask()).names).toEqual(['OSM Park'])
  })

  it("drops places beyond the user's own radius", async () => {
    geoapify = geo(CAFE, { ...CAFE, name: 'Far', place_id: 'f', lat: 40.7077 })
    expect((await ask()).names).toEqual(['Cafe'])
  })

  it('merges a landmark and a place only when the names match', async () => {
    const at = { lat: 40.7, lon: -73.9 }
    wikipedia = wiki(
      { pageid: 1, title: 'Times Square', coordinates: [at] },
      { pageid: 2, title: 'Café Rosé', coordinates: [at] },
    )
    geoapify = geo(
      { ...CAFE, ...at, name: 'Times Square Diner', place_id: 'd' },
      { ...CAFE, ...at, name: 'Cafe Rose', place_id: 'r' },
    )
    expect((await ask()).names.sort()).toEqual(['Café Rosé', 'Times Square', 'Times Square Diner'])
  })
})
