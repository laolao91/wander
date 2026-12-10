import { describe, it, expect } from 'vitest'
import { evaluate, checkUrl, foodPath } from '../../scripts/check-live.mjs'

const JSON_TYPE = 'application/json; charset=utf-8'
const poiBody = (names: string[]) => JSON.stringify({ items: names.map((name) => ({ name })) })
const places = (n: number) => Array.from({ length: n }, (_, i) => `Place ${i}`)

describe('live check', () => {
  it.each([
    ['route', JSON_TYPE, JSON.stringify({ steps: [{}] })],
    ['poi', JSON_TYPE, poiBody(['Empire State Building', ...places(10)])],
    ['food', JSON_TYPE, poiBody(['Cafe'])],
    ['wiki', JSON_TYPE, JSON.stringify({ pages: ['text'] })],
    ['map', 'image/png', ''],
  ] as const)('%s passes on a healthy reply', (name, type, body) => {
    expect(evaluate(name, 200, type, body).ok).toBe(true)
  })

  it.each([
    ['route', 'no steps', JSON.stringify({ steps: [] })],
    ['poi', 'building missing', poiBody(places(11))],
    ['poi', 'radio station present', poiBody(['Empire State Building', 'WAXQ', ...places(10)])],
    ['poi', 'only ten places', poiBody(['Empire State Building', ...places(9)])],
    ['food', 'empty', poiBody([])],
    ['food', 'running on backups', JSON.stringify({ items: [{ name: 'Cafe' }], degraded: true })],
    ['wiki', 'no pages', JSON.stringify({ pages: [] })],
    ['map', 'not an image', '{}'],
  ] as const)('%s fails: %s', (name, _why, body) => {
    expect(evaluate(name, 200, JSON_TYPE, body).ok).toBe(false)
  })

  it('fails when every map tile is the same placeholder image', () => {
    expect(evaluate('map', 200, 'image/png', 'SAME', 'SAME').ok).toBe(false)
    expect(evaluate('map', 200, 'image/png', 'ONE', 'TWO').ok).toBe(true)
  })

  it('never asks for the same address twice, so cached answers cannot hide an outage', () => {
    const base = 'https://example.test'
    expect(checkUrl(base, '/api/wiki?title=X')).not.toBe(checkUrl(base, '/api/wiki?title=X'))
  })

  it('checks food in a different spot each time, so saved results cannot hide an outage', () => {
    const spots = Array.from({ length: 20 }, () => {
      const q = new URL(foodPath(), 'https://example.test').searchParams
      expect(Math.abs(Number(q.get('lat')) - 40.7596)).toBeLessThanOrEqual(0.01)
      return q.get('lat')
    })
    expect(new Set(spots).size).toBeGreaterThan(1)
  })

  it('fails on an error status and says which', () => {
    const result = evaluate('route', 502, JSON_TYPE, '{}')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('502')
  })

  it.each(['route', 'poi', 'food', 'wiki'] as const)('%s fails cleanly on a web page', (name) => {
    expect(evaluate(name, 200, 'text/html', '<html>').ok).toBe(false)
  })
})
