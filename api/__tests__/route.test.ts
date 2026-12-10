import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import handler from '../route.js'
import { APP_IDENTITY } from '../_lib/identity.js'

beforeEach(() => {
  vi.stubEnv('ORS_API_KEY', 'test')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

// Matches the mocking convention in poi.test.ts.
function mockReqRes() {
  const req = {
    method: 'GET',
    query: { fromLat: '40.74', fromLng: '-73.98', toLat: '40.75', toLng: '-73.97' },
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

function stubUpstream(status = 200) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(
      JSON.stringify({
        features: [
          {
            geometry: { type: 'LineString', coordinates: [[-73.98, 40.74], [-73.97, 40.75]] },
            properties: {
              summary: { distance: 100, duration: 80 },
              segments: [
                {
                  distance: 100,
                  duration: 80,
                  steps: [
                    { distance: 100, duration: 80, type: 11, instruction: 'Head north', way_points: [0, 1] },
                  ],
                },
              ],
            },
          },
        ],
      }),
      { status },
    ),
  )
}

describe('route handler', () => {
  it('calls the current routing host', async () => {
    const spy = stubUpstream()
    const { req, res } = mockReqRes()
    await handler(req, res)
    expect(spy.mock.calls[0][0]).toBe(
      'https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson',
    )
  })

  it('identifies the app without personal contact', async () => {
    const spy = stubUpstream()
    const { req, res } = mockReqRes()
    await handler(req, res)
    const sent = new Headers(spy.mock.calls[0][1]?.headers).get('User-Agent')
    expect(sent).toBe(APP_IDENTITY)
    expect(sent).not.toContain('@')
  })

  it('maps a successful route', async () => {
    stubUpstream()
    const { req, res } = mockReqRes()
    await handler(req, res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toMatchObject({
      totalDistanceMeters: 100,
      geometry: [[40.74, -73.98], [40.75, -73.97]],
    })
  })

  it('reports a retired upstream as 502', async () => {
    stubUpstream(410)
    const { req, res } = mockReqRes()
    await handler(req, res)
    expect(res.statusCode).toBe(502)
  })
})
