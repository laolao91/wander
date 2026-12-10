import { describe, it, expect } from 'vitest'
import { isViolentEvent } from '../_lib/violentEvent.js'

describe('isViolentEvent', () => {
  it.each([
    ['1997 Empire State Building shooting', 'Mass shooting in Manhattan, New York, US'],
    ['2012 Empire State Building shooting', 'Shooting incident in New York, U.S.'],
    ['2017 Times Square car attack', 'Vehicle-ramming attack in New York City'],
    ['2010 Times Square car bombing attempt', 'Attempted terrorist attack in New York City'],
    ["Wendy's massacre", '2000 mass murder in Queens, New York City'],
    ['Champ de Mars massacre', '1791 massacre in Paris'],
    ['September 11 attacks', '2001 Islamist terrorist attacks in the United States'],
    ['Murder of John Lennon', undefined],
    ['United Airlines Flight 175', '9/11 hijacked passenger flight'],
    ['Collapse of the World Trade Center', 'Outcome of the September 11 attacks'],
    ['1998 Bank of America robbery', '1998 robbery in New York City'],
    ['1993 World Trade Center bombing', 'Terrorist attack in the United States'],
    ['1997 Empire State Building shooting', undefined],
  ])('hides %s', (title, description) => {
    expect(isViolentEvent(title, description)).toBe(true)
  })

  it.each([
    ['National September 11 Memorial & Museum', 'Memorial and museum in New York City'],
    ['9/11 Memorial', 'Memorial to the victims of the September 11 attacks'],
    ['Memorial to the 2000 massacre', 'Monument to a massacre'],
    ['Oklahoma City bombing memorial', 'Site of the Oklahoma City bombing'],
    ['World Trade Center (1973–2001)', 'Former building complex in New York City destroyed in the 2001 attacks'],
    ['Empire State Building', 'Office skyscraper in Manhattan, New York'],
    ["America's Response Monument", 'Statue memorializing the September 11 attacks and US invasion of Afghanistan'],
    ['Alfred P. Murrah Federal Building', 'Building in Oklahoma, US (bombed 1995)'],
    ['Aerolíneas Argentinas Flight 342', '1981 aviation incident over New York'],
    ['Heart Attack Grill', 'Restaurant in Las Vegas'],
    ['Triangle Shirtwaist Factory fire', '1911 disaster in New York City'],
    ['Hotel Pierrepont', undefined],
  ])('keeps %s', (title, description) => {
    expect(isViolentEvent(title, description)).toBe(false)
  })
})
