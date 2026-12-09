# API Documentation

Base URL: `http://localhost:8000`. Interactive docs (Swagger) are at `http://localhost:8000/docs` while the
backend runs. The Vite dev server proxies `/api/*` to the backend, so the dashboard always calls `/api/...`.

## Sign-in, roles and areas

Every endpoint except `GET /health`, `GET /api/auth/accounts`, `POST /api/auth/select` and `POST /api/auth/login`
needs `Authorization: Bearer <accessToken>`. For now the sign-in screen lists the six role accounts; choose
one and enter the demo password `1234` (`POST /api/auth/login`). Passwordless `POST /api/auth/select` is off
unless `PASSWORDLESS_LOGIN=1`. Missing or expired token → 401; wrong role or outside the user's area → 403.
Five roles: Field Director (one reserve), Range Officer (one range), Field Staff (one beat), Analyst and
Viewer (all reserves, read-only). Field reports, user management and the audit log are new endpoints.
Exact shapes, the role table and the demo accounts: `ml/CONTRACT.md`, "Auth, roles and field reports".

Passwords are stored as salted scrypt hashes; tokens are HS256 JWTs signed with `AUTH_SECRET` (or a secret
derived from the Postgres `DATABASE_URL`) and last 12 h.
Each request reloads the user, so a deactivated account stops working at once.

## ML endpoints (fire verifier and water forecast)

These serve the files the ML pipeline writes to `ml/outputs/`, unchanged, in the shapes fixed by
[`ml/CONTRACT.md`](../ml/CONTRACT.md). Each path is mounted twice: at the contract path and under `/api`
(for example `/alerts/verified` and `/api/alerts/verified`).

The real file is used when present (`alerts_verified.json`), otherwise the mock (`mock_alerts_verified.json`).
Set `VANADRISHTI_ML_OUTPUTS` to read from another folder.

| Method | Path | Query parameters | Returns |
| --- | --- | --- | --- |
| GET | `/api/alerts/verified` | `reserve`, `from`, `to` (YYYY-MM-DD), `label` | Verified fire alerts, newest first |
| GET | `/api/water/stress` | `reserve`, `week` (YYYY-Www) | 1 km water-stress grid (GeoJSON) |
| GET | `/api/water/tankers` | `reserve`, `week` | Tanker priority list (top 10) |
| GET | `/api/ml/status` | none | Which files are real or mock, and the forecast week |

`reserve` is one of `Mudumalai`, `Sathyamangalam`, `Anamalai`, `Bandipur`, `Nagarhole`.
`label` is one of `verified`, `uncertain`, `likely_false`.

### GET /api/alerts/verified

```http
GET /api/alerts/verified?reserve=Anamalai&from=2025-03-01&to=2025-03-31&label=verified
```

```json
[
  {
    "id": "FIRMS_20250310_0002",
    "lat": 10.331, "lng": 77.134,
    "date": "2025-03-10",
    "reserve": "Anamalai",
    "source": "VIIRS_SNPP_SP",
    "p_fire": 0.97, "ci_low": 0.96, "ci_high": 1.0,
    "label": "verified",
    "top_reasons": ["Burnable fuel before alert", "Warm background", "Hot thermal signal"]
  }
]
```

- `p_fire`: calibrated probability that the alert is a real vegetation fire (Venn-Abers).
- `ci_low` / `ci_high`: the Venn-Abers interval around `p_fire`.
- `label`: from a 90% conformal prediction set. `verified` = only "fire" is plausible,
  `likely_false` = only "no fire", `uncertain` = both or neither.
- `top_reasons`: the 3 largest SHAP contributions, in plain English.
- Alert coordinates are public NASA FIRMS data (3 decimals).

### GET /api/water/stress

```http
GET /api/water/stress?reserve=Mudumalai&week=2025-W14
```

A GeoJSON `FeatureCollection`. Each feature is a **1 km square cell** (never a point) with:

```json
{
  "cell_id": "MUD_0412", "reserve": "Mudumalai", "week": "2025-W14",
  "stress_0_1": 0.72, "days_to_dry": 11, "ci_days": [6, 17], "n_sources": 3
}
```

- `stress_0_1`: 0 = plenty of water, 1 = dry. For cells with at least 0.2 ha of January water it is the
  chance the water halves within 32 days (1.0 if already halved). For other cells it is the distance to the
  nearest cell with at least 0.1 ha of water, divided by 5 km.
- `days_to_dry`: forecast days until the cell's water falls below half its January area. `0` = already below
  half, `null` = too little water to forecast. Capped at the season end (10 June).
- `ci_days`: 90% interval on `days_to_dry` (conformal).
- `n_sources`: number of water bodies in the cell (a count, no locations).

### GET /api/water/tankers

```http
GET /api/water/tankers?reserve=Anamalai
```

```json
[{ "rank": 1, "cell_id": "ANA_0355", "reserve": "Anamalai", "days_to_dry": 15, "stress_0_1": 0.8 }]
```

Up to 10 cells, fewest days to dry first, then higher stress. Without `reserve` it is the list across all five
reserves; with `reserve` it is re-ranked within that reserve. Cells that are already dry (`days_to_dry = 0`)
are left out: a tanker cannot save them.

### GET /api/ml/status

```json
{
  "alerts_verified.json": { "source": "real", "file": "alerts_verified.json" },
  "water_grid.geojson":   { "source": "real", "file": "water_grid.geojson" },
  "tanker_list.json":     { "source": "mock", "file": "mock_tanker_list.json" },
  "water_week": "2025-W14"
}
```

`source` is `real`, `mock` or `missing`. The dashboard shows a "Demo data" banner for `mock` and
"ML output missing" for `missing`.

### Errors

| Status | When |
| --- | --- |
| 404 | `week` differs from the week of the available forecast (the detail names the available week) |
| 422 | Bad parameter: unknown reserve or label, malformed date or week, `from` after `to` |
| 503 | The output file (and its mock) is missing: run the ML pipeline or `ml/tools/make_mocks.py` |

## Incident and operations endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Service health check |
| GET | `/api/daily-brief` | AI daily brief for the dashboard |
| GET | `/api/incidents` | List incidents |
| GET | `/api/incidents/{id}` | One incident |
| POST | `/api/incidents` | Create and evaluate an incident |
| POST | `/api/incidents/{id}/evaluate` | Re-run decision intelligence (rule engine, confidence, explanation) |
| POST | `/api/incidents/{id}/dispatch` | Officer-confirmed dispatch |
| POST | `/api/incidents/{id}/resolve` | Resolve the incident and create a report |
| GET | `/api/units` | List dispatch units |
| GET | `/api/reports` | List reports |
| GET, POST, PATCH, DELETE | `/api/patrols/beats[/{id}]` | Patrol beats |
| GET, POST, PATCH, DELETE | `/api/patrols[/{id}]` | Patrols |
| GET | `/api/patrols/history` | Past patrols |
| GET, POST, PATCH, DELETE | `/api/patrols/assignments[/{id}]` | Patrol assignments |
| GET | `/api/patrols/recommendation` | Priority beat and AI recommendation |

When an incident is evaluated, its confidence score comes from the fire verifier if a verified alert lies
within 1 km and 1 day of it (`method: "conformal"`); otherwise from data completeness
(`method: "data_completeness"`). The evaluate response adds four optional fields to `aiRisk`
(not stored, so `GET` returns them as `null`):

| Field | Value |
| --- | --- |
| `confidenceMethod` | `"conformal"` or `"data_completeness"` |
| `confidenceInterval` | `[ci_low, ci_high]` (conformal only) |
| `confidenceLabel` | `verified`, `uncertain` or `likely_false` (conformal only) |
| `matchedAlertId` | id of the matched alert in `alerts_verified.json` (conformal only) |

Dispatch returns **409** when the unit is already deployed to another incident, or when the
incident is contained or resolved. Each incident's `dispatchedUnitsCount` always equals the
units assigned to it.

### Database

`DATABASE_URL` picks the database. `postgres://` and `postgresql://` URLs (Neon, Vercel Postgres)
use the psycopg 3 driver. If Postgres is unreachable the backend falls back to SQLite. On Vercel,
without `DATABASE_URL` the SQLite file is in `/tmp` of each serverless instance, so changes such as
dispatches and new patrols are not kept between requests.
