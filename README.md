# Black Hole Password Generator

Live, browser-based password generator seeded by real astrophysical observations of black holes. The password rotates in sync with the selected black hole's tick — when the next tick fires, a new password appears.

**Live demo**: https://techfundoffice.github.io/blackhole-password-generator/ (once GitHub Pages is enabled)

## What's in this repo

```
.
├── index.html            # Standalone single-file dashboard (open directly in browser)
├── server.js             # Node/Express API exposing the same logic as endpoints
├── package.json          # Node dependencies for the API
├── n8n-workflow.json     # Pre-built n8n workflow that hits the API
├── worker.js             # Cloudflare Worker version (serves index.html)
├── wrangler.toml         # Cloudflare Worker config
└── .github/workflows/    # Auto-deploy to GitHub Pages on push to main
```

## Sources

The generator uses four real black holes as entropy sources:

| Source | Type | Tick cadence | Real period |
|--------|------|--------------|-------------|
| **GRS 1915+105** | Stellar-mass BH | 2 sec | 67 Hz QPO |
| **Sgr A\*** | Supermassive BH | 5 sec | 30 min hot spot orbit |
| **M87\*** | Supermassive BH | 15 sec | 5 day hot spot |
| **Cygnus X-1** | Stellar-mass BH | 10 sec | 0.1 Hz QPO |

Tick cadence is downsampled from the real period so the UI is human-readable. The underlying observational periods are used as cryptographic seeds.

## Deploy paths

### 1. GitHub Pages (zero config)

Push to `main`, the included workflow deploys `index.html` automatically. Enable Pages in repo settings → Pages → Source: GitHub Actions.

### 2. Cloudflare Worker

```bash
npm install -g wrangler
wrangler login
wrangler deploy
```

Domain wiring lives in `wrangler.toml` — uncomment the `routes` block and point at a subdomain you control.

### 3. Local Node API

```bash
npm install
npm start
# API listens on :3000
curl http://localhost:3000/password/sgr-a-star?length=20&count=3
```

## API endpoints (server.js)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/` | API info |
| GET | `/catalog` | List black holes with metadata |
| GET | `/clock/:source` | Current tick + phase from BH oscillation |
| GET | `/bit/:source` | Single bit from current flux state |
| GET | `/random/:source?bytes=N` | Random bytes seeded by BH state |
| GET | `/password/:source?length=N&count=N&...` | Generate passwords with cosmic + crypto entropy |
| POST | `/hash` | Hash input mixed with current BH state |
| POST | `/oracle` | Yes/no answer to a question |

### Password generation parameters

- `length` — 8 to 128 (default 20)
- `count` — 1 to 100 (default 1)
- `upper`, `lower`, `digit`, `symbol` — set to `0` to exclude (default all included)
- `ambig` — set to `1` to exclude look-alike chars 0/O/1/l/I

## Security note

The dashboard mixes black hole tick data with `crypto.getRandomValues()` (browser) or `crypto.randomBytes()` (Node). The cryptographic safety comes from the CSPRNG layer — the cosmic state is for the audit trail and the theme. The "Password" tab in the dashboard uses deterministic-only generation (no CSPRNG) for the rotation demo; that mode is not appropriate for real credentials.

Use the Bulk generator tab or the `/password` API endpoint for real password generation.

## License

MIT
