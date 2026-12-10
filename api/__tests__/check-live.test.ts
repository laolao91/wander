import { describe, it, expect } from 'vitest'
import { evaluate } from '../../scripts/check-live.mjs'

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
    ['wiki', 'no pages', JSON.stringify({ pages: [] })],
    ['map', 'not an image', '{}'],
  ] as const)('%s fails: %s', (name, _why, body) => {
    expect(evaluate(name, 200, JSON_TYPE, body).ok).toBe(false)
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
