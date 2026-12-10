# Wander roadmap (2026-12-10)

Status: proposed. Each release gets its own short design and build plan before coding.
Nothing is committed, pushed, deployed, packed or submitted without Steven's go-ahead.

Order rule: restore what is broken, then stop the app breaking, then add features.

| # | Release | Reaches users by | Size | Depends on |
|---|---|---|---|---|
| 1 | Hotfix: directions and landmarks | Server deploy | Small | Nothing |
| 2 | Reliable places (Geoapify, chosen 2026-12-10; see `2026-12-10-wander-repair-design.md`, which supersedes section 2) | Server deploy + v1.13.3 store release for required credits | Medium | Geoapify key |
| 3 | v1.14: stability and platform update | Store release | Medium | 1 and 2 live |
| 4 | v1.15: better walks | Store release | Medium | 3 |
| 5 | v1.16: dashboard widget | Store release | Medium | 3; Even App 2.5.0+ |

## 1. Hotfix: directions and landmarks

- Route endpoint: move to `https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson`. Verify the path and existing key on a preview deploy.
- Places endpoint: add `colimit=max`; fetch summaries in batches of 20 (the `exlimit` maximum).
- Places endpoint: drop non-places (broadcast stations, companies, events). Keep distance order.
- Replace the personal contact in outbound requests with a project contact Steven chooses.
- Daily check of route, places, article and map endpoints, with an alert.

Done when: a Manhattan route returns steps; Empire State Building results include the building and no broadcast stations; up to 30 landmarks come back where Wikipedia has them; the daily check fails when a service is broken.

## 2. Reliable places

- New primary place source, with public Overpass as fallback. Map its categories to Wander's eight.
- Cache by rounded location; never cache a failed or partial lookup as a good one.
- On failure, serve the last good result for that area.
- Show the provider's required attribution.

Constraint: installed apps replace the current screen on ANY failed or empty refresh, including during navigation (`src/glasses/state.ts:155` and `:333`). So the server must not start returning errors for partial outages. Add a `degraded: true` field instead; old apps ignore it, v1.14 displays it.

Options:

- Geoapify (recommended): OSM-based, 3,000 free credits/day, modest change.
- Foursquare: may suit businesses better, ~10,000 free calls/month reported, larger mapping change.
- Geofabrik Overpass: smallest code change, paid, price not found.

To confirm before building: Geoapify credits per Wander request, caching terms, attribution wording, opening-hours coverage.

Done when: seven sample locations return expected categories on repeated runs, and turning the primary source off still yields results.

## 3. v1.14: stability and platform update

Item codes refer to `Wander_v3_Research.md`.

1. Background refresh never replaces navigation, detail or article screens (S-2, F-6).
2. Show "some places unavailable" when the response is degraded.
3. Settings reliably reach the glasses at launch (S-3); no GPS override of a manual pin (S-4); final map update on arrival (S-5); article page number updates (S-1).
4. Phone Nearby list uses the chosen language; "English" forces English; add "Auto" (F-2, F-3).
5. SDK 0.0.16, CLI 0.3.1, simulator 0.9.5. Minimum Even App becomes 2.2.10.
6. Refresh the store description and screenshots.
7. **Phone: no way back after opening a place (reported by Steven 2026-12-10; fix later).** After opening a POI on the phone, there is no way back to the list. The only way out is closing the plugin, which closes Wander. Update 16:32: it also locks the ring; the glasses stay on "Open on Phone". **Likely cause (from code, not reproduced):** that action opens a web page over Wander, which captures glasses input (noted in code since 2026-04-26). Even Hub's FAQ says opening the system browser isn't supported. `defaultOpenUrl` and `openExternalUrl` also probably open the page twice, because `window.open` with `noopener` returns null, so the `_blank` fallback always runs. **To try (Steven agreed 2026-12-10; not started):** make "Open on Phone" show the place inside Wander's own phone screen, with hours, distance, the Wikipedia article if there is one, a Back button, and a Website link with a warning that it may lock the ring. The glasses stay on that place's menu, so the ring can still start directions or go back to the list. Also open each link only once. Confirm on real glasses that the ring keeps working. Fallback if it doesn't: remove "Open on Phone" from the glasses.

Done when: tests cover every background result on every screen; hardware check passes (walk, 5-minute lock and relaunch, units persist, minimap); store review passed.

## 4. v1.15: better walks

1. "Up ahead": next notable place along the active route, with distance.
2. Glasses contextual menu: Save, Navigate, Refresh.
3. "Best" sort option that weighs interest with distance.

## 5. v1.16: dashboard widget

Card (nearest three) and expanded view from a new widget endpoint. First step is a throwaway test on real glasses: the docs describe no live location, so the likely design uses the location saved when Wander was last open, labelled with its age. Coordinates go in a POST body, not the URL. Drop the release if the result feels stale.

## Later, not scheduled

Passing-landmark alerts while Wander is open, off-route alert, offline start, search near a place, head-tilt scroll.
