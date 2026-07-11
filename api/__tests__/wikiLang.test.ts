import { describe, it, expect } from 'vitest'
import { toWikiLang, WIKI_LANG_MAP } from '../_lib/wikiLang.js'

// api/route.ts's ORS integration uses these same routing-engine codes as
// api/route.ts's ORS_SUPPORTED_LANGS / src/phone/lib/languages.ts's
// SUPPORTED_LANGUAGES. Only `gr` (Greek) and `cz` (Czech) diverge from
// real ISO 639-1 / Wikipedia subdomain codes.
const OTHER_LANGS = [
  'en', 'de', 'es', 'fr', 'he', 'hu', 'id', 'it', 'ja',
  'ne', 'nl', 'nb', 'pl', 'pt', 'ro', 'ru', 'tr', 'zh',
]

describe('toWikiLang', () => {
  it('maps gr (ORS Greek code) to el (Wikipedia/ISO Greek code)', () => {
    expect(toWikiLang('gr')).toBe('el')
  })

  it('maps cz (ORS Czech code) to cs (Wikipedia/ISO Czech code)', () => {
    expect(toWikiLang('cz')).toBe('cs')
  })

  it('leaves every other supported language code unchanged', () => {
    for (const lang of OTHER_LANGS) {
      expect(toWikiLang(lang)).toBe(lang)
    }
  })

  it('falls back to the original code unchanged for anything not in the map', () => {
    expect(toWikiLang('xx')).toBe('xx')
  })
})

describe('WIKI_LANG_MAP', () => {
  it('contains exactly the two known ORS/Wikipedia mismatches', () => {
    expect(WIKI_LANG_MAP).toEqual({ gr: 'el', cz: 'cs' })
  })
})
