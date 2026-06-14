# Black Hole Password Generator

Live password generator seeded by **real X-ray observations** of Cygnus X-1 from NASA's Swift satellite.

## Live demo

https://techfundoffice.github.io/blackhole-password-generator/ — once the Worker is deployed and the Pages site is updated to call it.

## How it actually works end-to-end

```
┌─────────────────────────────────┐
│ NASA Swift/BAT satellite        │
│ Observes Cyg X-1 in hard X-ray  │
└──────────────┬──────────────────┘
               │ daily updates
               ▼
┌─────────────────────────────────┐
│ swift.gsfc.nasa.gov              │
│ Light curve at:                  │
│ /results/transients/CygX-1.lc.txt│
└──────────────┬──────────────────┘
               │ HTTP, no CORS
               ▼
┌─────────────────────────────────┐
│ Cloudflare Worker                │
│ - Fetches Swift BAT light curve  │
│ - Parses fixed-width text → JSON │
│ - Caches at the edge (6 hrs)     │
│ - Adds CORS headers              │
│ - Serves /api/flux + dashboard   │
└──────────────┬──────────────────┘
               │ JSON
               ▼
┌─────────────────────────────────┐
│ Browser dashboard                │
│ - Displays current flux + MJD    │
│ - Seeds password with real flux  │
│ - Rotates each display tick      │
└─────────────────────────────────┘
```

## What's real

- **Cyg X-1 flux measurements** — Real photon count rate from the Swift Burst Alert Telescope, 15–50 keV band, units counts/cm²/s
- **MJD date** — Real Modified Julian Date of the most recent observation
- **Error bars and SNR** — Real measurement uncertainties from the satellite
- **Source URL** — `https://swift.gsfc.nasa.gov/results/transients/CygX-1.lc.txt` (verify yourself)
- **Cache status** — Shows HIT/MISS so you know when data came from the edge vs. fresh from NASA

## Why Cygnus X-1

It's the brightest stellar-mass black hole in X-rays — typically detected at >25σ by Swift/BAT. The first object ever identified as a black hole candidate (1971). 21 solar masses, orbits a blue supergiant companion (HDE 226868) every 5.6 days, 2.2 kpc from Earth.

We use Cyg X-1 because:
1. It's the **only** stellar-mass BH consistently bright enough for daily Swift detection
2. The Swift BAT public data URL is stable and parseable
3. Real flux variations occur on hours-to-days timescales (state transitions between "hard" and "soft" spectral states)

## Latency

Swift BAT updates roughly daily, but with several months of processing lag in the public light curve. The most recent published observation today is from MJD 61112 (≈ 3 months ago). That's still real measured data — it just isn't streaming in real-time.

For genuinely real-time data, you'd need direct access to the satellite ground station, which is not public.

## Deploy

### Cloudflare Worker

```bash
npm install -g wrangler
wrangler login
wrangler deploy
```

The Worker bundles the dashboard HTML directly — no separate static hosting needed. Deploys to `<name>.<account>.workers.dev` by default.

To wire to a custom domain (e.g. `blackhole.catsluvus.com`), uncomment the `routes` block in `wrangler.toml`.

### API endpoints exposed by the Worker

| Path | Returns |
|------|---------|
| `GET /` | Dashboard HTML |
| `GET /api/flux` | Current flux measurement + metadata |
| `GET /api/lightcurve?limit=N` | Last N observations (default 100) |
| `GET /api/health` | `{ok: true}` heartbeat |

### Example `/api/flux` response

```json
{
  "source": "Cygnus X-1",
  "mjd": 61112,
  "date_iso": "2026-03-13T00:00:00.000Z",
  "rate": 0.15889797,
  "error": 0.00573503,
  "snr": 27.7,
  "detected": true,
  "units": "counts cm^-2 s^-1 (15-50 keV)",
  "instrument": "Swift/BAT",
  "total_observations": 7115,
  "cache_status": "HIT",
  "fetched_at": "2026-06-13T21:42:18.000Z",
  "source_url": "https://swift.gsfc.nasa.gov/results/transients/CygX-1.lc.txt"
}
```

## Security note

The password seed mixes the real Cyg X-1 flux measurement with the current display tick. The flux is **deterministic during the cache window** (6 hours by default), so the password is reproducible if you know the flux + tick + settings.

For real credentials use a password manager — this is a demonstration that real astronomical data can drive a cryptographic primitive end-to-end, not a replacement for proven password generators.

## License

MIT
