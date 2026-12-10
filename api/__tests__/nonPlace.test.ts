import { describe, it, expect } from 'vitest'
import { isNonPlace } from '../_lib/nonPlace.js'

describe('isNonPlace', () => {
  it.each([
    'Radio station in New York City',
    'Classical music public radio station in Newark, New Jersey (New York City)',
    'Television station in Jersey City, New Jersey',
    'American software company',
  ])('drops %s', (description) => {
    expect(isNonPlace(description)).toBe(true)
  })

  it.each([
    'Office skyscraper in Manhattan, New York',
    'Former headquarters building of an insurance company',
    'Theatre company in London',
    '2000 mass murder in Queens, New York City',
    'Nonprofit history organization in Queens, New York City',
    'Skyscraper in Manhattan built for the Singer Manufacturing Company',
    'Hotel owned by the Trump Corporation',
    'Former company town in Pennsylvania',
    'Opera company in New York City',
    'Historic radio station in Varberg, Sweden',
    'Radio station building in Kootwijk',
    undefined,
  ])('keeps %s', (description) => {
    expect(isNonPlace(description)).toBe(false)
  })
})
