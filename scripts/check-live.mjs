// Checks that the live Wander service really works, not just that it answers.
// Usage: node scripts/check-live.mjs [base address]
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const DEFAULT_BASE = 'https://wander-six-phi.vercel.app'
const TIMEOUT_MS = 20_000
const RETRY_DELAY_MS = 30_000

const CHECKS = [
  { name: 'route', path: '/api/route?fromLat=40.7484&fromLng=-73.9857&toLat=40.7527&toLng=-73.9772' },
  { name: 'poi', path: '/api/poi?lat=40.7484&lng=-73.9857&radius=0.5&categories=landmark' },
  { name: 'wiki', path: '/api/wiki?title=Empire_State_Building' },
  {
    name: 'map',
    path: '/api/map?z=16&x=19298&y=24633',
    // CARTO once failed by sending one placeholder picture for every tile.
    otherPath: '/api/map?z=16&x=19302&y=24637',
  },
  {
    name: 'food',
    path: foodPath,
  },
]

const pass = (message) => ({ ok: true, message })
const fail = (message) => ({ ok: false, message })

/** Unique every time, so Vercel's cached answers can't hide an outage. */
export function checkUrl(base, path) {
  return `${base}${path}&_check=${randomUUID()}`
}

/** A new spot each time, so saved place results can't hide an outage either. */
export function foodPath() {
  const lat = (40.7596 + (Math.random() - 0.5) * 0.019).toFixed(4)
  return `/api/poi?lat=${lat}&lng=-73.8300&radius=0.5&categories=food&client=1.13.3`
}

export function evaluate(name, status, contentType, body, otherBody) {
  if (status !== 200) return fail(`HTTP ${status}`)
  if (name === 'map') {
    if (!contentType.startsWith('image/')) return fail(`expected an image, got ${contentType}`)
    return body === otherBody ? fail('every tile is the same image') : pass('image')
  }

  let data
  try {
    data = JSON.parse(body)
  } catch {
    return fail(`expected data, got ${contentType}`)
  }

  const list = { route: data?.steps, wiki: data?.pages, poi: data?.items, food: data?.items }[name]
  if (!Array.isArray(list) || list.length === 0) return fail('empty result')

  // Saved or backup results look fine to users while the real source is down.
  if (data.degraded) return fail('a place source is down; backups are in use')

  if (name === 'poi') {
    const names = list.map((item) => item.name)
    if (!names.includes('Empire State Building')) return fail('Empire State Building missing')
    if (names.includes('WAXQ')) return fail('radio station listed as a landmark')
    if (list.length <= 10) return fail(`only ${list.length} landmarks`)
  }
  return pass(`${list.length} results`)
}

async function runOnce(base, check) {
  try {
    const load = async (path) => {
      const r = await fetch(checkUrl(base, path), { signal: AbortSignal.timeout(TIMEOUT_MS) })
      return { status: r.status, type: r.headers.get('content-type') ?? '', body: await r.text() }
    }
    const [main, other] = await Promise.all([
      load(typeof check.path === 'function' ? check.path() : check.path),
      check.otherPath ? load(check.otherPath) : undefined,
    ])
    return evaluate(check.name, main.status, main.type, main.body, other?.body)
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'request failed')
  }
}

async function main() {
  const base = (process.argv[2] ?? DEFAULT_BASE).replace(/\/$/, '')
  const results = await Promise.all(
    CHECKS.map(async (check) => {
      let result = await runOnce(base, check)
      if (!result.ok) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
        result = await runOnce(base, check)
      }
      return { ...check, ...result }
    }),
  )

  for (const { name, ok, message } of results) {
    const label = ok ? 'PASS' : 'FAIL'
    console.log(`${label}  ${name}: ${message}`)
    if (label === 'FAIL') console.log(`::error::${name}: ${message}`)
  }
  if (results.some((r) => !r.ok)) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
