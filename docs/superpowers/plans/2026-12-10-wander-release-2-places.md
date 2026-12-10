# Wander Release 2: Reliable Places Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring back restaurants, parks, museums and other places through Geoapify, with saved results as backup, and stop failed refreshes interrupting people.

**Architecture:** A new Geoapify module and a saved-results module sit behind `api/poi.ts`. Source order: fresh saved result, Geoapify, older saved result, Overpass, landmarks only. App v1.13.3 identifies itself to get Geoapify results, shows the required credits, and ignores failed or empty background refreshes.

**Tech Stack:** TypeScript, Vercel functions and Runtime Cache (`@vercel/functions`), React, Vitest, Even Hub CLI.

**Spec:** `docs/superpowers/specs/2026-12-10-wander-repair-design.md` (Release 2)

## Global Constraints

- Branch `release/v1.13.3` in the existing folder. **Never push, deploy, pack or submit without Steven's explicit go-ahead.**
- `GEOAPIFY_API_KEY` is read on the server only. Never log it, return it or bundle it.
- Only one new dependency: `@vercel/functions`. The SDK stays at 0.0.12.
- A partial outage returns 200, never an error: older apps replace the current screen on one.
- Only clients sending `client` of 1.13.3 or higher get Geoapify results.
- At most 60 places (about 3 credits) per uncached Geoapify search.
- Exact credits: `Powered by Geoapify`, `© OpenStreetMap contributors`, `© CARTO`.
- Worst case must fit the 10-second server limit: Geoapify 5 seconds, then Overpass 2.5 seconds (changed after real searches took 2 to 3.5 seconds).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Baseline: 509 tests pass, type check clean.

## Review Focus

1. The daily credit limit is reached mid-day: places still appear (Task 3).
2. A saved place from another user's spot: distance and "open now" are for this user, not the first one (Task 2).
3. A genuinely empty area: empty is not treated as an outage or marked degraded (Task 3).
4. A refresh fails while someone reads the place list, not only during navigation: the list stays (Task 5).
5. A favorite saved before the switch still shows as saved (Task 1).

---

### Task 0: Confirm Geoapify's real answers (needs the key)

- [ ] Steven adds `GEOAPIFY_API_KEY` to Vercel (Preview and Production) and restores `CARTO_API_KEY`.
- [ ] **ASK**, then deploy a throwaway preview endpoint that returns one sample Geoapify search for Flushing (40.7596, -73.8300, 800 m). Never return the key. Delete the endpoint afterwards.
- [ ] Record in this file: credits used for 60 places, where opening hours, website and OpenStreetMap ID appear, and the nightclub category name.
- [ ] Save one trimmed answer as `api/__tests__/fixtures/geoapify.json`. **If it differs from Task 1's assumptions, correct Task 1 first.**

### Task 1: Read Geoapify results

**Files:** Create `api/_lib/geoapify.ts`; test `api/__tests__/geoapify.test.ts`

**Interfaces:**
- `export type RawPlace = { id: string; name: string; category: Exclude<Category, 'landmark'>; lat: number; lng: number; websiteUrl: string | null; hoursRaw: string | null }`
- `export async function searchGeoapify(q: { lat: number; lng: number; radiusM: number; categories: Set<Category>; lang: string }): Promise<RawPlace[]>` (throws on any failure)
- Move `Category` from `api/poi.ts` to `api/_lib/category.ts` and export it.

| Wander | Geoapify |
|---|---|
| park | `leisure.park`, `national_park` |
| museum | `entertainment.museum`, `entertainment.culture.gallery`, `entertainment.culture.arts_centre` |
| religion | `religion.place_of_worship` |
| art | `tourism.attraction.artwork` |
| library | `education.library` |
| food | `catering.restaurant`, `catering.cafe`, `catering.fast_food` |
| nightlife | `catering.bar`, `catering.pub`, `catering.taproom`, nightclub name from Task 0 |

- [ ] **Step 1: Failing tests:** sends `filter=circle:lng,lat,radius`, `bias=proximity:lng,lat`, `limit=60` and only enabled categories; maps the saved fixture; drops unnamed places; a place matching two rows takes the first row; uses `osm_n123` style IDs when an OpenStreetMap ID is present (so old favorites still match), otherwise `geo_<place_id>`; throws on 401, 429, a web page and a 3-second timeout; a thrown message never contains the key.
- [ ] **Step 2:** Run `npx vitest run api/__tests__/geoapify.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Languages pass through `toWikiLang` (Geoapify wants ISO codes).
- [ ] **Step 4:** Run `npx vitest run && npx tsc -b --noEmit`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat: read places from Geoapify`

### Task 2: Save results

**Files:** Create `api/_lib/placeCache.ts`; modify `package.json`; test `api/__tests__/placeCache.test.ts`

**Interfaces:**
- `export function areaOf(lat: number, lng: number): { lat: number; lng: number }` (rounds to 3 decimals, about 100 m)
- `export function cacheKey(q: { lat: number; lng: number; radiusM: number; categories: Set<Category>; lang: string }): string`
- `export async function readPlaces(key: string): Promise<{ places: RawPlace[]; fresh: boolean } | null>`
- `export async function savePlaces(key: string, places: RawPlace[]): Promise<void>`

Saved for 7 days; fresh for 24 hours. Searches use the rounded center with the radius plus 100 m; `api/poi.ts` then trims to the user's real radius.

- [ ] **Step 1: Failing tests:** points 30 m apart inside one cell share a key; category order does not change the key; radius, language and categories do; fresh at 23 hours, stale at 25; cache read and write errors return `null` or resolve quietly.
- [ ] **Step 2:** Run the test file. Expected: FAIL.
- [ ] **Step 3:** Implement with `getCache` from `@vercel/functions`.
- [ ] **Step 4:** Run everything. Expected: all pass.
- [ ] **Step 5:** Commit: `feat: save place results by area`

### Task 3: Use the sources in order

**Files:** Modify `api/poi.ts`; test `api/__tests__/poi.test.ts`

**Interfaces:**
- Request gains optional `client` (for example `1.13.3`). Response gains optional `degraded: true`.
- `fetchOverpass` returns `null` on failure and `[]` when nothing is there; gains a timeout argument.

- [ ] **Step 1: Failing tests:**
  - no `client`, or `1.13.2`: Geoapify is never called.
  - `1.13.3` and `1.14.0`: Geoapify is called; Overpass is not.
  - fresh saved result: no outside place request.
  - Geoapify 429 with an older saved result: that result, `degraded: true`, status 200.
  - Geoapify and Overpass both fail: landmarks only, `degraded: true`, status 200.
  - Geoapify succeeds with nothing nearby: no `degraded`.
  - two users in one cell: each gets their own distances and open-now.
  - places beyond the user's real radius are removed.
  - degraded answers send `Cache-Control: no-store`.
  - "Times Square Diner" beside "Times Square" keeps both; an identical name within 25 m still merges.
- [ ] **Step 2:** Run the test file. Expected: new tests FAIL.
- [ ] **Step 3:** Implement. Wikipedia against other sources now merges only on equal names, after lowercasing and removing accents and punctuation.
- [ ] **Step 4:** Run everything. Expected: all pass.
- [ ] **Step 5:** Commit: `feat: use Geoapify with fallbacks`

### Task 4: App identifies itself and shows credits

**Files:** Create `src/phone/components/Credits.tsx`; modify `src/glasses/api.ts`, `src/phone/tabs/NearbyTab.tsx`, `src/phone/tabs/SettingsTab.tsx`, `app.json`, `package.json`, `package-lock.json`, `CHANGELOG.md`, `STORE_CHANGELOG.md`; test `src/glasses/__tests__/api.test.ts`

- [ ] **Step 1: Failing test:** `fetchPois` sends `client=1.13.3`. The network-whitelist test must fail once the links are added and before `app.json` is updated.
- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Implement. Send `__APP_VERSION__` as `client`. `Credits` is one small line of three links (`https://www.geoapify.com`, `https://www.openstreetmap.org/copyright`, `https://carto.com/attributions`), opened with `defaultOpenUrl`, under the Nearby list and at the bottom of Settings. Whitelist the two new hosts. Set version 1.13.3 in `app.json` and `package.json`.
- [ ] **Step 4:** Run `npx vitest run && npm run build && node scripts/check-bundle-whitelist.mjs`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat: show map and place credits`

### Task 5: Stop refreshes interrupting people

**Files:** Modify `src/glasses/state.ts`, `src/glasses/effects.ts`; test `src/glasses/__tests__/state.test.ts`, `effects.test.ts`

**Interfaces:** `pois-failed` gains `isBackgroundRefresh: boolean`.

- [ ] **Step 1: Failing tests:** for each of `POI_LIST`, `POI_DETAIL`, `POI_ACTIONS`, `NAV_ACTIVE`, `WIKI_READ`: a background failure (location and network) and a background empty result leave the screen and `poiList` exactly as they were. On `LOADING` and error screens, behavior is unchanged. Foreground failures still show an error. `backgroundRefresh()` sends the flag on both failure paths.
- [ ] **Step 2:** Run both files. Expected: new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run everything. Expected: all pass.
- [ ] **Step 5:** Commit: `fix: background refresh never interrupts`

### Task 6: Release (each ASK needs Steven's go-ahead)

- [ ] **Step 1:** Make the daily food check send `client=1.13.3` and fail, not warn. Commit.
- [ ] **Step 2:** One fresh reviewer checks the branch. Fix important findings. Re-run all tests.
- [ ] **Step 3: ASK.** Deploy a preview. Compare seven locations with and without `client=1.13.3`; run the live check against it.
- [ ] **Step 4: ASK.** Make the server live. Older apps see no change.
- [ ] **Step 5: ASK.** Pack v1.13.3 with `--sdk-ver 0.0.12`, so packing doesn't raise the minimum Even App version.
- [ ] **Step 6:** Steven installs the private build and tests: places appear, credits show and open, a 10-minute walk with directions and map, airplane mode during a walk (navigation must stay), and a 5-minute lock and reopen.
- [ ] **Step 7:** Steven submits it for store review in the portal.
- [ ] **Step 8:** Update `OpenProjects.md`.
