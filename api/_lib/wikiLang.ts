/**
 * Maps a handful of OpenRouteService routing-engine language codes to the
 * ISO 639-1 codes Wikipedia's subdomain scheme actually uses.
 *
 * src/phone/lib/languages.ts's Settings picker (and api/route.ts's
 * ORS_SUPPORTED_LANGS) deliberately expose ORS's own enum codes — `gr` for
 * Greek, `cz` for Czech — because every code offered there must also work
 * for ORS turn-by-turn directions. But those two codes are not real ISO
 * 639-1 codes, and Wikipedia's `{lang}.wikipedia.org` subdomains are keyed
 * on ISO 639-1: Greek Wikipedia is at el.wikipedia.org (gr.wikipedia.org
 * does not exist — verified via curl, it fails at the DNS level), and
 * Czech Wikipedia is at cs.wikipedia.org (cz.wikipedia.org happens to work
 * today only via a legacy 301 redirect to cs.wikipedia.org — not something
 * to rely on).
 *
 * This mapping must be applied ONLY when building a Wikipedia subdomain
 * URL (api/poi.ts's geosearch + per-POI websiteUrl, api/wiki.ts's
 * full-extract fetch). It must NOT be applied to the code sent to
 * api/route.ts's ORS integration — ORS wants its own `gr`/`cz` codes
 * unchanged.
 */
export const WIKI_LANG_MAP: Record<string, string> = {
  gr: 'el',
  cz: 'cs',
}

/**
 * Resolve the language code to use when constructing a
 * `https://{lang}.wikipedia.org/...` URL. Falls back to the original code,
 * unchanged, for every language not in `WIKI_LANG_MAP` — the other ~18
 * supported languages (en, de, ja, ...) already match Wikipedia's
 * subdomain scheme and must pass through untouched.
 */
export function toWikiLang(lang: string): string {
  return WIKI_LANG_MAP[lang] ?? lang
}
