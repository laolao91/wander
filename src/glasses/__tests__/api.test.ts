import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchPois } from '../api'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function requestedUrl() {
  const spy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => new Response(JSON.stringify({ items: [], hasMore: false })))
  await fetchPois({ lat: 1, lng: 2 })
  return new URL(String(spy.mock.calls[0][0]), 'http://localhost')
}

describe('fetchPois', () => {
  const reply = (body: object) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body)))

  it('treats an empty answer during an outage as a failure, not an empty area', async () => {
    reply({ items: [], hasMore: false, degraded: true })
    await expect(fetchPois({ lat: 1, lng: 2 })).rejects.toThrow()
  })

  it('accepts an empty later page during an outage', async () => {
    reply({ items: [], hasMore: false, degraded: true })
    await expect(fetchPois({ lat: 1, lng: 2, offset: 20 })).resolves.toMatchObject({ items: [] })
  })

  it('accepts a genuinely empty area', async () => {
    reply({ items: [], hasMore: false })
    await expect(fetchPois({ lat: 1, lng: 2 })).resolves.toMatchObject({ items: [] })
  })

  it('sends the app version', async () => {
    vi.stubGlobal('__APP_VERSION__', '1.13.3')
    expect((await requestedUrl()).searchParams.get('client')).toBe('1.13.3')
  })

  it('works when the version is unknown', async () => {
    expect((await requestedUrl()).searchParams.has('client')).toBe(false)
  })
})
