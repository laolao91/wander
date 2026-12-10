// The subject of the description: everything before its first qualifier, so
// "Skyscraper built for the Singer Company" is judged on "Skyscraper".
const QUALIFIER = /,|\(|\b(?:in|of|by|for|built|owned)\b/i
const NON_PLACE = /\b(?:(?:radio|television|tv) station|company|corporation)$/i
const VISITABLE = /\b(?:historic|former|museum|theatre|theater|opera|ballet|dance)\b/i

/**
 * True when Wikipedia's short description says a page isn't somewhere to
 * visit. Broadcasters are geotagged at their antenna, which is how radio
 * stations ended up listed above the Empire State Building.
 *
 * English only. When unsure, returns false: keep the place.
 */
export function isNonPlace(description: string | undefined): boolean {
  if (!description) return false
  const subject = description.split(QUALIFIER)[0].trim()
  return NON_PLACE.test(subject) && !VISITABLE.test(subject)
}
