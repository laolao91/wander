import { defaultOpenUrl } from '../../glasses/effects'

// Required by the place and map providers. Do not remove.
const CREDITS = [
  { label: 'Powered by Geoapify', url: 'https://www.geoapify.com' },
  { label: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
  { label: '© CARTO', url: 'https://carto.com/attributions' },
]

export function Credits() {
  return (
    <p className="px-4 pt-4 text-[11px] text-text-dim text-center">
      {CREDITS.map(({ label, url }, i) => (
        <span key={url}>
          {i > 0 && ' · '}
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.preventDefault()
              defaultOpenUrl(url)
            }}
          >
            {label}
          </a>
        </span>
      ))}
    </p>
  )
}
