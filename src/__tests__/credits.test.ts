import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8')

describe('required credits', () => {
  it.each(['NearbyTab', 'SettingsTab', 'FavoritesTab'])('%s shows them', (tab) => {
    expect(read(`src/phone/tabs/${tab}.tsx`)).toContain('<Credits />')
  })

  it.each(['Powered by Geoapify', '© OpenStreetMap contributors', '© CARTO'])('includes %s', (text) => {
    expect(read('src/phone/components/Credits.tsx')).toContain(text)
  })

  it('the build always knows its version', () => {
    // Without it the server withholds Geoapify results.
    expect(read('vite.config.ts')).not.toContain('npm_package_version')
    expect(JSON.parse(read('app.json')).version).toBe(JSON.parse(read('package.json')).version)
  })
})
