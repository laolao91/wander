import { describe, it, expect, vi, afterEach } from 'vitest'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import handler from '../poi.js'

// Safety net: if an assertion inside a test throws before its own
// `fetchSpy.mockRestore()` runs, this still prevents the spy from leaking
// into the next test.
afterEach(() => {
  vi.restoreAllMocks()
})

// Matches the mocking convention used in api/__tests__/paginate.test.ts's
// "wiki handler" describe block.
function mockReqRes(query: Record<string, string>) {
  const req = {
    method: 'GET',
    query,
    headers: {},
  } as unknown as VercelRequest

  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code
      return this
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value
      return this
    },
    json(payload: unknown) {
      this.body = payload
      return this
    },
    end() {
      return this
    },
  }

  return { req, res: res as unknown as VercelResponse & typeof res }
}

type PoiBody = {
  items: Array<{ category: string; name: string; websiteUrl: string | null }>
  hasMore: boolean
}

describe('poi handler wikipedia language mapping', () => {
  // `categories=landmark` only, so wantsOverpass is false and fetchOverpass
  // is never invoked — isolates the fetch mock to the Wikipedia geosearch
  // call alone.
  it('maps gr -> el.wikipedia.org for the geosearch fetch and POI websiteUrl', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = url.toString()
      expect(u).toContain('https://el.wikipedia.org/')
      expect(u).not.toContain('gr.wikipedia.org')
      return {
        ok: true,
        json: async () => ({
          query: {
            pages: [
              {
                pageid: 1,
                title: 'Acropolis',
                extract: 'An ancient citadel.',
                coordinates: [{ lat: 40.71, lon: -73.9 }],
              },
            ],
          },
        }),
      } as Response
    })

    const { req, res } = mockReqRes({
      lat: '40.7',
      lng: '-73.9',
      categories: 'landmark',
      lang: 'gr',
    })
    await handler(req, res)

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(res.statusCode).toBe(200)
    const body = res.body as PoiBody
    expect(body.items).toHaveLength(1)
    expect(body.items[0].websiteUrl).toContain('el.wikipedia.org')
    expect(body.items[0].websiteUrl).not.toContain('gr.wikipedia.org')

    fetchSpy.mockRestore()
  })

  it('maps cz -> cs.wikipedia.org for the geosearch fetch and POI websiteUrl', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = url.toString()
      expect(u).toContain('https://cs.wikipedia.org/')
      expect(u).not.toContain('cz.wikipedia.org')
      return {
        ok: true,
        json: async () => ({
          query: {
            pages: [
              {
                pageid: 2,
                title: 'Prague_Castle',
                extract: 'A castle complex.',
                coordinates: [{ lat: 40.71, lon: -73.9 }],
              },
            ],
          },
        }),
      } as Response
    })

    const { req, res } = mockReqRes({
      lat: '40.7',
      lng: '-73.9',
      categories: 'landmark',
      lang: 'cz',
    })
    await handler(req, res)

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(res.statusCode).toBe(200)
    const body = res.body as PoiBody
    expect(body.items).toHaveLength(1)
    expect(body.items[0].websiteUrl).toContain('cs.wikipedia.org')
    expect(body.items[0].websiteUrl).not.toContain('cz.wikipedia.org')

    fetchSpy.mockRestore()
  })

  it('leaves unmapped languages (e.g. en) unchanged', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = url.toString()
      expect(u).toContain('https://en.wikipedia.org/')
      return {
        ok: true,
        json: async () => ({ query: { pages: [] } }),
      } as Response
    })

    const { req, res } = mockReqRes({
      lat: '40.7',
      lng: '-73.9',
      categories: 'landmark',
      lang: 'en',
    })
    await handler(req, res)

    expect(res.statusCode).toBe(200)
    fetchSpy.mockRestore()
  })
})

describe('poi handler resilience to a failing wikipedia source', () => {
  // A real Wikipedia outage (unrelated to language codes) should degrade
  // gracefully — the wiki-sourced `landmark` category comes back empty,
  // but OSM-sourced categories (and the request as a whole) still succeed.
  // Before this fix, fetchWikipedia's rejection propagated through the
  // handler's top-level Promise.all and 502'd the entire request.
  it('degrades to OSM-only results (no 502) when the wikipedia fetch throws', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = url.toString()
      if (u.includes('wikipedia.org')) {
        // Simulates the DNS-level failure independently verified for
        // gr.wikipedia.org (or any other Wikipedia outage/network error).
        throw new Error('getaddrinfo ENOTFOUND gr.wikipedia.org')
      }
      if (u.includes('overpass')) {
        return {
          ok: true,
          text: async () =>
            JSON.stringify({
              elements: [
                {
                  type: 'node',
                  id: 1,
                  lat: 40.71,
                  lon: -73.9,
                  tags: { name: 'Test Park', leisure: 'park' },
                },
              ],
            }),
        } as Response
      }
      throw new Error(`unexpected fetch: ${u}`)
    })

    const { req, res } = mockReqRes({
      lat: '40.7',
      lng: '-73.9',
      categories: 'landmark,park',
      lang: 'gr',
    })
    await handler(req, res)

    // The request as a whole must succeed even though the wikipedia
    // source failed outright.
    expect(res.statusCode).toBe(200)
    const body = res.body as PoiBody
    expect(body.items.some((p) => p.category === 'park' && p.name === 'Test Park')).toBe(true)
    // No landmark items since the only wikipedia-sourced category failed.
    expect(body.items.some((p) => p.category === 'landmark')).toBe(false)

    fetchSpy.mockRestore()
  })
})

describe('poi handler wikipedia completeness', () => {
  type Page = {
    pageid: number
    title: string
    description?: string
    extract?: string
    coordinates: Array<{ lat: number; lon: number }>
  }
  const page = (pageid: number, extra: Partial<Page> = {}): Page => ({
    pageid,
    title: `Place ${pageid}`,
    coordinates: [{ lat: 40.7 + pageid / 1000, lon: -73.9 }],
    ...extra,
  })
  const CONTINUE = { excontinue: 20, continue: '||coordinates|description' }

  type Body = { items: Array<{ name: string; wikiSummary: string | null }> }

  async function run(replies: Array<object | Error>) {
    const queue = [...replies]
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const reply = queue.shift()
      if (!reply || reply instanceof Error) throw reply ?? new Error('unexpected fetch')
      return new Response(JSON.stringify(reply))
    })
    const { req, res } = mockReqRes({ lat: '40.7', lng: '-73.9', categories: 'landmark', lang: 'en' })
    await handler(req, res)
    const urls = spy.mock.calls.map((c) => new URL(String(c[0])))
    return { status: res.statusCode, items: (res.body as Body).items, urls }
  }

  it('asks for all coordinates and descriptions', async () => {
    const { urls } = await run([{ query: { pages: [page(1)] } }])
    const q = urls[0].searchParams
    expect(q.get('colimit')).toBe('max')
    expect(q.get('exlimit')).toBe('max')
    expect(q.get('prop')).toBe('coordinates|extracts|description')
  })

  it('fetches remaining summaries', async () => {
    const { items, urls } = await run([
      { continue: CONTINUE, query: { pages: [page(1, { extract: 'One.' }), page(2)] } },
      { query: { pages: [page(1), page(2, { extract: 'Two.' })] } },
    ])
    expect(urls[1].searchParams.get('excontinue')).toBe('20')
    expect(urls[1].searchParams.get('continue')).toBe('||coordinates|description')
    expect(items.map((i) => i.wikiSummary)).toEqual(['One.', 'Two.'])
  })

  it('keeps places when the second request fails', async () => {
    const { status, items } = await run([
      { continue: CONTINUE, query: { pages: [page(1, { extract: 'One.' }), page(2)] } },
      new Error('network down'),
    ])
    expect(status).toBe(200)
    expect(items.map((i) => i.wikiSummary)).toEqual(['One.', null])
  })

  it('makes one request when there is no continue', async () => {
    const { urls } = await run([{ query: { pages: [page(1)] } }])
    expect(urls).toHaveLength(1)
  })

  it('drops broadcasters, keeps undescribed pages', async () => {
    const { items } = await run([
      { query: { pages: [page(1, { description: 'Radio station in New York City' }), page(2)] } },
    ])
    expect(items.map((i) => i.name)).toEqual(['Place 2'])
  })
})
