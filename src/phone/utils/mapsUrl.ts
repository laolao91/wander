import type { Poi } from '../../glasses/api'

/**
 * Android-only: Google's Maps page redirects Android WebViews to an
 * `intent://` app-handoff URL that the EvenHub host's WebView can't parse
 * (net::ERR_UNKNOWN_URL_SCHEME on real hardware — HANDOFF_v1.12.md Task 20;
 * confirmed not fixable from this codebase, needs a native
 * `shouldOverrideUrlLoading` fix in the host itself). `intent://` doesn't
 * exist as a concept on iOS, so this detection only ever changes the
 * Android branch below — iOS/desktop/unknown hosts keep the exact same
 * Google Maps URL as before.
 */
export function isAndroidHost(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
}

export function mapsUrl(poi: Poi): string {
  if (isAndroidHost()) {
    return `https://www.openstreetmap.org/?mlat=${poi.lat}&mlon=${poi.lng}#map=18/${poi.lat}/${poi.lng}`
  }
  return `https://www.google.com/maps/search/?api=1&query=${poi.lat},${poi.lng}`
}
