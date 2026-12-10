# Wander Release 1 Hotfix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore walking directions, return all nearby landmarks without radio and TV stations, and detect the next outage automatically.

**Architecture:** Server-only edits to the existing Vercel functions in `api/`. A standalone Node script checks the live site, run daily by GitHub Actions. Request and response shapes stay the same, so installed apps benefit without an update.

**Tech Stack:** TypeScript, Vercel functions, Vitest, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-10-wander-repair-design.md` (Release 1 only; Release 2 gets its own plan)

## Global Constraints

- Work in `Wander_v1.13.2/` on a new branch `fix/live-repair`. Local commits on that branch only.
- **Never push, deploy or build an EHPK without Steven's explicit go-ahead.**
- No new dependencies. No app version change. No response-shape changes.
- Never return an error for a partial outage: installed apps replace the current screen on one.
- Distance order stays. When unsure whether something is a place, keep it.
- Outgoing requests carry no personal contact. The privacy guard may refuse shell commands that touch those files; use the Edit tool, and never try to get around a refusal.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Baseline: 436 tests pass, `npx tsc -b --noEmit` prints nothing.

## Review Focus

1. Second summary request fails or times out: all places still appear, some without summaries (Task 2).
2. A quiet area needs only one Wikipedia request: no wasted second call (Task 2).
3. Wikipedia has no short description: keep the place (Task 2).
4. A building described using the word "company": keep it (Task 2).
5. The site returns a web page instead of data: the daily check fails with a clear message rather than crashing (Task 3).

---

### Task 1: Directions and outgoing identity

**Files:**
- Create: `api/_lib/identity.ts`
- Modify: `api/route.ts`, `api/poi.ts`, `api/wiki.ts`, `api/geocode.ts`, `api/map.ts`
- Test: `api/__tests__/route.test.ts` (new)

**Interfaces:**
- Produces: `export const APP_IDENTITY = 'Wander/1.0 (+https://wander-six-phi.vercel.app)'`

- [ ] **Step 1: Write failing tests** in `route.test.ts`, using the `mockReqRes` pattern from `poi.test.ts`, a stubbed `fetch`, and `vi.stubEnv('ORS_API_KEY', 'test')`:
  - `calls the current routing host`: first fetch URL `toBe('https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson')`.
  - `identifies the app without personal contact`: the request's `User-Agent` `toBe(APP_IDENTITY)` and `not.toContain('@')`.
  - `maps a successful route`: given one feature with coordinates `[[-73.98, 40.74], [-73.97, 40.75]]`, distance 100 and duration 80, expect status 200, `totalDistanceMeters` 100 and `geometry` `[[40.74, -73.98], [40.75, -73.97]]`.
  - `reports a retired upstream as 502`: upstream 410, expect 502.
- [ ] **Step 2:** Run `npx vitest run api/__tests__/route.test.ts`. Expected: FAIL (missing module).
- [ ] **Step 3:** Create `identity.ts`; change the host in `route.ts`; replace every outgoing identity string in the five files with `APP_IDENTITY`.
- [ ] **Step 4:** Run `npx vitest run && npx tsc -b --noEmit`. Expected: all pass, no type errors.
- [ ] **Step 5:** Commit: `fix: move directions to current routing host`

### Task 2: Complete landmarks, no broadcasters or companies

**Files:**
- Create: `api/_lib/nonPlace.ts`
- Modify: `api/poi.ts` (`fetchWikipedia`)
- Test: `api/__tests__/nonPlace.test.ts` (new), `api/__tests__/poi.test.ts`

**Interfaces:**
- Produces: `export function isNonPlace(description: string | undefined): boolean`

- [ ] **Step 1: Write failing tests.** `isNonPlace`:

| Description | Expected |
|---|---|
| `Radio station in New York City` | true |
| `Classical music public radio station in Newark, New Jersey (New York City)` | true |
| `Television station in Jersey City, New Jersey` | true |
| `American software company` | true |
| `Office skyscraper in Manhattan, New York` | false |
| `Former headquarters building of an insurance company` | false |
| `Theatre company in London` | false |
| `2000 mass murder in Queens, New York City` | false |
| `Nonprofit history organization in Queens, New York City` | false |
| `undefined` | false |

  `poi.test.ts`, with `categories: 'landmark'` so only Wikipedia is called:
  - `asks for all coordinates and descriptions`: URL has `colimit=max`, `exlimit=max`, and `prop` equal to `coordinates|extracts|description`.
  - `fetches remaining summaries`: first reply has `continue: { excontinue: 20, continue: '||coordinates|description' }`; the second URL carries both values; a page whose extract appears only in reply two gets its `wikiSummary`.
  - `keeps places when the second request fails`: second fetch rejects; every page from reply one is returned, status 200.
  - `makes one request when there is no continue`: fetch called once.
  - `drops broadcasters, keeps undescribed pages`.
- [ ] **Step 2:** Run `npx vitest run api/__tests__/nonPlace.test.ts api/__tests__/poi.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `isNonPlace`: true for radio, television or TV station; true for `company` or `corporation` unless the text also contains building, headquarters, theatre, theater, historic or museum. In `fetchWikipedia`: make at most one follow-up request, add its extracts by `pageid`, filter with `isNonPlace`. Both requests share the existing `WIKI_TIMEOUT_MS` budget.
- [ ] **Step 4:** Run `npx vitest run && npx tsc -b --noEmit`. Expected: all pass, no type errors.
- [ ] **Step 5:** Commit: `fix: return all nearby landmarks and drop non-places`

Known limit: the word filter is English. In other languages, stations may still appear.

### Task 3: Daily live check

**Files:**
- Create: `scripts/check-live.mjs`, `scripts/check-live.d.mts`, `.github/workflows/live-check.yml`
- Modify: `package.json` (add `"check:live": "node scripts/check-live.mjs"`), `CHANGELOG.md`
- Test: `api/__tests__/check-live.test.ts`

**Interfaces:**
- Produces: `evaluate(name: 'route' | 'poi' | 'food' | 'wiki' | 'map', status: number, contentType: string, body: string): { ok: boolean; message: string }`

| Check | Request | Passes when |
|---|---|---|
| route | `/api/route?fromLat=40.7484&fromLng=-73.9857&toLat=40.7527&toLng=-73.9772` | 200 and `steps` not empty |
| poi | `/api/poi?lat=40.7484&lng=-73.9857&radius=0.5&categories=landmark` | 200, includes `Empire State Building`, excludes `WAXQ`, more than 10 items |
| wiki | `/api/wiki?title=Empire_State_Building` | 200 and `pages` not empty |
| map | `/api/map?z=16&x=19298&y=24633` | 200 and content type starts `image/` |
| food | `/api/poi?lat=40.7596&lng=-73.8300&radius=0.5&categories=food` | 200 and items not empty. **Warning only until Release 2** |

- [ ] **Step 1: Write failing tests:** one pass and one failure per check; plus `evaluate('poi', 200, 'text/html', '<html>')` returns `ok: false` without throwing.
- [ ] **Step 2:** Run `npx vitest run api/__tests__/check-live.test.ts`. Expected: FAIL (missing module).
- [ ] **Step 3: Implement.** Base address is the first argument, default `https://wander-six-phi.vercel.app`. Allow 20 seconds per request and one retry after 30 seconds. Exit 1 if any check except food fails. Run checks only when the file is executed directly, not when imported. Workflow: daily at 13:17 UTC plus manual start, Node 22, `permissions: contents: read`.
- [ ] **Step 4:** Run `npx vitest run && npx tsc -b --noEmit`. Expected: all pass. Then run `npm run check:live`. Expected before deployment: route and poi FAIL, exit 1. This proves it detects today's outage.
- [ ] **Step 5:** Commit: `feat: check the live service daily`

### Task 4: Release (each step needs Steven's go-ahead)

- [ ] **Step 1:** Run `/code-review` on the branch and fix confirmed problems. Re-run all tests.
- [ ] **Step 2: ASK.** Deploy a Vercel preview. Run `node scripts/check-live.mjs <preview address>`. Expected: route, poi, wiki and map pass. If route fails, check that the preview has `ORS_API_KEY` and that the key works on the new host; stop and report.
- [ ] **Step 3:** On the preview, confirm routes and landmarks in Manhattan, Morristown NJ (40.7968, -74.4815) and Paris (48.8584, 2.2945).
- [ ] **Step 4: ASK.** Confirm how production deploys, then merge to `main` and push.
- [ ] **Step 5:** Run `npm run check:live`. Expected: exit 0. Start the GitHub workflow once by hand; expected: green. If production fails, roll back in Vercel.
- [ ] **Step 6:** Steven starts one walk on the glasses and confirms directions appear.
- [ ] **Step 7:** Update Wander's section in `OpenProjects.md`.
