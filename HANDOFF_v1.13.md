# Wander v1.13 — Session Handoff
_Updated: 2026-07-17 | Status: EHPK built (`wander-v1.13.0.ehpk`), nothing committed/pushed — awaiting explicit go-ahead_

---

## Summary

Scoped SDK/toolchain update, scaffolded from the current state of `Wander_v1.12/` (not the original store-shipped snapshot — that folder had two bug fixes committed locally after the v1.12 store submission that were never released; both ride along automatically since v1.13 branches from `main`'s current tip, commit `0c27751`).

## What changed

**Dependency bump:**
- `@evenrealities/even_hub_sdk` 0.0.11 → 0.0.12
- `even-toolkit` 1.7.2 → 1.7.7
- `@evenrealities/evenhub-cli` 0.1.12 → 0.1.13
- `@evenrealities/evenhub-simulator` 0.7.2 → 0.8.0

**SDK 0.0.12 capabilities checked against Wander's code:**
- New optional `zOrderIndex` on list/text/image containers (controls front/back stacking when containers overlap a page). Not adopted — Wander's screens (e.g. `renderNavActive` in `render.ts`) already lay out header/body/minimap without overlap, so there's nothing for it to fix. Left as a documented option if a future screen needs overlapping containers.
- Image raw data updates now use internal LZ4 compression — transparent, no code change required. Should make `pushMinimap()`'s per-tick BLE pushes during NAV_ACTIVE smaller/faster. **Unconfirmed on real hardware** — the simulator has no BLE/image pipeline (per project convention, only real G2 hardware validates this). Worth a UAT pass: confirm the minimap still renders correctly during navigation before trusting this build widely.

**Manifest fix forced by the new CLI's stricter validation (unrelated to the SDK bump itself, but blocked packing until fixed):** `app.json`'s `supported_languages` field had drifted to list all 20 codes from the in-app Language picker (added v1.12/Task 18), but that field is actually a fixed, unrelated 8-code store-locale enum per the CLI's own schema (`en`/`de`/`fr`/`es`/`it`/`zh`/`ja`/`ko`). This had been silently invalid since v1.12 — the older CLI just didn't enforce it. Trimmed to the 7 of those already true (`en`/`de`/`es`/`fr`/`it`/`ja`/`zh`). **Does not affect the actual in-app language feature** — that's driven entirely by `ORS_SUPPORTED_LANGS` in code, untouched, still offers all 20 languages.

**Carried forward from v1.12's post-shipment local commits (already fixed, just never released):**
- Metric/imperial units toggle now redraws the glasses display immediately (`61166fe`)
- Greek/Czech language selection no longer breaks Wikipedia lookups (`54404ed`, `0c27751`)

## Explicitly NOT included

Per Steven's scope call: the broader `Wander_v3_Research.md` backlog (S-2, S-3, S-1/S-4–S-7, F-2/F-3, F-4–F-7) was left out of this release — it's unrelated to the SDK update and a separate, bigger body of work for a future session.

## Verification

```
npm install          → SDK/CLI/simulator/even-toolkit confirmed at new versions
npm run typecheck     → clean (tsc -b --noEmit, no output)
npm test               → 22 files, 430 tests, all passing
npm run build           → succeeds, dist/assets/index-*.js (480 KB / 141 KB gzip, ~unchanged from v1.12)
npm run pack             → wander-v1.13.0.ehpk (149,771 bytes)
```

## Not done at all (explicitly out of scope this session)

No `git commit`, no `git push`, no store submission. All need explicit go-ahead.

## Open flags carried over from v1.12 (still unresolved, not touched this session)

- Task 20 — "Open in Maps"/"Website" links on Android: **confirmed broken on real hardware**, no code-level fix available (needs a native fix in the EvenHub host app itself). Parked per Steven's 2026-07-10 decision.
- L1's bridge-storage wiring and L8's language-picker phone→glasses wiring: never round-tripped through real hardware.
- `goLoading`'s dead `null` branch in `src/glasses/state.ts` — harmless, documented cleanup opportunity.

## New open flag from this session

- **SDK 0.0.12's LZ4 image compression is unconfirmed on real hardware** (see above) — add to the next UAT pass alongside the existing three items.
