/**
 * Tests for `mapsUrl` / `isAndroidHost` — the "Open in Maps" link builder.
 *
 * Google's Maps page redirects Android WebViews to an `intent://` URL that
 * the EvenHub host's WebView can't parse (net::ERR_UNKNOWN_URL_SCHEME —
 * confirmed on real hardware, see HANDOFF_v1.12.md Task 20). Android hosts
 * get an OpenStreetMap pin-drop URL instead, which has no app-handoff
 * redirect. Every other host (iOS, desktop, or no `navigator` at all, as in
 * this suite's default `node` test environment) must keep the exact same
 * Google Maps URL as before — that's what "unaffected" means for iOS.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'
import { isAndroidHost, mapsUrl } from '../utils/mapsUrl'
import type { Poi } from '../../glasses/api'

function makePoi(overrides: Partial<Poi> = {}): Poi {
  return {
    id: 'test-1',
    name: 'Test POI',
    category: 'landmark',
    categoryIcon: '★',
    lat: 40.7128,
    lng: -74.006,
    distanceMeters: 100,
    distanceMiles: 0.06,
    bearingDegrees: 90,
    walkMinutes: 2,
    wikiTitle: null,
    wikiSummary: null,
    websiteUrl: null,
    source: 'osm',
    openingHours: null,
    isOpenNow: null,
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('isAndroidHost', () => {
  it('is false with no navigator global (this suite\'s default node env)', () => {
    expect(isAndroidHost()).toBe(false)
  })

  it('is true for an Android WebView user agent', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36; wv',
    })
    expect(isAndroidHost()).toBe(true)
  })

  it('is false for an iOS user agent', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    })
    expect(isAndroidHost()).toBe(false)
  })
})

describe('mapsUrl', () => {
  it('returns the unchanged Google Maps URL with no navigator global', () => {
    const poi = makePoi({ lat: 40.7128, lng: -74.006 })
    expect(mapsUrl(poi)).toBe(
      'https://www.google.com/maps/search/?api=1&query=40.7128,-74.006',
    )
  })

  it('returns the unchanged Google Maps URL on iOS', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    })
    const poi = makePoi({ lat: 40.7128, lng: -74.006 })
    expect(mapsUrl(poi)).toBe(
      'https://www.google.com/maps/search/?api=1&query=40.7128,-74.006',
    )
  })

  it('returns an OpenStreetMap pin URL on Android', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36; wv',
    })
    const poi = makePoi({ lat: 40.7128, lng: -74.006 })
    expect(mapsUrl(poi)).toBe(
      'https://www.openstreetmap.org/?mlat=40.7128&mlon=-74.006#map=18/40.7128/-74.006',
    )
  })
})
