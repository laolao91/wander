# Wander repair design: releases 1 and 2 (2026-12-10)

Status: approved by Steven 2026-12-10. Provider decided by Steven: Geoapify.

## Why

Walking directions fail for everyone and most non-landmark places are missing. Restore both, and find out about the next outage before users do.

## Not included

New features, and the rest of the v1.14 fix list.

## Release 1: hotfix (server only)

1. **Directions.** Change the route endpoint's host to `api.heigit.org/openrouteservice`; keep the request and response unchanged. Test the existing key on a preview deploy.
2. **Landmarks.** Request all coordinates (`colimit=max`) and fetch summaries in batches of 20. A failed summary batch must not remove the place.
3. **Non-places.** Request Wikipedia's short description and drop broadcasters and companies. When unsure, keep the place. Violent events are hidden, but memorials and museums stay (Steven, 2026-12-10). Other historic event sites stay. Distance order stays.
4. **Outbound contact.** Identify Wander by its production site address, not a personal one.
5. **Daily check.** A scheduled GitHub Action calls route, places, article and map once a day. Failure triggers GitHub's normal email.

Checks: unit tests for each change; preview test in Manhattan, Morristown NJ and Paris; then production after Steven's go-ahead.

## Release 2: Geoapify places (server plus a small app release, v1.13.3)

**Why an app release:** Geoapify's free plan requires a visible credit, and OpenStreetMap data always does. Wander displays neither today. Only an app update can add them.

Server:

- One Geoapify circle search per uncached request, using the existing radius and enabled categories, up to 60 results: about 3 credits, so about 1,000 uncached searches on 3,000 free credits a day.
- Cache for 24 hours by location rounded to about 100 m, radius, categories and language. Recompute distance and open-now for each user. Geoapify permits storing results.
- If Geoapify fails: last good saved result, then Overpass, then landmarks only. Mark the response `degraded: true`; keep it a 200, because installed apps replace the current screen on an error.
- Only v1.13.3 and later identify themselves, and only they get Geoapify results. Older versions keep Overpass.
- Saved place IDs may change, so favorites keep working from their saved copy.

App v1.13.3:

- Credits in phone Settings and beneath the Nearby list: "Powered by Geoapify", "© OpenStreetMap contributors", and "© CARTO" for the map.
- Pulled forward from v1.14: a background refresh, whether failed or empty, never replaces the navigation, detail or article screen.

SDK update stays in v1.14, to keep this release small.

Checks: reducer tests for every background result on every screen; category mapping tests; seven-location comparison with Geoapify on and forced off; glasses walk test.

## Approaches considered

- **Stay on public Overpass:** free, but the cause of the outage.
- **Geoapify free with v1.13.3 (chosen):** free and compliant; waits for store review.
- **Geoapify paid, server only:** avoids the Geoapify credit, but OpenStreetMap's is still missing, so the app release is needed anyway.

## Unknowns to settle first

- Whether the existing routing key works on the new host.
- Whether Geoapify returns opening hours in a place search. If not, hours show only where a source provides them; no per-place lookups.
