import { subjectOf } from './nonPlace.js'

const COMMEMORATIVE = /\b(?:memorial|monument|museum|cemetery|statue|plaque)\b/i
const VIOLENCE =
  '(?:(?:shooting|massacre|murder|killing|attack|bombing|assassination|stabbing|lynching|homicide|hijacking)s?|robber(?:y|ies)|hijacked (?:passenger )?flight)'
// Ends with the violence ("Mass shooting", "car bombing attempt"), so places
// that merely mention it ("Heart Attack Grill") are kept.
const ENDS_VIOLENT = new RegExp(`\\b${VIOLENCE}(?: (?:incident|attempt|case|spree|plot)s?)?$`, 'i')
// "Outcome of the September 11 attacks"
const CONSEQUENCE = new RegExp(`^(?:outcome|aftermath) of .*\\b${VIOLENCE}$`, 'i')
const VIOLENT_TITLE = new RegExp(`^${VIOLENCE} of `, 'i')

/**
 * True when a Wikipedia page is about a violent event rather than somewhere
 * to visit. Memorials and museums are always kept. English only.
 */
export function isViolentEvent(title: string, description: string | undefined): boolean {
  if (COMMEMORATIVE.test(title) || COMMEMORATIVE.test(description ?? '')) return false
  const name = title.replace(/\s*\([^)]*\)$/, '')
  return (
    ENDS_VIOLENT.test(name) ||
    VIOLENT_TITLE.test(name) ||
    ENDS_VIOLENT.test(subjectOf(description ?? '')) ||
    CONSEQUENCE.test(description ?? '')
  )
}
