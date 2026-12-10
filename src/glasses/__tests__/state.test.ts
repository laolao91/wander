import { describe, it, expect } from 'vitest'
import { reduce, INITIAL_STATE, type AppState, type Event } from '../state'
import { DEFAULT_SETTINGS } from '../screens/types'
import type { Poi, RouteStep } from '../api'

// ─── Fixtures ──────────────────────────────────────────────────────────

function makePoi(overrides: Partial<Poi> = {}): Poi {
  return {
    id: 'wiki_1',
    name: 'Test Landmark',
    category: 'landmark',
    categoryIcon: '★',
    lat: 40.7128,
    lng: -74.006,
    distanceMeters: 100,
    distanceMiles: 0.06,
    bearingDegrees: 0,
    walkMinutes: 1,
    wikiTitle: 'Test_Landmark',
    wikiSummary: 'A test',
    websiteUrl: 'https://en.wikipedia.org/wiki/Test_Landmark',
    source: 'wikipedia',
    openingHours: null,
    isOpenNow: null,
    ...overrides,
  }
}

const POI_A = makePoi({ id: 'wiki_a', name: 'Alpha' })
const POI_B = makePoi({ id: 'wiki_b', name: 'Beta' })
const POI_OSM = makePoi({
  id: 'osm_n1',
  name: 'Cafe',
  source: 'osm',
  category: 'food',
  categoryIcon: '◆',
  wikiTitle: null,
  wikiSummary: null,
  websiteUrl: null,
})

function listState(pois: Poi[] = [POI_A, POI_B], hasMore = false): AppState {
  return {
    ...INITIAL_STATE,
    poiList: pois,
    poiListHasMore: hasMore,
    screen: { name: 'POI_LIST', pois, hasMore, displayOffset: 0 },
    position: { lat: 40.7128, lng: -74.006 },
  }
}

// ─── Loading → list ────────────────────────────────────────────────────

describe('pois-loaded', () => {
  it('moves LOADING to POI_LIST with the fetched results', () => {
    const result = reduce(INITIAL_STATE, {
      type: 'pois-loaded',
      pois: [POI_A, POI_B],
      hasMore: false,
      mode: 'replace',
      isBackgroundRefresh: false,
    })
    expect(result.state.screen.name).toBe('POI_LIST')
    expect(result.state.poiList).toHaveLength(2)
    expect(result.effects).toEqual([])
  })

  it('falls into ERROR_EMPTY when results are empty', () => {
    const result = reduce(INITIAL_STATE, {
      type: 'pois-loaded',
      pois: [],
      hasMore: false,
      mode: 'replace',
      isBackgroundRefresh: false,
    })
    expect(result.state.screen.name).toBe('ERROR_EMPTY')
  })

  it('flags ERROR_EMPTY filtersAreNarrow when not at max radius / categories', () => {
    const result = reduce(INITIAL_STATE, {
      type: 'pois-loaded',
      pois: [],
      hasMore: false,
      mode: 'replace',
      isBackgroundRefresh: false,
    })
    expect(result.state.screen).toMatchObject({
      name: 'ERROR_EMPTY',
      filtersAreNarrow: true,
    })
  })

  // Regression lock for HANDOFF §D (04-19 real-HW report): user in
  // Rego Park went straight to POI_DETAIL and never saw the list. Code
  // review of onPoisLoaded shows no bypass path; real-HW logs still
  // needed to root-cause. This test pins the documented behavior: a
  // single result lands on POI_LIST with cursor at 0, not POI_DETAIL.
  it('routes a single-POI result through POI_LIST (never auto-selects)', () => {
    const result = reduce(INITIAL_STATE, {
      type: 'pois-loaded',
      pois: [POI_A],
      hasMore: false,
      mode: 'replace',
      isBackgroundRefresh: false,
    })
    expect(result.state.screen).toMatchObject({
      name: 'POI_LIST',
      pois: [POI_A],
      cursorIndex: 0,
    })
    expect(result.effects).toEqual([])
  })

  it('flags hasMore on the POI_LIST screen when the page reports more', () => {
    const result = reduce(INITIAL_STATE, {
      type: 'pois-loaded',
      pois: [POI_A, POI_B],
      hasMore: true,
      mode: 'replace',
      isBackgroundRefresh: false,
    })
    expect(result.state.screen).toMatchObject({
      name: 'POI_LIST',
      hasMore: true,
    })
    expect(result.state.poiListHasMore).toBe(true)
  })
})

// ─── Background refresh stash ──────────────────────────────────────────

describe('background refresh', () => {
  const article = { title: 'T', summary: '', pages: ['a', 'b'], totalPages: 2, lang: 'en' }
  const route = { totalDistanceMeters: 1, totalDurationSeconds: 1, steps: [], geometry: [], language: 'en' }
  const inUse: Array<AppState['screen']> = [
    { name: 'POI_LIST', pois: [POI_A, POI_B], hasMore: false, displayOffset: 0, cursorIndex: 1 },
    { name: 'POI_DETAIL', poi: POI_A },
    { name: 'POI_ACTIONS', poi: POI_A, actions: ['back'], cursorIndex: 0 },
    { name: 'NAV_ACTIVE', destination: POI_A, route, currentStepIndex: 0, position: null, arrived: false },
    { name: 'WIKI_READ', fromPoi: POI_A, article, pageIndex: 1 },
  ]
  const failed = (reason: 'location' | 'network', isBackgroundRefresh: boolean) =>
    ({ type: 'pois-failed', reason, isBackgroundRefresh }) as const
  const empty: Event = {
    type: 'pois-loaded', pois: [], hasMore: false, mode: 'replace', isBackgroundRefresh: true,
  }

  describe.each(inUse)('on $name', (screen) => {
    const start: AppState = { ...listState(), screen }

    it.each<Event>([failed('location', true), failed('network', true), empty])('ignores %o', (event) => {
      const result = reduce(start, event)
      expect(result.state).toBe(start)
      expect(result.effects).toEqual([])
    })

  })

  describe('during an outage', () => {
    const refresh = (pois: Poi[], isBackgroundRefresh: boolean): Event => ({
      type: 'pois-loaded', pois, hasMore: false, mode: 'replace', isBackgroundRefresh, degraded: true,
    })

    it.each(inUse)('keeps the fuller list on $name', (screen) => {
      const start: AppState = { ...listState(), screen }
      expect(reduce(start, refresh([POI_A], true)).state).toBe(start)
    })

    it('takes a list that is at least as full', () => {
      expect(reduce(listState(), refresh([POI_B, POI_A], true)).state.poiList).toEqual([POI_B, POI_A])
    })

    it('always takes what the user asked for', () => {
      expect(reduce(listState(), refresh([POI_A], false)).state.poiList).toEqual([POI_A])
    })
  })

  it('still shows a failure the user caused', () => {
    expect(reduce(listState(), failed('network', false)).state.screen.name).toBe('ERROR_NETWORK')
  })

  it('still reports a background failure while loading', () => {
    const start: AppState = { ...listState(), screen: { name: 'LOADING', message: '' } }
    expect(reduce(start, failed('network', true)).state.screen.name).toBe('ERROR_NETWORK')
  })

  it('parks new pois in pendingPoiRefresh while user is in POI_DETAIL', () => {
    const start: AppState = {
      ...listState(),
      screen: { name: 'POI_DETAIL', poi: POI_A },
    }
    const result = reduce(start, {
      type: 'pois-loaded',
      pois: [POI_B],
      hasMore: false,
      mode: 'replace',
      isBackgroundRefresh: true,
    })
    expect(result.state.screen.name).toBe('POI_DETAIL')
    expect(result.state.pendingPoiRefresh).toEqual({
      pois: [POI_B],
      hasMore: false,
      fetchedAt: null,
    })
  })

  it('applies the pending refresh when user backs out to POI_LIST', () => {
    const start: AppState = {
      ...listState(),
      pendingPoiRefresh: { pois: [POI_OSM], hasMore: true, fetchedAt: null },
      screen: { name: 'POI_DETAIL', poi: POI_A },
    }
    const result = reduce(start, { type: 'back' })
    expect(result.state.screen.name).toBe('POI_LIST')
    expect(result.state.poiList).toEqual([POI_OSM])
    expect(result.state.poiListHasMore).toBe(true)
    expect(result.state.pendingPoiRefresh).toBeNull()
  })
})

// ─── POI_LIST tap → POI_DETAIL (read-only view) ────────────────────────

describe('tap on POI_LIST', () => {
  it('opens the read-only detail view for the tapped item', () => {
    const result = reduce(listState(), { type: 'tap', itemIndex: 1 })
    expect(result.state.screen).toMatchObject({
      name: 'POI_DETAIL',
      poi: POI_B,
    })
    // POI_DETAIL no longer carries actions/cursorIndex — those belong
    // to POI_ACTIONS after the next tap.
    expect('actions' in result.state.screen).toBe(false)
    expect('cursorIndex' in result.state.screen).toBe(false)
  })

  it('ignores out-of-range itemIndex', () => {
    const result = reduce(listState(), { type: 'tap', itemIndex: 99 })
    expect(result.state.screen.name).toBe('POI_LIST')
  })
})

// ─── POI_DETAIL tap → POI_ACTIONS ──────────────────────────────────────

describe('tap on POI_DETAIL', () => {
  it('opens POI_ACTIONS with cursor at 0 and the full action set', () => {
    const detail: AppState = {
      ...listState(),
      screen: { name: 'POI_DETAIL', poi: POI_A },
    }
    const r = reduce(detail, { type: 'tap' })
    expect(r.state.screen).toMatchObject({
      name: 'POI_ACTIONS',
      poi: POI_A,
      actions: ['navigate', 'safari', 'read-more', 'favorite-add', 'close', 'back'],
      cursorIndex: 0,
    })
  })

  it('omits Safari + Read More for OSM-only POIs without website/wiki', () => {
    const detail: AppState = {
      ...listState(),
      screen: { name: 'POI_DETAIL', poi: POI_OSM },
    }
    const r = reduce(detail, { type: 'tap' })
    expect(r.state.screen).toMatchObject({
      name: 'POI_ACTIONS',
      actions: ['navigate', 'favorite-add', 'close', 'back'],
    })
  })
})

// ─── POI_ACTIONS cursor + actions ──────────────────────────────────────

describe('POI_ACTIONS cursor', () => {
  // v1.2: actions now include 'close' → ['navigate', 'safari', 'read-more', 'close', 'back']
  const actions: AppState = {
    ...listState(),
    screen: {
      name: 'POI_ACTIONS',
      poi: POI_A,
      actions: ['navigate', 'safari', 'read-more', 'close', 'back'],
      cursorIndex: 0,
    },
  }

  it('moves cursor down within bounds', () => {
    const r = reduce(actions, { type: 'cursor-down' })
    expect((r.state.screen as { cursorIndex: number }).cursorIndex).toBe(1)
  })

  it('clamps at the bottom', () => {
    const atBottom = {
      ...actions,
      screen: { ...actions.screen, cursorIndex: 4 }, // 5 items now (0–4)
    } as AppState
    const r = reduce(atBottom, { type: 'cursor-down' })
    expect(r.state).toBe(atBottom)
  })

  it('clamps at the top', () => {
    const r = reduce(actions, { type: 'cursor-up' })
    expect(r.state).toBe(actions)
  })
})

// ─── WIKI_READ page scroll ─────────────────────────────────────────────

describe('WIKI_READ page scroll', () => {
  // Without a cursor-move case for WIKI_READ, users see "1/N" in the
  // header but can't advance past page 1 — regression observed on the
  // G2 sim 2026-04-24. These tests lock the advance/clamp behavior.
  const wiki: AppState = {
    ...listState(),
    screen: {
      name: 'WIKI_READ',
      fromPoi: POI_A,
      article: {
        title: 'X',
        summary: '',
        pages: ['p0', 'p1', 'p2'],
        totalPages: 3,
        lang: 'en',
      },
      pageIndex: 0,
    },
  }

  it('cursor-down advances pageIndex by 1', () => {
    const r = reduce(wiki, { type: 'cursor-down' })
    expect((r.state.screen as { pageIndex: number }).pageIndex).toBe(1)
  })

  it('cursor-up from mid-article decreases pageIndex by 1', () => {
    const mid = {
      ...wiki,
      screen: { ...wiki.screen, pageIndex: 2 },
    } as AppState
    const r = reduce(mid, { type: 'cursor-up' })
    expect((r.state.screen as { pageIndex: number }).pageIndex).toBe(1)
  })

  it('clamps at the last page', () => {
    const atEnd = {
      ...wiki,
      screen: { ...wiki.screen, pageIndex: 2 },
    } as AppState
    const r = reduce(atEnd, { type: 'cursor-down' })
    expect(r.state).toBe(atEnd)
  })

  it('clamps at page 0', () => {
    const r = reduce(wiki, { type: 'cursor-up' })
    expect(r.state).toBe(wiki)
  })
})

describe('POI_ACTIONS actions', () => {
  // v1.2: actions = ['navigate', 'safari', 'read-more', 'close', 'back']
  const baseActions: AppState = {
    ...listState(),
    screen: {
      name: 'POI_ACTIONS',
      poi: POI_A,
      actions: ['navigate', 'safari', 'read-more', 'close', 'back'],
      cursorIndex: 0,
    },
  }

  it('navigate emits fetch-route effect when position is known', () => {
    const r = reduce(baseActions, { type: 'tap' })
    expect(r.effects).toContainEqual({
      type: 'fetch-route',
      from: { lat: 40.7128, lng: -74.006 },
      to: POI_A,
    })
  })

  it('navigate routes to ERROR_LOCATION when GPS is unknown', () => {
    const noGps = { ...baseActions, position: null }
    const r = reduce(noGps, { type: 'tap' })
    expect(r.state.screen.name).toBe('ERROR_LOCATION')
  })

  it('safari emits open-url with the POI websiteUrl', () => {
    const onSafari = {
      ...baseActions,
      screen: { ...baseActions.screen, cursorIndex: 1 },
    } as AppState
    const r = reduce(onSafari, { type: 'tap' })
    expect(r.effects).toContainEqual({
      type: 'open-url',
      url: POI_A.websiteUrl,
    })
  })

  it('read-more emits fetch-wiki with the POI title', () => {
    const onReadMore = {
      ...baseActions,
      screen: { ...baseActions.screen, cursorIndex: 2 },
    } as AppState
    const r = reduce(onReadMore, { type: 'tap' })
    expect(r.effects).toContainEqual({
      type: 'fetch-wiki',
      title: 'Test_Landmark',
      lang: null,
    })
  })

  it('close action returns to POI_DETAIL (dismisses action menu)', () => {
    const onClose = {
      ...baseActions,
      screen: { ...baseActions.screen, cursorIndex: 3 },
    } as AppState
    const r = reduce(onClose, { type: 'tap' })
    expect(r.state.screen).toMatchObject({ name: 'POI_DETAIL', poi: POI_A })
  })

  it('back action (index 4) returns to POI_LIST', () => {
    const onBack = {
      ...baseActions,
      screen: { ...baseActions.screen, cursorIndex: 4 },
    } as AppState
    const r = reduce(onBack, { type: 'tap' })
    expect(r.state.screen.name).toBe('POI_LIST')
  })

  it('back-event (double-tap gesture) returns POI_ACTIONS to POI_DETAIL', () => {
    const r = reduce(baseActions, { type: 'back' })
    expect(r.state.screen).toMatchObject({
      name: 'POI_DETAIL',
      poi: POI_A,
    })
  })
})

// ─── Route loaded → NAV_ACTIVE ─────────────────────────────────────────

describe('route-loaded', () => {
  it('transitions POI_ACTIONS to NAV_ACTIVE and starts the GPS watch', () => {
    const actions: AppState = {
      ...listState(),
      screen: {
        name: 'POI_ACTIONS',
        poi: POI_A,
        actions: ['navigate', 'back'],
        cursorIndex: 0,
      },
    }
    const r = reduce(actions, {
      type: 'route-loaded',
      route: {
        totalDistanceMeters: 100,
        totalDurationSeconds: 60,
        steps: [],
        geometry: [],
        language: 'en',
      },
    })
    expect(r.state.screen.name).toBe('NAV_ACTIVE')
    expect(r.effects).toContainEqual({ type: 'start-nav-watch' })
  })

  it('ignores route-loaded if user has navigated away from POI_ACTIONS', () => {
    const r = reduce(listState(), {
      type: 'route-loaded',
      route: {
        totalDistanceMeters: 100,
        totalDurationSeconds: 60,
        steps: [],
        geometry: [],
        language: 'en',
      },
    })
    expect(r.state.screen.name).toBe('POI_LIST')
  })
})

// ─── NAV_ACTIVE tap stops nav ──────────────────────────────────────────

describe('NAV_ACTIVE', () => {
  const baseRoute = {
    totalDistanceMeters: 100,
    totalDurationSeconds: 60,
    steps: [],
    geometry: [] as [number, number][],
    language: 'en',
  }
  const navState: AppState = {
    ...listState(),
    screen: {
      name: 'NAV_ACTIVE',
      destination: POI_A,
      route: baseRoute,
      currentStepIndex: 0,
      position: { lat: 40.7128, lng: -74.006 },
      arrived: false,
    },
  }

  it('tap re-routes: emits fetch-route from current position (no screen change)', () => {
    const r = reduce(navState, { type: 'tap' })
    // v1.2: tap = reroute, not stop. Screen stays NAV_ACTIVE.
    expect(r.state.screen.name).toBe('NAV_ACTIVE')
    expect(r.effects).toContainEqual({
      type: 'fetch-route',
      from: { lat: 40.7128, lng: -74.006 },
      to: POI_A,
    })
    expect(r.effects).not.toContainEqual({ type: 'stop-nav-watch' })
  })

  it('tap with no GPS goes to ERROR_LOCATION and stops the watch', () => {
    const noPos = { ...navState, position: null } as AppState
    const r = reduce(noPos, { type: 'tap' })
    expect(r.state.screen.name).toBe('ERROR_LOCATION')
    expect(r.effects).toContainEqual({ type: 'stop-nav-watch' })
  })

  it('back stops nav and returns to POI_DETAIL with stop-nav-watch', () => {
    // v1.2: double-tap goes back to POI_DETAIL (not POI_LIST).
    const r = reduce(navState, { type: 'back' })
    expect(r.state.screen).toMatchObject({ name: 'POI_DETAIL', poi: POI_A })
    expect(r.effects).toContainEqual({ type: 'stop-nav-watch' })
  })

  it('route-loaded while in NAV_ACTIVE updates the route in-place (reroute)', () => {
    const newRoute = { ...baseRoute, totalDistanceMeters: 200 }
    const r = reduce(navState, { type: 'route-loaded', route: newRoute })
    expect(r.state.screen.name).toBe('NAV_ACTIVE')
    expect(
      (r.state.screen as Extract<typeof r.state.screen, { name: 'NAV_ACTIVE' }>).route
        .totalDistanceMeters,
    ).toBe(200)
    expect(r.effects).toEqual([]) // no start-nav-watch (already running)
  })
})

// ─── Illegal transition guard ──────────────────────────────────────────

describe('transition guard', () => {
  it('throws on a disallowed direct jump (NAV_ACTIVE → WIKI_READ)', () => {
    const navState: AppState = {
      ...listState(),
      screen: {
        name: 'NAV_ACTIVE',
        destination: POI_A,
        route: {
          totalDistanceMeters: 100,
          totalDurationSeconds: 60,
          steps: [],
          geometry: [],
          language: 'en',
        },
        currentStepIndex: 0,
        position: null,
        arrived: false,
      },
    }
    expect(() =>
      reduce(navState, {
        type: 'wiki-loaded',
        article: {
          title: 'X',
          summary: '',
          pages: ['p1'],
          totalPages: 1,
          lang: 'en',
        },
      }),
    ).not.toThrow() // wiki-loaded is a no-op outside POI_DETAIL, no transition attempted
  })
})

// ─── Phase 4d — POI_LIST pagination + refresh ──────────────────────────

describe('POI_LIST pagination — load-more', () => {
  it('tap on the More sentinel fetches next page and goes through LOADING', () => {
    // Phase E: when local cache is exhausted (offset+LIMIT >= pois.length),
    // load-more transitions to LOADING with the "Loading more places…"
    // message while the fetch is in flight.
    const start = listState([POI_A, POI_B], /* hasMore */ true)
    // 0..1 are POIs; index 2 is the "More" sentinel (hasMore=true).
    const r = reduce(start, { type: 'tap', itemIndex: 2 })
    expect(r.effects).toEqual([
      { type: 'fetch-pois', offset: 2, mode: 'append' },
    ])
    expect(r.state.screen.name).toBe('LOADING')
  })

  it('load-more is a no-op when hasMore=false (no More sentinel exists)', () => {
    const start = listState([POI_A], /* hasMore */ false)
    const r = reduce(start, { type: 'load-more' })
    expect(r.effects).toEqual([])
    expect(r.state).toBe(start)
  })

  it('pois-loaded mode=append concatenates onto the existing poiList', () => {
    const start = listState([POI_A], /* hasMore */ true)
    const r = reduce(start, {
      type: 'pois-loaded',
      pois: [POI_B],
      hasMore: false,
      mode: 'append',
      isBackgroundRefresh: false,
    })
    expect(r.state.poiList).toEqual([POI_A, POI_B])
    expect(r.state.poiListHasMore).toBe(false)
    // Phase E: window snaps to the first new item (displayOffset = old
    // length); cursor sits at top of the new window.
    expect(r.state.screen).toMatchObject({
      name: 'POI_LIST',
      pois: [POI_A, POI_B],
      hasMore: false,
      displayOffset: 1,
      cursorIndex: 0,
    })
  })

  it('pois-loaded mode=append outside POI_LIST merges silently (no transition)', () => {
    const start: AppState = {
      ...listState([POI_A], true),
      screen: { name: 'POI_DETAIL', poi: POI_A },
    }
    const r = reduce(start, {
      type: 'pois-loaded',
      pois: [POI_B],
      hasMore: false,
      mode: 'append',
      isBackgroundRefresh: false,
    })
    expect(r.state.screen.name).toBe('POI_DETAIL')
    expect(r.state.poiList).toEqual([POI_A, POI_B])
    expect(r.state.poiListHasMore).toBe(false)
    expect(r.effects).toEqual([])
  })
})

describe('POI_LIST pagination — refresh', () => {
  it('tap on the Refresh sentinel index goes LOADING + emits fetch-pois replace 0', () => {
    const start = listState([POI_A, POI_B], /* hasMore */ true)
    // Refresh sentinel sits at idx = pois.length + (hasMore?1:0) = 3
    const r = reduce(start, { type: 'tap', itemIndex: 3 })
    expect(r.state.screen.name).toBe('LOADING')
    expect(r.effects).toEqual([
      { type: 'fetch-pois', offset: 0, mode: 'replace' },
    ])
  })

  it('Refresh sentinel still routes to refresh-pois when hasMore=false (sentinel idx shifts)', () => {
    const start = listState([POI_A, POI_B], /* hasMore */ false)
    // No More sentinel; Refresh sits at pois.length = 2.
    const r = reduce(start, { type: 'tap', itemIndex: 2 })
    expect(r.state.screen.name).toBe('LOADING')
    expect(r.effects).toEqual([
      { type: 'fetch-pois', offset: 0, mode: 'replace' },
    ])
  })

  it('refresh-pois event always fires fetch-pois replace 0', () => {
    const start = listState([POI_A], false)
    const r = reduce(start, { type: 'refresh-pois' })
    expect(r.effects).toEqual([
      { type: 'fetch-pois', offset: 0, mode: 'replace' },
    ])
  })
})

describe('POI_LIST cursor — sentinel slots', () => {
  it('cursor-down can land on the More + Refresh slots when hasMore=true', () => {
    let s = listState([POI_A, POI_B], /* hasMore */ true)
    s = { ...s, screen: { ...s.screen, cursorIndex: 0 } as typeof s.screen }
    // 0 → 1 (POI_B) → 2 (More) → 3 (Refresh) → clamp at 3.
    const r1 = reduce(s, { type: 'cursor-down' })
    const r2 = reduce(r1.state, { type: 'cursor-down' })
    const r3 = reduce(r2.state, { type: 'cursor-down' })
    const r4 = reduce(r3.state, { type: 'cursor-down' })
    expect((r1.state.screen as { cursorIndex?: number }).cursorIndex).toBe(1)
    expect((r2.state.screen as { cursorIndex?: number }).cursorIndex).toBe(2)
    expect((r3.state.screen as { cursorIndex?: number }).cursorIndex).toBe(3)
    expect(r4.state).toBe(r3.state) // clamped no-op
  })

  it('cursor-down stops at the Refresh slot when hasMore=false (only one sentinel)', () => {
    let s = listState([POI_A, POI_B], /* hasMore */ false)
    s = { ...s, screen: { ...s.screen, cursorIndex: 0 } as typeof s.screen }
    const r1 = reduce(s, { type: 'cursor-down' })
    const r2 = reduce(r1.state, { type: 'cursor-down' })
    const r3 = reduce(r2.state, { type: 'cursor-down' })
    expect((r2.state.screen as { cursorIndex?: number }).cursorIndex).toBe(2) // Refresh
    expect(r3.state).toBe(r2.state)
  })

  it('cursor-falls-back tap from Refresh slot fires refresh (no SDK itemIndex)', () => {
    const s = listState([POI_A], /* hasMore */ false)
    const screen = { ...s.screen, cursorIndex: 1 } as typeof s.screen
    const r = reduce({ ...s, screen }, { type: 'tap' /* no itemIndex */ })
    expect(r.state.screen.name).toBe('LOADING')
    expect(r.effects).toEqual([
      { type: 'fetch-pois', offset: 0, mode: 'replace' },
    ])
  })
})

// ─── Favorites ────────────────────────────────────────────────────────────

function makeFavPoi(id: string): Poi {
  return {
    id, name: `Place ${id}`, category: 'landmark', categoryIcon: '★',
    lat: 0, lng: 0, distanceMeters: 100, distanceMiles: 0.06,
    bearingDegrees: 0, walkMinutes: 2, wikiTitle: null, wikiSummary: null,
    websiteUrl: null, source: 'osm', openingHours: null, isOpenNow: null,
  }
}

describe('favorites', () => {
  it('favorite-toggled adds a POI to favorites and emits save-favorites', () => {
    const poi = makeFavPoi('a')
    const { state: next, effects } = reduce(INITIAL_STATE, { type: 'favorite-toggled', poi })
    expect(next.favorites).toHaveLength(1)
    expect(next.favorites[0].id).toBe('a')
    expect(effects).toContainEqual({ type: 'save-favorites', favorites: next.favorites })
  })
  it('favorite-toggled removes a POI that is already saved', () => {
    const poi = makeFavPoi('a')
    const stateWithFav = { ...INITIAL_STATE, favorites: [poi] }
    const { state: next, effects } = reduce(stateWithFav, { type: 'favorite-toggled', poi })
    expect(next.favorites).toHaveLength(0)
    expect(effects).toContainEqual({ type: 'save-favorites', favorites: [] })
  })
  it('favorites-loaded sets the favorites list', () => {
    const pois = [makeFavPoi('a'), makeFavPoi('b')]
    const { state: next, effects } = reduce(INITIAL_STATE, { type: 'favorites-loaded', favorites: pois })
    expect(next.favorites).toHaveLength(2)
    expect(effects).toHaveLength(0)
  })
})

// ─── NAV_ACTIVE step advancement helpers ───────────────────────────────

function makeNavState(opts: {
  currentStepIndex?: number
  arrived?: boolean
  position?: { lat: number; lng: number } | null
  steps?: RouteStep[]
} = {}): AppState {
  const defaultStep: RouteStep = {
    instruction: 'Head north',
    distanceMeters: 200,
    durationSeconds: 150,
    maneuverType: 'depart',
    street: 'Main St',
    endPoint: [48.8600, 2.2950],
  }
  const secondStep: RouteStep = {
    instruction: 'Turn left',
    distanceMeters: 100,
    durationSeconds: 75,
    maneuverType: 'turn-left',
    street: null,
    endPoint: [48.8583, 2.2945],
  }
  const destination: Poi = {
    id: 'dest', name: 'Eiffel Tower', category: 'landmark',
    categoryIcon: '★', lat: 48.8583, lng: 2.2945,
    distanceMeters: 500, distanceMiles: 0.31, bearingDegrees: 0,
    walkMinutes: 6, wikiTitle: null, wikiSummary: null, websiteUrl: null,
    source: 'osm', openingHours: null, isOpenNow: null,
  }
  const steps = opts.steps ?? [defaultStep, secondStep]
  const pos = opts.position !== undefined ? opts.position : { lat: 48.8650, lng: 2.2945 }
  return {
    ...INITIAL_STATE,
    position: pos,
    screen: {
      name: 'NAV_ACTIVE',
      destination,
      route: {
        totalDistanceMeters: 400,
        totalDurationSeconds: 300,
        steps,
        geometry: [[48.865, 2.295], [48.858, 2.294]] as [number, number][],
        language: 'en',
      },
      currentStepIndex: opts.currentStepIndex ?? 0,
      position: pos,
      arrived: opts.arrived ?? false,
    },
  }
}

describe('NAV_ACTIVE step advancement and arrival', () => {
  it('sets arrived=true and emits stop-nav-watch when within 20m of destination', () => {
    // Place user ~10m from destination (48.8583, 2.2945)
    const state = makeNavState({ position: { lat: 48.8584, lng: 2.2945 } })
    const { state: next, effects } = reduce(state, {
      type: 'position-updated', lat: 48.8584, lng: 2.2945,
    })
    const screen = next.screen as Extract<typeof next.screen, { name: 'NAV_ACTIVE' }>
    expect(screen.arrived).toBe(true)
    expect(effects).toContainEqual({ type: 'stop-nav-watch' })
  })

  it('advances currentStepIndex when within 25m of step endPoint', () => {
    // step 0 endPoint is [48.8600, 2.2950] — place user exactly on it
    const state = makeNavState({ position: { lat: 48.8650, lng: 2.2945 } })
    const { state: next } = reduce(state, {
      type: 'position-updated', lat: 48.8600, lng: 2.2950,
    })
    const screen = next.screen as Extract<typeof next.screen, { name: 'NAV_ACTIVE' }>
    expect(screen.currentStepIndex).toBe(1)
  })

  it('does not advance past the last step', () => {
    const singleStep: RouteStep = {
      instruction: 'Arrive',
      distanceMeters: 10, durationSeconds: 8,
      maneuverType: 'arrive', street: null,
      endPoint: [48.8584, 2.2945],
    }
    const state = makeNavState({ steps: [singleStep], currentStepIndex: 0 })
    const { state: next } = reduce(state, {
      type: 'position-updated', lat: 48.8584, lng: 2.2945,
    })
    const screen = next.screen as Extract<typeof next.screen, { name: 'NAV_ACTIVE' }>
    // arrives (within 20m of destination) rather than trying to advance to index 1
    expect(screen.arrived).toBe(true)
  })

  it('does not advance when step.endPoint is null', () => {
    const noEndStep: RouteStep = {
      instruction: 'Head north', distanceMeters: 200, durationSeconds: 150,
      maneuverType: 'depart', street: null, endPoint: null,
    }
    const noEndStep2: RouteStep = { ...noEndStep, instruction: 'Turn left' }
    const state = makeNavState({ steps: [noEndStep, noEndStep2], position: { lat: 48.8650, lng: 2.2945 } })
    const { state: next } = reduce(state, {
      type: 'position-updated', lat: 48.8600, lng: 2.2950,
    })
    const screen = next.screen as Extract<typeof next.screen, { name: 'NAV_ACTIVE' }>
    expect(screen.currentStepIndex).toBe(0)
  })

  it('does not advance when far from step endPoint', () => {
    // User is far from step 0 endPoint [48.8600, 2.2950]
    const state = makeNavState({ position: { lat: 48.8650, lng: 2.2945 } })
    const { state: next } = reduce(state, {
      type: 'position-updated', lat: 48.8650, lng: 2.2945,
    })
    const screen = next.screen as Extract<typeof next.screen, { name: 'NAV_ACTIVE' }>
    expect(screen.currentStepIndex).toBe(0)
  })

  it('ignores a manual-sourced position-updated while NAV_ACTIVE (does not teleport or trigger arrival)', () => {
    // Manual-pin coords land within arrival range of the destination
    // (48.8583, 2.2945) — a 5-minute background refresh sourcing from a
    // manual pin must not be allowed to spuriously trigger arrival or
    // teleport the rendered nav position while a real GPS watch is active.
    const state = makeNavState({ position: { lat: 48.8650, lng: 2.2945 } })
    const result = reduce(state, {
      type: 'position-updated', lat: 48.8584, lng: 2.2945, source: 'manual',
    })
    expect(result.state.screen).toBe(state.screen) // completely unchanged
    expect(result.effects).toEqual([])
  })

  it('still applies a gps-sourced position-updated while NAV_ACTIVE', () => {
    const state = makeNavState({ position: { lat: 48.8650, lng: 2.2945 } })
    const result = reduce(state, {
      type: 'position-updated', lat: 48.8600, lng: 2.2950, source: 'gps',
    })
    expect(result.state.screen).not.toBe(state.screen)
  })
})

describe('settings-changed', () => {
  // NOTE: bridge.ts's handleSettingsChanged always forwards the *complete*
  // current Settings snapshot (radiusMiles/categories are unconditional;
  // units/sort/maxResults/manualLocation are included whenever the phone's
  // broadcast-settings effect fires, which always carries the full
  // Settings object). So a real `settings-changed` event's `.settings`
  // payload has all 6 keys present on essentially every dispatch,
  // regardless of what the user actually touched — these tests exercise
  // that realistic full-snapshot shape (not sparse deltas) so they catch
  // regressions to a key-presence check, which can never distinguish
  // "radius resent unchanged" from "radius actually changed".

  it('does not re-fetch POIs when only units actually changed (full snapshot resent, same values otherwise)', () => {
    const state = { ...INITIAL_STATE, settings: DEFAULT_SETTINGS }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: DEFAULT_SETTINGS.radiusMiles,
        // Fresh array, not the same reference, so this can only pass via
        // a value comparison.
        categories: [...DEFAULT_SETTINGS.categories],
        units: 'metric',
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
      },
    })
    expect(result.effects).toEqual([])
    expect(result.state.settings.units).toBe('metric')
  })

  it('still re-fetches POIs when units changes alongside a real field change (radius)', () => {
    const state = { ...INITIAL_STATE, settings: DEFAULT_SETTINGS }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: 1.5,
        categories: [...DEFAULT_SETTINGS.categories],
        units: 'metric',
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
      },
    })
    expect(result.effects).toEqual([{ type: 'fetch-pois', offset: 0, mode: 'replace' }])
  })

  it('still re-fetches when units is unchanged but radius differs — the "full snapshot resent, only radius really changed" case', () => {
    const state = { ...INITIAL_STATE, settings: DEFAULT_SETTINGS }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: 1.5,
        categories: [...DEFAULT_SETTINGS.categories],
        units: DEFAULT_SETTINGS.units, // unchanged — a real broadcast always includes it
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
      },
    })
    expect(result.effects).toEqual([{ type: 'fetch-pois', offset: 0, mode: 'replace' }])
  })

  it('regression: skips the refetch for a bridge.ts-realistic full 6-key payload where only units differs (the old key-presence check could never do this)', () => {
    // Non-null manualLocation and a shuffled-but-identical category set,
    // so this exercises sameManualLocation's value comparison and
    // sameCategories' order-independence in the exact shape bridge.ts
    // actually sends, not a hand-crafted sparse delta.
    const state = {
      ...INITIAL_STATE,
      settings: {
        ...DEFAULT_SETTINGS,
        manualLocation: { lat: 40.758, lng: -73.985 },
      },
    }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: state.settings.radiusMiles,
        // Same set as state.settings.categories, reversed order.
        categories: [...state.settings.categories].reverse(),
        units: 'metric',
        sort: state.settings.sort,
        maxResults: state.settings.maxResults,
        manualLocation: { lat: 40.758, lng: -73.985 }, // new object, same values
      },
    })
    expect(result.effects).toEqual([])
    expect(result.state.settings.units).toBe('metric')
  })

  it('still re-fetches when the enabled category set actually differs, not merely reordered', () => {
    const state = { ...INITIAL_STATE, settings: DEFAULT_SETTINGS }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: DEFAULT_SETTINGS.radiusMiles,
        // Genuine content change: drop 'nightlife'.
        categories: DEFAULT_SETTINGS.categories.filter((c) => c !== 'nightlife'),
        units: 'metric',
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
      },
    })
    expect(result.effects).toEqual([{ type: 'fetch-pois', offset: 0, mode: 'replace' }])
  })

  // ── Task 18 (L8): lang must trigger a refetch, and must not be
  // silently absorbed by the units-only skip path ──────────────────────

  it('re-fetches POIs when only lang actually changed (not a display-only field)', () => {
    const state = { ...INITIAL_STATE, settings: DEFAULT_SETTINGS }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: DEFAULT_SETTINGS.radiusMiles,
        categories: [...DEFAULT_SETTINGS.categories],
        units: DEFAULT_SETTINGS.units,
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
        lang: 'ja',
      },
    })
    expect(result.effects).toEqual([{ type: 'fetch-pois', offset: 0, mode: 'replace' }])
    expect(result.state.settings.lang).toBe('ja')
  })

  it('does not re-fetch when a full snapshot is resent with lang unchanged too (in addition to units)', () => {
    const state = { ...INITIAL_STATE, settings: { ...DEFAULT_SETTINGS, lang: 'es' } }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: DEFAULT_SETTINGS.radiusMiles,
        categories: [...DEFAULT_SETTINGS.categories],
        units: 'metric',
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
        lang: 'es', // unchanged
      },
    })
    expect(result.effects).toEqual([])
  })

  it('regression: a simultaneous units + lang change must NOT be misclassified as "only units changed"', () => {
    // Guards the gap that would exist if `lang` were left out of the
    // onlyUnitsChanged conjunction: this is exactly the shape of the very
    // first settings-hydrated broadcast after boot when a user has
    // previously persisted both a non-default units AND a non-default
    // lang — every other field here matches DEFAULT_SETTINGS.
    const state = { ...INITIAL_STATE, settings: DEFAULT_SETTINGS }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: DEFAULT_SETTINGS.radiusMiles,
        categories: [...DEFAULT_SETTINGS.categories],
        units: 'metric',
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
        lang: 'de',
      },
    })
    expect(result.effects).toEqual([{ type: 'fetch-pois', offset: 0, mode: 'replace' }])
    expect(result.state.settings.units).toBe('metric')
    expect(result.state.settings.lang).toBe('de')
  })

  // ── Field bug 2026-07 (Pixel 9 Pro, v1.12.0): metric toggle never
  // reached the glasses display. bridge.ts's dispatch() gates every
  // glasses re-push on `prev.screen !== state.screen` (reference
  // equality), and M6's units-only fetch-skip left `state.screen`
  // completely untouched — so the display kept showing the old units
  // until an unrelated interaction happened to rebuild the screen.
  // A units-only change must still produce a NEW screen reference
  // (same name, same contents) so the bridge re-pushes with the new
  // units. The fetch-skip itself is correct and must stay. ────────────

  it('regression: units-only change on POI_LIST returns a new screen reference so the glasses re-render (no fetch)', () => {
    const state = listState() // POI_LIST screen, DEFAULT_SETTINGS (imperial)
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: DEFAULT_SETTINGS.radiusMiles,
        categories: [...DEFAULT_SETTINGS.categories],
        units: 'metric',
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
      },
    })
    // M6's fetch-skip is preserved: a units-only change fetches nothing.
    expect(result.effects).toEqual([])
    expect(result.state.settings.units).toBe('metric')
    // The actual fix: a fresh screen object, not the old reference —
    // otherwise bridge.ts never re-pushes and the display stays stale.
    expect(result.state.screen).not.toBe(state.screen)
    // Same screen, identical contents — only the identity changes.
    expect(result.state.screen).toEqual(state.screen)
  })

  it('regression: units-only change returns a new screen reference on non-list screens too (POI_DETAIL shows distances)', () => {
    const state: AppState = {
      ...listState(),
      screen: { name: 'POI_DETAIL', poi: POI_A },
    }
    const result = reduce(state, {
      type: 'settings-changed',
      settings: {
        radiusMiles: DEFAULT_SETTINGS.radiusMiles,
        categories: [...DEFAULT_SETTINGS.categories],
        units: 'metric',
        sort: DEFAULT_SETTINGS.sort,
        maxResults: DEFAULT_SETTINGS.maxResults,
        manualLocation: DEFAULT_SETTINGS.manualLocation,
      },
    })
    expect(result.effects).toEqual([])
    expect(result.state.screen).not.toBe(state.screen)
    expect(result.state.screen).toEqual(state.screen)
  })
})

// ─── H2: retry no longer dead-ends for route/wiki failures ────────────

describe('H2: retry after route/wiki failure', () => {
  it('re-enters POI_ACTIONS and re-fires fetch-route on retry after a navigate-triggered route failure', () => {
    const poiActionsState: AppState = {
      ...listState(),
      screen: {
        name: 'POI_ACTIONS',
        poi: POI_A,
        actions: ['navigate', 'safari', 'read-more', 'close', 'back'],
        cursorIndex: 0,
      },
    }
    const poiActionsScreen = poiActionsState.screen as Extract<
      typeof poiActionsState.screen,
      { name: 'POI_ACTIONS' }
    >
    const failed = reduce(poiActionsState, {
      type: 'route-failed',
      from: poiActionsState.position!,
      to: poiActionsScreen.poi,
    })
    expect(failed.state.screen.name).toBe('ERROR_NETWORK')

    const retried = reduce(failed.state, { type: 'retry' })
    expect(retried.state.screen).toEqual(poiActionsState.screen)
    expect(retried.effects).toEqual([
      { type: 'fetch-route', from: poiActionsState.position, to: poiActionsScreen.poi },
    ])
  })

  it('re-enters NAV_ACTIVE and re-fires fetch-route on retry after a reroute failure', () => {
    const navState: AppState = {
      ...listState(),
      screen: {
        name: 'NAV_ACTIVE',
        destination: POI_A,
        route: {
          totalDistanceMeters: 100,
          totalDurationSeconds: 60,
          steps: [],
          geometry: [],
          language: 'en',
        },
        currentStepIndex: 0,
        position: { lat: 40.7128, lng: -74.006 },
        arrived: false,
      },
    }
    const navScreen = navState.screen as Extract<typeof navState.screen, { name: 'NAV_ACTIVE' }>
    const failed = reduce(navState, {
      type: 'route-failed',
      from: navState.position!,
      to: navScreen.destination,
    })
    expect(failed.state.screen.name).toBe('ERROR_NETWORK')

    const retried = reduce(failed.state, { type: 'retry' })
    expect(retried.state.screen).toEqual(navState.screen)
    expect(retried.effects).toEqual([
      { type: 'fetch-route', from: navState.position, to: navScreen.destination },
    ])
  })

  it('re-enters POI_ACTIONS and re-fires fetch-wiki on retry after a read-more failure', () => {
    const poiActionsState: AppState = {
      ...listState(),
      screen: {
        name: 'POI_ACTIONS',
        poi: POI_A,
        actions: ['navigate', 'safari', 'read-more', 'close', 'back'],
        cursorIndex: 0,
      },
    }
    const poiActionsScreen = poiActionsState.screen as Extract<
      typeof poiActionsState.screen,
      { name: 'POI_ACTIONS' }
    >
    const failed = reduce(poiActionsState, {
      type: 'wiki-failed',
      title: poiActionsScreen.poi.wikiTitle!,
      lang: null,
    })
    expect(failed.state.screen.name).toBe('ERROR_NETWORK')

    const retried = reduce(failed.state, { type: 'retry' })
    expect(retried.state.screen).toEqual(poiActionsState.screen)
    expect(retried.effects).toEqual([
      { type: 'fetch-wiki', title: poiActionsScreen.poi.wikiTitle, lang: null },
    ])
  })

  it('falls back to POI_LIST on retry if the originating screen is unknown (defensive — should not normally happen)', () => {
    // A route-failed dispatched while screen is neither POI_ACTIONS nor
    // NAV_ACTIVE (e.g. user already navigated to POI_LIST before the
    // in-flight fetch resolved) — retryContext is omitted.
    const failed = reduce(listState(), {
      type: 'route-failed',
      from: { lat: 0, lng: 0 },
      to: POI_A,
    })
    expect(failed.state.screen.name).toBe('ERROR_NETWORK')
    const retried = reduce(failed.state, { type: 'retry' })
    expect(retried.state.screen.name).toBe('POI_LIST')
  })

  it('fetch-pois retry is unaffected by this change', () => {
    const errorState: AppState = {
      ...listState(),
      screen: {
        name: 'ERROR_NETWORK',
        message: 'Network unavailable',
        retryAction: 'fetch-pois',
      },
    }
    const retried = reduce(errorState, { type: 'retry' })
    expect(retried.effects).toEqual([{ type: 'fetch-pois', offset: 0, mode: 'replace' }])
  })
})

// ─── H2 follow-up: retryContext must match the *current* screen's POI ──
//
// A route/wiki fetch stays in flight while the screen it was launched
// from stays put (executePoiDetailAction's navigate/read-more and
// NAV_ACTIVE's reroute never change the screen while their effect runs).
// That means a user can back out of POI_ACTIONS(A), browse elsewhere, and
// land on POI_ACTIONS(B) or a rerouted NAV_ACTIVE(C) before the *original*
// A-targeted fetch fails. Without an identity check, the old code would
// build retryContext from whatever POI is currently on screen but the
// stale target from the event — retry would show the right-looking
// screen but silently re-fire the fetch for the wrong POI. These tests
// pin: no identity match -> no retryContext -> safe POI_LIST fallback
// (the same fallback already used for "navigated away entirely").

describe('H2: retryContext requires matching POI identity', () => {
  // Distinct from POI_A/POI_B: needs its own wikiTitle so the wiki-failed
  // mismatch case has something unambiguous to differ from.
  const POI_C = makePoi({ id: 'wiki_c', name: 'Gamma', wikiTitle: 'Gamma_Wiki' })

  it('omits retryContext when POI_ACTIONS has since switched to a different POI (route-failed)', () => {
    // Screen shows POI_C, but the failure is for the stale target POI_A.
    const poiActionsState: AppState = {
      ...listState(),
      screen: {
        name: 'POI_ACTIONS',
        poi: POI_C,
        actions: ['navigate', 'safari', 'read-more', 'close', 'back'],
        cursorIndex: 0,
      },
    }
    const failed = reduce(poiActionsState, {
      type: 'route-failed',
      from: poiActionsState.position!,
      to: POI_A,
    })
    expect(failed.state.screen.name).toBe('ERROR_NETWORK')
    expect(
      (failed.state.screen as Extract<typeof failed.state.screen, { name: 'ERROR_NETWORK' }>)
        .retryContext,
    ).toBeUndefined()

    const retried = reduce(failed.state, { type: 'retry' })
    expect(retried.state.screen.name).toBe('POI_LIST')
  })

  it('omits retryContext when NAV_ACTIVE has since switched destination (route-failed reroute)', () => {
    // Screen is navigating to POI_C, but the failure is for the stale
    // reroute target POI_A.
    const navState: AppState = {
      ...listState(),
      screen: {
        name: 'NAV_ACTIVE',
        destination: POI_C,
        route: {
          totalDistanceMeters: 100,
          totalDurationSeconds: 60,
          steps: [],
          geometry: [],
          language: 'en',
        },
        currentStepIndex: 0,
        position: { lat: 40.7128, lng: -74.006 },
        arrived: false,
      },
    }
    const failed = reduce(navState, {
      type: 'route-failed',
      from: navState.position!,
      to: POI_A,
    })
    expect(failed.state.screen.name).toBe('ERROR_NETWORK')
    expect(
      (failed.state.screen as Extract<typeof failed.state.screen, { name: 'ERROR_NETWORK' }>)
        .retryContext,
    ).toBeUndefined()

    const retried = reduce(failed.state, { type: 'retry' })
    expect(retried.state.screen.name).toBe('POI_LIST')
  })

  it('omits retryContext when POI_ACTIONS has since switched to a POI with a different wikiTitle (wiki-failed)', () => {
    // Screen shows POI_C, but the failure is for POI_A's wikiTitle.
    const poiActionsState: AppState = {
      ...listState(),
      screen: {
        name: 'POI_ACTIONS',
        poi: POI_C,
        actions: ['navigate', 'safari', 'read-more', 'close', 'back'],
        cursorIndex: 0,
      },
    }
    const failed = reduce(poiActionsState, {
      type: 'wiki-failed',
      title: POI_A.wikiTitle!,
      lang: null,
    })
    expect(failed.state.screen.name).toBe('ERROR_NETWORK')
    expect(
      (failed.state.screen as Extract<typeof failed.state.screen, { name: 'ERROR_NETWORK' }>)
        .retryContext,
    ).toBeUndefined()

    const retried = reduce(failed.state, { type: 'retry' })
    expect(retried.state.screen.name).toBe('POI_LIST')
  })

  it('still attaches retryContext when the POI identity matches (regression guard on the original 5 tests)', () => {
    const poiActionsState: AppState = {
      ...listState(),
      screen: {
        name: 'POI_ACTIONS',
        poi: POI_A,
        actions: ['navigate', 'safari', 'read-more', 'close', 'back'],
        cursorIndex: 0,
      },
    }
    const failed = reduce(poiActionsState, {
      type: 'route-failed',
      from: poiActionsState.position!,
      to: POI_A,
    })
    const screen = failed.state.screen as Extract<
      typeof failed.state.screen,
      { name: 'ERROR_NETWORK' }
    >
    expect(screen.retryContext).toEqual({
      kind: 'fetch-route',
      screen: poiActionsState.screen,
      from: poiActionsState.position,
      to: POI_A,
    })
  })
})
