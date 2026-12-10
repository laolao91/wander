const BROADCASTER = /\b(radio|television|tv) station\b/i
const COMPANY = /\b(company|corporation)\b/i
const PHYSICAL_PLACE = /\b(building|headquarters|theatre|theater|historic|museum)\b/i

/**
 * True when Wikipedia's short description says a page isn't somewhere to
 * visit. Broadcasters are geotagged at their antenna, which is how radio
 * stations ended up listed above the Empire State Building.
 *
 * English only. When unsure, returns false: keep the place.
 */
export function isNonPlace(description: string | undefined): boolean {
  if (!description) return false
  if (BROADCASTER.test(description)) return true
  return COMPANY.test(description) && !PHYSICAL_PLACE.test(description)
}
