# VanaDrishti ML Data Contract

The only link between the ML side (`ml/`, Claude Code) and the app side (`frontend/`, Antigravity).
**Change this file first** whenever a data shape changes, then update both sides.

## Files written by ml (in `ml/outputs/`)

### alerts_verified.json — fire alerts after ML verification
```json
[
  {
    "id": "FIRMS_20250312_0042",
    "lat": 11.58,
    "lng": 76.55,
    "date": "2025-03-12",
    "reserve": "Mudumalai",
    "source": "VIIRS",
    "p_fire": 0.87,
    "ci_low": 0.74,
    "ci_high": 0.95,
    "label": "verified",
    "top_reasons": ["High FRP", "Dry fuel (low NDMI)", "No crop/industry nearby"]
  }
]
```
- `p_fire`: model probability of a real forest fire (0–1), calibrated with inductive Venn–Abers on a spatially held-out calibration set
- `ci_low` / `ci_high`: Venn–Abers probability interval (p0, p1); always `ci_low <= p_fire <= ci_high`
- `label`: `"verified"` | `"uncertain"` | `"likely_false"`, from a 90% Mondrian (class-conditional) conformal
  prediction set: {fire} → verified, {no fire} → likely_false, both or neither → uncertain
- `top_reasons`: exactly 3 short SHAP-based reasons, plain English
- Alert lat/lng is public FIRMS data, so it may be exact (rounded to 3 decimals).

### water_grid.geojson — water stress on a 1 km grid
GeoJSON FeatureCollection; each Feature is a 1 km square Polygon with properties:
```json
{
  "cell_id": "MUD_0412",
  "reserve": "Mudumalai",
  "week": "2025-W14",
  "stress_0_1": 0.72,
  "days_to_dry": 11,
  "ci_days": [6, 17],
  "n_sources": 3
}
```
- `stress_0_1`: 0 = plenty of water, 1 = dry
  - forecast cells (>= 0.2 ha of January water): probability the cell's water halves within the next 32 days;
    1.0 if it has already halved
  - all other cells: distance to the nearest cell with >= 0.1 ha of open water this week, / 5 km, capped at 1
- `days_to_dry`: predicted days until the cell's open water drops below 50% of its January level
  (null if the cell has too little water to forecast; 0 if already below 50%; capped at the season end, 10 June)
- `ci_days`: 90% interval on `days_to_dry` (survival quantiles widened by split-conformal calibration)
- The real file is `ml/outputs/water_grid.geojson` from `python -m water_forecast.train` (issue week set by `--issue-date`)
- `n_sources`: count of water bodies in the cell (count only)

### tanker_list.json — weekly priority list for water tankers
```json
[{ "rank": 1, "cell_id": "MUD_0412", "reserve": "Mudumalai", "days_to_dry": 11, "stress_0_1": 0.72 }]
```

## Hard rules
1. **No exact water-source coordinates in any output.** Water data is 1 km cells only (poaching risk).
2. Dates are ISO `YYYY-MM-DD`; weeks are ISO `YYYY-Www`.
3. Coordinates are WGS84 (EPSG:4326).
4. Reserves: `Mudumalai`, `Sathyamangalam`, `Anamalai`, `Bandipur`, `Nagarhole`.
5. Until real outputs exist, `ml/outputs/mock_*.json` follows this exact schema; the app reads mocks first, then switches to the real files.

## API (backend/app/api/ml.py; also mounted under /api)
- `GET /alerts/verified?reserve=&from=&to=&label=` → alerts_verified.json rows, newest first
- `GET /water/stress?reserve=&week=` → water_grid.geojson (404 if `week` is not the forecast week)
- `GET /water/tankers?reserve=&week=` → tanker_list.json (re-ranked within `reserve` when given)
- `GET /ml/status` → `source` (`real` | `mock` | `missing`) per file, and `water_week`
- Full reference: `docs/API_DOCUMENTATION.md`

## Auth, roles and field reports (backend; the frontend must follow this)

Every endpoint except `GET /health`, `GET /api/auth/accounts`, `POST /api/auth/select` and `POST /api/auth/login` needs `Authorization: Bearer <accessToken>`.
No token or an expired one → **401**; a role that may not do the action, or data outside the user's area → **403**.

### Sign in: choose a role, enter the demo password (current demo mode)
- `GET /api/auth/accounts` (no token) → `User[]`: the 6 role accounts below, in display order. The sign-in
  screen shows them as a role chooser; the chosen account's `username` goes to `POST /api/auth/login`.
- Demo password: all six role accounts use `1234` (or `DEMO_PASSWORD` if set). Each startup resets the six
  accounts to the current demo password; accounts made through `POST /api/users` are never touched.
- `ROLE_PICKER=0` ends demo mode: the list is empty, and without `DEMO_PASSWORD` the six accounts get a random
  password, so `1234` stops working.
- `POST /api/auth/select` `{ "username": ... }` (sign in with no password) is **off** (403) unless the server
  sets `PASSWORDLESS_LOGIN=1`. The frontend must not use it.

### Login with a password
- `POST /api/auth/login` `{ "username": "...", "password": "..." }` →
  `{ "accessToken": "...", "tokenType": "bearer", "expiresAt": "ISO time", "user": User }` (tokens last 12 h)
- `GET /api/auth/me` → `User`
- `User`: `{ "id", "username", "displayName", "role", "reserve", "rangeName", "beatId", "active" }`
  (`reserve` / `rangeName` / `beatId` are `null` when the user is not limited to one)

### Roles (`role`)
| Role | Area | May |
|---|---|---|
| `FIELD_DIRECTOR` | one reserve | everything in the reserve; the only role that may dispatch `AERIAL_TANKER` units; manage users of the reserve; read the audit log |
| `RANGE_OFFICER` | one range | create / evaluate / resolve incidents, dispatch ground and drone units, manage beats and patrols, field reports |
| `FIELD_STAFF` | one beat | read their range; report a new incident; file field reports; change only the `status` of patrols on their beat |
| `ANALYST` | all reserves | read everything, including the audit log; no changes |
| `VIEWER` | all reserves | read everything except users and the audit log; no changes (judges, visitors) |

The area of an incident or beat comes from its `sector`: `"<Reserve> TR - <Range> - ..."`.
ML endpoints are limited to the user's reserve (asking for another reserve → 403).

### Users (FIELD_DIRECTOR only, own reserve)
- `GET /api/users` → `User[]`
- `POST /api/users` `{ "username", "displayName", "password" (>= 10 chars), "role": RANGE_OFFICER | FIELD_STAFF | VIEWER, "rangeName", "beatId" }` → `User` (201)
- `PATCH /api/users/{id}` `{ "active": false }` → `User`

### Field reports (ground truth from staff)
- `POST /api/field-reports`
  - fire check: `{ "kind": "FIRE", "alertId" or "incidentId", "verdict": "FIRE" | "NO_FIRE" | "CANNOT_REACH", "note" }`
  - water check: `{ "kind": "WATER", "cellId": "MUD_0412", "verdict": "OK" | "LOW" | "DRY", "note" }`
  - `note` ≤ 500 chars; a water note with coordinate-like numbers is rejected (422): **1 km cells only**
  → `FieldReport` (201): `{ "id", "kind", "alertId", "incidentId", "cellId", "verdict", "note", "reserve", "username", "createdAt", "eventId" }`
- `GET /api/field-reports?kind=&reserve=` → `FieldReport[]`, newest first, within the user's area
- `GET /api/field-reports/agreement?reserve=` → model label vs staff verdict on alerts:
  `{ "n": 12, "agree": 10, "agreement": 0.83, "matrix": { "verified": {"FIRE": 9, "NO_FIRE": 1}, "uncertain": {...}, "likely_false": {...} } }`
  (`agree` counts verified+FIRE and likely_false+NO_FIRE; uncertain and CANNOT_REACH are not counted)

### Audit log (FIELD_DIRECTOR: own reserve; ANALYST: all)
- `GET /api/audit?limit=100` → `[{ "id", "at", "username", "role", "action", "targetType", "targetId", "reserve", "detail" }]`, newest first
- Actions logged: `LOGIN`, `LOGIN_ROLE`, `INCIDENT_CREATE`, `INCIDENT_EVALUATE`, `DISPATCH`, `RESOLVE`, `PATROL_CREATE`, `PATROL_UPDATE`,
  `PATROL_DELETE`, `BEAT_CREATE`, `BEAT_UPDATE`, `BEAT_DELETE`, `ASSIGNMENT_CHANGE`, `FIELD_REPORT`, `USER_CREATE`, `USER_UPDATE`

### Role accounts (always created at startup; password `1234` in demo mode, shared by all six)
| Username | Role | Area |
|---|---|---|
| `director.mudumalai` | FIELD_DIRECTOR | Mudumalai |
| `rfo.masinagudi` | RANGE_OFFICER | Mudumalai / Masinagudi Range |
| `guard.masinagudi` | FIELD_STAFF | Mudumalai / Masinagudi Range / BEAT-MASINAGUDI |
| `rfo.bhavanisagar` | RANGE_OFFICER | Sathyamangalam / Bhavanisagar Range |
| `analyst` | ANALYST | all |
| `viewer` | VIEWER | all |

## Events: the forest OS inbox (docs/SYSTEM_DESIGN.md)

Every alert, forecast and report becomes one **event**. All endpoints need a token and are limited to the
caller's area; Analyst and Viewer see all reserves read-only.

### Event
```json
{
  "id": "EVT-3f2a9c1b7d",
  "type": "fire_hotspot",
  "family": "FIRE",
  "title": "Fire alert, verified (98%)",
  "state": "NEW",
  "priority": "P1",
  "priorityScore": 0.98,
  "priorityReason": "Verified fire, probability 0.98",
  "observedAt": "2025-02-18",
  "createdAt": "ISO time", "updatedAt": "ISO time",
  "lat": 11.606, "lng": 76.717, "cellId": null,
  "reserve": "Mudumalai", "rangeName": null, "beatId": null,
  "confidence": 0.98, "confidenceLow": 0.98, "confidenceHigh": 0.99, "confidenceMethod": "venn_abers",
  "label": "verified",
  "sourceId": "fire-verifier", "sources": ["fire-verifier"], "modelVersion": "fire-verifier@2025",
  "assigneeId": null, "assigneeName": null,
  "mergedCount": 0,
  "details": { "alertId": "FIRMS_20250218_0031", "satellite": "VIIRS_NOAA20_SP", "reasons": ["Hot thermal signal", "..."] }
}
```
- `type` → `family`: `fire_hotspot` → FIRE; `water_dryup_risk` → WATER (more types later, same shape).
- `state`: `NEW` | `ASSIGNED` | `VERIFYING` | `RESOLVED` | `FALSE_ALARM` | `MERGED` | `EXPIRED`.
- `priority`: `P1` (score ≥ 0.7) | `P2` (≥ 0.4) | `P3` (≥ 0.2) | `P4`; `priorityReason` says why in words.
- `label`: `verified` | `uncertain` | `likely_false` for fire; `null` otherwise.
- `confidenceMethod`: `venn_abers` (fire), `split_conformal` (water), `null` for manual events.
- **Water events are 1 km cells**: `lat`/`lng` is the cell centre, `cellId` is set; never a water-source point.
- `rangeName` / `beatId` are null until beat boundaries exist; `reserve` comes from the reserve boundary.
- Water `details`: `{ "cellId", "daysToDry", "ciDays": [lo, hi], "stress": 0.72, "week": "2025-W14" }`.
- `mergedCount`: how many duplicate signals were folded into this event (1 km, 24 h, same family).
- Fire `details.labelCounts`: how many of the event's alerts had each verifier label, e.g. `{ "verified": 1, "uncertain": 3 }`
  (sums to `1 + mergedCount` for model alerts). The event's own `label` is its strongest alert's, so count
  "verified alerts" with `labelCounts.verified`, not `label × (1 + mergedCount)`.

### Who sees which events
| Role | Sees |
|---|---|
| FIELD_DIRECTOR | own reserve |
| RANGE_OFFICER | own range, plus own-reserve events with no range yet (so nothing is lost) |
| FIELD_STAFF | own beat, plus events assigned to them |
| ANALYST, VIEWER | all, read-only |

### Endpoints
- `GET /api/events?type=&family=&state=&priority=&reserve=&since=YYYY-MM-DD&bbox=w,s,e,n&limit=50&offset=0`
  → `{ "items": Event[], "total": 154 }`, sorted by priority score (highest first), then newest.
  Default excludes `MERGED`; pass `state=` explicitly to see them. `state=open` = `NEW`, `ASSIGNED` and `VERIFYING` together.
- `GET /api/events/{id}` → `Event` plus `"verdicts": Verdict[]` and `"history": [{ "at", "username", "action", "detail" }]`
- `PATCH /api/events/{id}` (RANGE_OFFICER, FIELD_DIRECTOR)
  - `{ "assigneeId": "USR-GUARD-MASINAGUDI" }` → state `ASSIGNED` (the assignee must be field staff or an RFO in the area);
    `{ "assigneeId": null }` → back to `NEW`
  - `{ "priority": "P1", "priorityReason": "Near village" }` → manual override (reason required, ≤ 200 chars)
- `GET /api/events/{id}/assignees` (RANGE_OFFICER, FIELD_DIRECTOR) → `[{ "id", "username", "displayName", "role", "rangeName", "beatId" }]`:
  exactly the people the PATCH below accepts as `assigneeId` (active field staff or RFOs in the event's area; an RFO only sees their own range)
- `PATCH /api/events/{id}` `{ "state": "VERIFYING" }` (FIELD_STAFF on their events, RFO, FD): "on my way"
- `POST /api/events/{id}/verdicts` (FIELD_STAFF on their events, RFO, FD)
  `{ "verdict": "FIRE", "note": "", "clientId": "uuid from the phone", "offlineCreatedAt": "ISO time or null" }` → `Verdict` (201)
  - FIRE family: `FIRE` → `RESOLVED`, `NO_FIRE` → `FALSE_ALARM`, `CANNOT_REACH` → `VERIFYING`
  - WATER family: `DRY` or `LOW` → `RESOLVED`, `OK` → `FALSE_ALARM`
  - Same `clientId` twice → the first verdict is returned (200), nothing duplicated (offline retries are safe)
  - Water notes with coordinate-like numbers → 422 (1 km cells only)
  - `Verdict`: `{ "id", "eventId", "verdict", "note", "username", "role", "at", "offlineCreatedAt", "modelVersion", "confidenceAtTime" }`
- `GET /api/geo-units?kind=RESERVE|RANGE|BEAT&geometry=false` → `[{ "id": "RES-MUDUMALAI", "kind", "name", "parentId", "reserve", "bbox": [w,s,e,n], "geometry": GeoJSON or null }]`
  (reserve outlines from OpenStreetMap; ranges and beats have no geometry yet)
- `GET /api/sources` → `[{ "id": "fire-verifier", "kind": "MODEL", "name", "version", "lastSuccessAt", "expectedEveryMinutes", "stale": false, "lagMinutes": null }]`
  (`stale` is true when `lastSuccessAt` is older than `expectedEveryMinutes`; null schedule = run by hand, never stale)
- Audit actions added: `EVENT_ASSIGN`, `EVENT_PRIORITY`, `EVENT_STATE`, `EVENT_VERDICT`, `EVENT_ATTACHMENT`.

### Photos and voice notes (field app)
- `POST /api/events/{id}/attachments` (FIELD_STAFF on their events, RFO, FD; any event state)
  `{ "kind": "PHOTO" | "VOICE", "mime": "image/jpeg", "dataBase64": "...", "clientId": "uuid from the phone",
     "durationSeconds": 42 (VOICE only), "offlineCreatedAt": "ISO time or null", "verdictClientId": "uuid or null" }`
  → `Attachment` (201): `{ "id", "eventId", "verdictId", "kind", "mime", "sizeBytes", "durationSeconds", "username",
     "at", "offlineCreatedAt", "url": "/api/attachments/ATT-..." }`
  - PHOTO: `image/jpeg` or `image/webp`, at most **300 KB** (compress on the phone). The server **removes all
    EXIF/metadata, including GPS**, before saving: a photo never carries a location (1 km rule).
  - VOICE: `audio/webm`, `audio/ogg` or `audio/mp4`, at most **60 s** (`durationSeconds` required) and **512 KB**.
  - The bytes must really be that type (file signature checked) → else 422. Too big → 413.
  - Same `clientId` again → the first attachment is returned (200): offline retries are safe.
  - `verdictClientId` links it to a verdict filed with that `clientId` (so photo + verdict sent offline stay together).
  - At most 10 attachments per event → 409 after that.
- `GET /api/attachments/{id}` (anyone who can see the event) → the file itself, with its `Content-Type`,
  `Cache-Control: private, max-age=86400`.
- `GET /api/events/{id}` now also returns `"attachments": Attachment[]` (metadata only, oldest first).

### Offline rules for the field app
- Every verdict, "on my way" and attachment made offline is queued on the phone with its own `clientId` and
  `offlineCreatedAt`, and sent in order when the phone is back online. Sending twice is harmless.
- Order inside a queue: `PATCH state=VERIFYING` → `POST verdicts` → `POST attachments`.
- A queued item the server refuses with 409 (event closed by someone else) or 404 (no longer in your area) is shown
  to the user and dropped from the queue; 5xx or no network → keep and retry later.
- Mock responses for frontend work: `ml/outputs/mock_events.json`, `mock_event_detail.json`, `mock_geo_units.json`, `mock_sources.json`.

### Ingest: how connectors and models send events (machines only)
- `POST /api/ingest` with header `X-Ingest-Key: <key>`; each source has its own key, set as a server secret
  `VD_INGEST_KEY_<SOURCE>` (e.g. `VD_INGEST_KEY_FIRMS`). No key set for a source = that source cannot ingest.
  ```json
  { "sourceId": "firms", "runId": "firms-2026-02-10T06:00Z", "version": "firms-connector@1",
    "records": [ { "externalId": "VIIRS_NOAA20_20260210_0612_11.6040_76.7150", "type": "fire_hotspot",
                   "observedAt": "2026-02-10", "lat": 11.604, "lng": 76.715, "confidence": 0.8,
                   "title": "VIIRS hotspot", "details": { "frp": 4.1, "satellite": "N20" } } ] }
  ```
  - At most 1000 records per call. Each record: `externalId` (≤ 128 chars), `type` (`fire_hotspot` | `water_dryup_risk`),
    `observedAt` (`YYYY-MM-DD`), `lat`, `lng`, and the optional Event fields (`title`, `confidence`, `confidenceLow`,
    `confidenceHigh`, `confidenceMethod`, `label`, `modelVersion`, `cellId`, `details` ≤ 4 KB).
  - **Routing:** inside a reserve outline → that reserve. Within 5 km outside → the nearest reserve, with
    `details.outsideKm`. Farther → rejected (`"outside all reserves"`).
  - **Water is 1 km cells:** a `water_dryup_risk` record must name a `cellId` that exists in the water grid; the
    server replaces `lat`/`lng` with that cell's centre, whatever was sent.
  - Same `(sourceId, externalId)` again → not duplicated (counted `skipped`, or `updated` if a NEW event's
    confidence/label changed). Fire within 1 km and 1 day of an open fire event → folded into it (`merged`).
  - Same `runId` again → the first run's result is returned, nothing is written twice (safe to retry).
  → `200` `IngestRun`: `{ "id", "sourceId", "runId", "status": "ok" | "partial" | "failed", "startedAt", "finishedAt",
    "received", "created", "merged", "updated", "skipped", "rejected", "errors": [{ "index", "externalId", "reason" }] }`
    (`partial` = some records rejected; `errors` lists at most 50). Bad or missing key → `401`.
  - The source's `lastSuccessAt` and `version` are updated on `ok`/`partial`, `lastError` on `failed`.
- `GET /api/ingest-runs?sourceId=&limit=50` (FIELD_DIRECTOR, ANALYST) → `IngestRun[]`, newest first.
- The startup load of the ML files (`fire-verifier`, `water-dryup`) goes through the same code and writes an `IngestRun`.

### Live fire feed (source `firms`, every 3 hours)
`ml/fire_verifier/live.py`, run by `.github/workflows/firms.yml`: new VIIRS near-real-time detections (S-NPP, NOAA-20,
NOAA-21) inside or within 5 km of a reserve, scored by the packaged verifier (`ml/models/fire_verifier/`, made by
`python -m fire_verifier.package_model`). Event fields as for `fire-verifier`, plus `details`:
`{ "satellite", "frp", "acqTime": "0745" (UTC), "firmsConfidence", "scored": true, "reasons": [3 texts], "weatherLagDays": 4 }`.
`scored: false` = Earth Engine was unavailable: no confidence or label yet; the next run sends it scored and the event
is updated in place (title, confidence, label, details). `weatherLagDays` = how old the newest ERA5-Land day was.

When `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are set on the server, one message lists the new fire events of an
ingest run (most urgent first). A retried runId sends nothing, and a failed send never fails the ingest.

### Field reports become event verdicts
`POST /api/field-reports` (above) keeps working. A fire check of an `alertId` that belongs to an event, or a water
check of a `cellId` with an open water event, also adds a `Verdict` to that event and moves its state by the
verdict rules. The report response gains `"eventId"` (null when no event matched).

### Old pages on events (counts)
Events merge duplicate fire alerts, so an inbox count is lower than an alert count: for one reserve and season,
`sum(1 + mergedCount)` over FIRE events = the number of alerts in `alerts_verified.json` for that season.

### Shared feature table (ML, planned)
One table per run: `ml/data/features/cells_8day/<reserve>/<year>.parquet`, rows = 1 km cell × 8-day period,
float32 columns (`cell_id`, `period_start`, `water_frac`, `vv_db`, `ndmi`, `ndmi_anom`, `rain_mm`, `rain_deficit`,
`lst_c`, `lst_anom`, `fire_count`, ...). Water, dry-season stress and conflict models read it; Earth Engine
exports only new periods. Not committed (`ml/data/` is ignored).

## Learning loop (M5)

### Model inputs and shadow scores on live fire events
- Every scored FIRMS event carries `details.features`: the model's inputs as numbers, keyed by name
  (the 27 numeric features of `fire_verifier/train.py` MODEL_FEATURES plus `wind_dir` as a compass word;
  `wind_dir_sin/cos` are derived from it). Not shown in the UI.
- While a shadow model exists, events also carry `details.shadow = { "version", "pFire", "label" }`.
  **Never shown to users**: only the Model Room compares it.

### Labels export
`GET /api/labels/export?family=FIRE&since=YYYY-MM-DD` (ANALYST, FIELD_DIRECTOR, or the retrain script with header
`X-Ingest-Key` of source firms) → JSON
`{ "items": LabelRow[], "counts": { "total", "fire", "noFire", "withFeatures", "dropped": { "cannotReach", "conflict" } } }`
- `LabelRow`: `{ "eventId", "externalId", "observedAt", "reserve", "rangeName", "lat", "lng", "label": 0|1,
  "verdictAt", "liveVersion", "liveP", "shadowVersion", "shadowP", "features": {...} | null }`.
  No usernames or user ids.
- Label rule: FIRE → 1, NO_FIRE → 0, CANNOT_REACH → not a label. The latest FIRE/NO_FIRE verdict on an event wins;
  if an event has both FIRE and NO_FIRE from different people, it is dropped as a conflict. Merged events count
  once (the parent).

### Model versions
`ModelVersion`: `{ "version", "family": "FIRE", "status": "live"|"shadow"|"retired", "createdAt", "promotedAt",
  "promotedBy", "promoteReason", "metrics": {...}, "card": "markdown" }`
- `GET /api/models?family=FIRE` (anyone signed in) → `{ "items": ModelVersion[], "comparison": Comparison | null }`.
- `Comparison` (live vs current shadow, on **field labels the shadow never trained on**: verdicts filed after the
  shadow was registered, on events both models scored):
  `{ "shadowVersion", "liveVersion", "n", "nFire", "nNoFire", "minLabels": 30, "minPerClass": 8,
     "brierLive", "brierShadow", "brierGain", "brierGainLow", "brierGainHigh" (95% paired bootstrap, gain > 0 = shadow better),
     "agreeLive", "agreeShadow" (share of labels on the right side of 0.5), "byRange": [{ "rangeName", "n", "agreeLive", "agreeShadow" }],
     "cvAucDelta" (from the shadow's metrics: candidate − live LORO ROC-AUC on satellite labels),
     "gate": { "passed": bool, "reasons": ["Only 4 field labels (need 30)", ...] } }`
- `GET /api/models/active?family=FIRE` (header `X-Ingest-Key` of source firms) → `{ "live": "fire-verifier@…", "shadow": "…" | null }`.
- `POST /api/models` (ingest key) `{ "version", "family", "metrics", "card" }` → registers it as the shadow (201);
  an earlier shadow becomes `retired`. Same version again → 200, unchanged.
- `POST /api/models/{version}/promote` (FIELD_DIRECTOR, ANALYST) `{ "reason": "≥ 10 chars" }` → the shadow becomes
  live, the old live becomes retired. **Gate, checked by the server (no override):** ≥ 30 held-out field labels with
  ≥ 8 of each class; Brier gain > 0 with its 95% interval above 0; `cvAucDelta ≥ −0.02`. Fails → 409 with the reasons.
  Audit `MODEL_PROMOTE`.

## Dry-season stress (M6)

Same 1 km cells and 16-day dry-season periods (1 Jan – 10 Jun) as the water forecast. Years 2019–2026.
No water-body locations anywhere: the only geometry is the 1 km cell.

### Components (each a 0–1 score, 1 = more stressed than this cell's normal for that period)
| id | source | raw value | normal = |
|---|---|---|---|
| `ndmi` | MODIS MOD09A1 (500 m, 8-day) | mean NDMI over the period | same cell, same period, other years |
| `rain` | CHIRPS daily (~5 km) | rain over the previous 60 days | same cell, same period, other years |
| `lst` | MODIS MOD11A2 (1 km, 8-day) | mean daytime land surface temperature | same cell, same period, other years |
| `water` | Sentinel-1/2 (water forecast table) | open water now / the cell's January level | same cell, same period, other years |
Score = share of the other years that were wetter/cooler than this one (an empirical percentile; the year itself
is left out of its own normal). `water` is null for cells without open water.
**Index** = mean of the available component scores (0–1); `level`: ≥ 0.8 `severe`, ≥ 0.6 `high`, ≥ 0.4 `moderate`,
else `normal`.

### stress_grid.geojson — one issue period, every cell
```json
{ "type": "FeatureCollection", "issueDate": "2026-04-01", "period": "2026-P05", "modelVersion": "stress@abc12345",
  "features": [{ "type": "Feature", "geometry": { "type": "Polygon", "coordinates": [...] },
    "properties": { "cell_id": "MUD_0412", "reserve": "Mudumalai", "index": 0.74, "level": "high",
      "components": { "ndmi": 0.81, "rain": 0.66, "lst": 0.77, "water": null },
      "forecast": { "waterLossNext": 0.12, "fireProbNext": 0.31, "skillVsClimatology": 0.18 } } }] }
```
`forecast` is null when the forecast does not beat climatology in testing (`stress_metrics.json`): then only the
index is shown.

### Endpoints
- `GET /api/stress/grid?reserve=` → stress_grid.geojson (anyone signed in; FD/RFO/field staff limited to their reserve).
- `GET /api/stress/summary?reserve=` → `[{ "reserve", "rangeName" | null, "cells", "index" (mean), "severe", "high",
  "topComponent": "ndmi" }]`. Grouped by range once beat/range boundaries exist; until then one row per reserve.
- Events: type `dry_season_stress`, family `WATER`, source `stress`, one per cell with level `severe`, capped at the
  20 most stressed cells per reserve; `confidence` = index; `details`: `{ "cellId", "period", "components", "forecast" }`.
- `GET /api/modules` (anyone signed in) → `[{ "id", "name", "eventTypes": [...], "layers": [{ "id", "kind", "source" }],
  "widgets": [{ "id", "page", "roles" }] }]`. The frontend shows what is listed; a module that is off is not listed.
  Modules now: `fire`, `water`, `stress`.

## Clearing verifier (M7)

Alerts: DIST-ALERT vegetation disturbance (Landsat + Sentinel-2, 30 m; the data behind Global Nature Watch / GFW land
cover change), confirmed pixels only, joined into patches of ≥ 0.5 ha inside the reserves. The live product keeps
about the last 12 months (from late November 2025).

**Label (automatic proxy):** a clearing is vegetation that is still gone after a full wet season. Same-season NDVI
(1 Oct – 30 Nov) of the year after vs the year before the alert: drop ≥ 0.15 on a vegetated patch (NDVI before ≥ 0.5)
→ 1 (clearing); drop ≤ 0.05 → 0 (recovered: burn scar, leaf fall, seasonal); in between → no label. Only when that
check starts ≥ 8 months after the alert (a first try with a 2–4 month gap labelled monsoon cloud and slow green-up as
clearing: 98% of its "clearings" were June–August alerts). With 12 months of live history this labels few alerts
(Dec 2026: 80, of which 2 clearings), so the team's hand check (below) is the ground truth for now.

**Gate:** the model's verdicts are shown only when it has ≥ 20 labels of each class and its pooled leave-one-reserve-out
ROC-AUC beats the alert's own DIST confidence with the 95% block-bootstrap lower bound of the gain > 0 (0.1° blocks).
Otherwise every alert has `label: "unverified"`, `p_clearing`/`ci_low`/`ci_high`: `null`, `top_reasons: []`.

### clearing_verified.json
```json
[{ "id": "DIST_2026-02-14_MUD_0012", "reserve": "Mudumalai", "lat": 11.583, "lng": 76.552, "date": "2026-02-14",
   "area_ha": 1.8, "p_clearing": 0.71, "ci_low": 0.63, "ci_high": 0.78, "label": "likely_clearing",
   "top_reasons": ["Large drop in vegetation", "Away from fire detections", "Compact patch"],
   "glad_agrees": true }]
```
- `lat`/`lng`: patch centre, 3 decimals (~100 m). `label`: `likely_clearing` | `uncertain` | `likely_natural` (90%
  conformal, like the fire verifier) | `unverified` (gate not passed). Same model maths as the fire verifier (leave-one-reserve-out, Venn-Abers,
  Mondrian conformal, SHAP reasons). Baseline to beat: the alert's own DIST confidence.
- Events: type `clearing_alert`, family `FOREST`, source `clearing-verifier`; only alerts of the last 120 days, at most 20
  per reserve (newest, then largest), so the inbox is not flooded. Field verdicts: `CLEARED` → RESOLVED, `NATURAL` →
  FALSE_ALARM, `CANNOT_REACH` → VERIFYING. Module `clearing` in `/api/modules` (widget `hand-check` for ANALYST);
  `details`: `{ "areaHa", "gladAgrees", "reasons", "label" }`. Unverified alerts get confidence from DIST
  confidence only and the event text says "Unverified satellite alert".

### Hand check (team, in the app)
- Each item: one alert patch with two Sentinel-2 image chips (true colour, 256 px ≈ 2.5 km): **before** (the season
  before the alert) and **after** (the latest clear season). Checkers never see the model's verdict or the proxy label
  (blind). Two different checkers per item.
- Labels: `CLEARING` (trees/vegetation removed, not coming back: felling, encroachment, quarry, road, landslide),
  `BURN` (fire scar), `SEASONAL` (leaf fall, dry grass), `OTHER`, `CANT_TELL`.
- `HandCheckItem`: `{ "id", "family": "CLEARING", "alertId", "reserve", "alertDate", "areaHa", "lat", "lng",
  "beforeDate", "afterDate", "labels": n }` (lat/lng 3 decimals; shown on a small map).
- `GET /api/handcheck/next?family=CLEARING` (ANALYST) → the next `HandCheckItem` this user has not labelled and that has
  fewer than 2 labels (204 when none left).
- `GET /api/handcheck/items/{id}/chips/{before|after}` (ANALYST, FIELD_DIRECTOR) → `image/jpeg`.
- `POST /api/handcheck/items/{id}/labels` (ANALYST) `{ "label", "note" }` → 201; one label per user per item (409 again).
- `GET /api/handcheck/progress?family=CLEARING` → `{ "items", "labelled1", "labelled2", "mine", "agreement" }`
  (`agreement` = share of doubly labelled items where both agree, excluding CANT_TELL).
- `GET /api/handcheck/export?family=CLEARING` (ANALYST, FIELD_DIRECTOR) →
  `[{ "alertId", "stratum", "stratumWeight", "labels": [{ "label", "checker": "A"|"B" }] }]` (checkers anonymised).
- Items and chips are files, made by `python -m clearing.handcheck` and committed:
  `ml/outputs/handcheck_clearing/items.json` (`[{ ...HandCheckItem without labels, "stratum", "stratumWeight" }]`) and
  `ml/outputs/handcheck_clearing/chips/<id>_{before|after}.jpg` (≤ 60 KB each). The server seeds items from the file
  at startup (add-only) and serves chips from disk. Sample: 200 alerts, seeded, stratified by season (dry Dec–May /
  wet Jun–Nov) × size (< 2 ha / ≥ 2 ha), 50 per stratum; `stratumWeight` = the stratum's share of all alerts.
- Results (from `clearing.evaluate`, `ml/outputs/clearing_handcheck_results.json`): truth = the label both checkers
  agree on (CANT_TELL and disagreements left out and counted). Share of alerts that are real clearings (and of each
  class), stratified estimate with 95% interval (Olofsson et al. 2014) and unweighted with a Wilson interval; Cohen's
  κ between checkers; agreement of the automatic proxy with people; precision of `likely_clearing` once the model is
  shown. Producer's accuracy needs places without alerts, which this sample does not have: not reported.
## Monthly report (M9)

`GET /api/reports/monthly?reserve=<name>&month=YYYY-MM&format=json|csv` — FIELD_DIRECTOR, RANGE_OFFICER, ANALYST.
- Area rules as the inbox: a director or RFO may only ask for their own reserve (403 otherwise); an RFO's report covers
  their range only (events with no range included, as in the inbox). An analyst may ask for any reserve.
- `month` must be a finished month or the current one (422 for a future month). Events are those **observed** in the
  month (`observedAt`), merged duplicates left out. States are as at `generatedAt` (stated on the report).
- Every report download is audited (`REPORT_MONTHLY`).

`format=json` (data for the PDF):
```json
{ "reserve": "Mudumalai", "rangeName": null, "month": "2026-11", "generatedAt": "...", "generatedBy": "Field Director, Mudumalai",
  "totals": { "events": 41, "open": 9, "resolved": 20, "falseAlarm": 12, "verified": 30, "verdicts": 33,
              "medianResponseHours": 5.4, "photos": 7, "voiceNotes": 2 },
  "byType": [ { "type": "fire_hotspot", "family": "FIRE", "events": 25, "open": 3, "resolved": 14, "falseAlarm": 8,
                "verdicts": 22, "medianResponseHours": 4.1 } ],
  "byRange": [ { "rangeName": "Masinagudi Range", "events": 12, "open": 2, "verdicts": 10, "medianResponseHours": 3.2 } ],
  "fire": { "alerts": 25, "modelLabels": { "verified": 10, "uncertain": 9, "likely_false": 6 },
            "fieldChecked": 22, "fieldFire": 13, "fieldNoFire": 8, "modelAgreement": 0.81 },
  "water": { "cellsAtRisk": 6, "cellsChecked": 4, "dry": 1, "low": 2, "ok": 1 },
  "clearing": { "alerts": 5, "areaHa": 9.4, "cleared": 1, "natural": 2, "unverified": 5 },
  "stress": { "cells": 900, "index": 0.41, "severe": 0, "high": 2, "topComponent": "ndmi",
              "issueDate": "2026-04-01", "period": "2026-P05", "modelVersion": "stress@18070c10" },
  "sources": [ { "id": "firms", "name": "...", "runs": 240, "ok": 238, "failed": 2, "lastRunAt": "..." } ],
  "modelChanges": [ { "at": "...", "action": "MODEL_PROMOTE", "detail": "..." } ],
  "notes": [ "No FIRMS data for 3 days (2026-11-04 to 2026-11-06)." ] }
```
- `verified` = events with at least one field verdict. Response time = first verdict minus the event's `createdAt`,
  in hours; median over events with a verdict (null when none).
- `modelAgreement`: share of field-checked fire events (FIRE / NO_FIRE) where the model label agreed
  (verified ↔ FIRE, likely_false ↔ NO_FIRE; uncertain counts as not agreeing); null when none.
- `stress`: the **latest** stress issue for the reserve, whatever the report month (null if no stress file);
  `issueDate`/`period` say which issue it is, so the page must label it "Latest stress issue", not the month's. `sources`: ingest runs in the month.
- `notes`: plain-language gaps (a source with no ok run for ≥ 2 days in the month; no verdicts at all).

`format=csv`: one row per event, header
`event_id,type,family,title,observed_at,state,priority,priority_score,range,beat,cell_id,lat,lng,model_label,confidence,first_verdict,first_verdict_at,response_hours,verdicts,photos,voice_notes`.
`lat`/`lng` are empty for WATER events (`cell_id` only) and 3 decimals otherwise. No usernames. File name
`vanadrishti_<reserve>_<YYYY-MM>.csv`.
