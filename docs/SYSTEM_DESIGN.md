# VanaDrishti Forest OS — System Design (v2)

Status: **proposal**, nothing below is built yet unless marked *exists*. Today's app is described in
[SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md); this document says how it grows into a forest operating system.

**One sentence:** every signal about the forest (a fire pixel, a drying waterhole, a clearing, a conflict report)
becomes one *event* in one inbox; the system checks it, ranks it, sends it to the beat that owns the ground,
and keeps the officer's verdict as a training label.

---

## 1. Requirements

### 1.1 Who uses it

| Actor | Kind | Wants |
|---|---|---|
| Field Director (FD) | person, one reserve | Reserve picture, high-priority events, aerial dispatch, users, audit |
| Range Officer (RFO) | person, one range | Triage inbox for the range, assign to beats, dispatch ground crews, close events |
| Field Staff / guard | person, one beat, phone, often offline | "What do I check today", report Fire / No fire / Can't reach, water OK / Low / Dry, photo, voice note |
| Analyst | person, all reserves, read-only | Model quality, agreement with field verdicts, exports for papers |
| Viewer | person, read-only | Overview, no admin |
| Connector | machine | Push outside alerts (FIRMS, GWIS, Global Nature Watch) into the inbox |
| ML producer | machine | Push model outputs (fire scores, water dry-up, stress) with model version and confidence |
| Scheduler | machine | Run connectors and producers on time |

### 1.2 What it must do (functional)

| ID | Requirement | Exists today? |
|---|---|---|
| F1 | One event store for all event types, each with type, location, time, priority, state, confidence, source | No (incidents and ML files are separate) |
| F2 | Beat → Range → Reserve hierarchy with boundaries; every event belongs to the smallest unit containing it | Partly: beats exist as names, no boundaries |
| F3 | Pull outside alerts automatically on a schedule | No (FIRMS is loaded by hand for training) |
| F4 | ML models score or create events and say which model version did it | Partly: files in `ml/outputs/` |
| F5 | Merge duplicates (FIRMS pixel + FSI SMS for one fire = one event) | No |
| F6 | Priority score and an inbox sorted by it, scoped by role and area | Partly: role scoping exists |
| F7 | State flow new → assigned → verifying → resolved / false alarm, with who and when | Partly: incident status |
| F8 | Field verdicts stored as labels; agreement between model and field measured | Yes (field reports + agreement endpoint) |
| F9 | Retrain models from labels; new version runs in shadow before it replaces the old one | No |
| F10 | Plug-in modules: a new problem adds event types, map layers and a widget without changing the core | No |
| F11 | Field app works offline, in Tamil / Kannada / Malayalam / English, photo and voice note | No (phone layout exists) |
| F12 | Monthly reports (PDF / CSV) per reserve and range | No |
| F13 | Every action audited | Yes |

### 1.3 Qualities (non-functional)

| Quality | Target | Why |
|---|---|---|
| Freshness | FIRMS events in the inbox ≤ 3 h after NASA publishes | Polar satellites pass ~1:30 am/pm; faster pulls add nothing |
| Inbox speed | List and map load < 1 s for one reserve | Officers on 4G |
| Field offline | A guard can file reports with no signal; they sync later | Beats have no coverage |
| Availability | Best effort (free tiers); stale data must be *visible*, never silent | No paid SLA |
| Cost | ₹0 running cost (Vercel Hobby, Neon free, GitHub Actions free, Earth Engine non-commercial) | Student project |
| Privacy | Water sources and animal locations never shown finer than 1 km; no Forest Rights Act claimant data | Poaching risk, people's land |
| Honesty | Every number shows source, model version, confidence; unverified ML alerts cannot trigger enforcement | Officer trust |
| Reproducibility | Fixed seeds, spatial/temporal splits, versioned models | Papers |

### 1.4 Constraints

- 3 students; laptops only, no GPU, no Colab. Earth Engine does pixel work server-side.
- Backend: FastAPI on **Vercel serverless** (one request at a time, 30 s limit, nothing runs in the background).
- Database: **Neon Postgres** (free: 0.5 GB). PostGIS is available as an extension.
- Frontend: React + Vite, built by Antigravity in `frontend/` only.
- `ml/CONTRACT.md` changes before any shape changes; every module gets a pytest test.

### 1.5 Load estimate (5 reserves)

| Stream | Volume | Note |
|---|---|---|
| FIRMS VIIRS alerts | ~2,700 in 2019–2025 ≈ 400/year, peak ~30/day in Feb–Apr | Measured from our dataset |
| Water forecast | 4,470 cells × 23 periods/year ≈ 100k rows/year | Only *at-risk* cells become events (~50–400 per run) |
| Disturbance alerts (GNW) | est. tens to a few hundred/month | Estimate, measure in pilot |
| Field reports | ≤ 50/day in season | |
| Users | < 100 | |

Conclusion: **≤ 20k events/year, < 100 MB/year**. One Postgres database is enough for years; no queue, no
cache server, no microservices.

---

## 2. High-level design

```text
 OUTSIDE SOURCES                 SCHEDULER (GitHub Actions cron)             CORE (Vercel: FastAPI + Neon Postgres/PostGIS)
 ───────────────                 ───────────────────────────────            ────────────────────────────────────────────────
 NASA FIRMS API ───────┐
 GWIS fire danger ─────┼──► Connectors: fetch() → to_events() ──┐
 Global Nature Watch ──┘     every 3 h / daily                  │  POST /api/ingest (machine token, idempotent)
                                                                ├──────────────────────────────►  ┌──────────────────────┐
 EARTH ENGINE (Google) ◄──── ML producers (scheduled or laptop) │                                  │ Ingest: validate,    │
   Sentinel-1/2, ERA5,        fire scorer, water dry-up,  ──────┘                                  │ upsert, dedupe,      │
   CHIRPS, MODIS LST          dry-season stress                                                    │ route to beat,       │
                                                                                                   │ score priority       │
                                                                                                   └─────────┬────────────┘
                                                                                                             ▼
   ┌──────────────────────────── events · geo_units · sources · verdicts · attachments · users · audit_log ─────────┐
   └───────────────┬──────────────────────────────────────────────────────────────┬────────────────────────────────┘
                   ▼                                                              ▼
       Dashboard (React, role views)                                   Field app (PWA, offline outbox)
       inbox · map · event detail · module widgets                     my beat today · verdict · photo · voice
                   │                                                              │
                   └───────────── verdicts ─────► labels ─────► retrain job (laptop, monthly) ─► new model version
                                                                                  (shadow first, then promote)
```

### 2.1 Life of one fire alert

```text
 1. NASA publishes a VIIRS pixel at 13:40.
 2. 15:00 GitHub Actions runs the FIRMS connector → POST /api/ingest  {source: firms, externalId: <pixel id>, ...}
 3. Ingest: upsert by (source, externalId) → no duplicate on retry.
            point-in-polygon → BEAT-MASINAGUDI (Masinagudi Range, Mudumalai).
            dedupe: no other FIRE event within 1 km / 24 h → new event, state NEW.
 4. Fire scorer (next run) reads NEW fire events, pulls Sentinel-2 / weather features in Earth Engine,
    writes p_fire 0.91, interval [0.86, 0.95], SHAP reasons, model fire-verifier@2026.12 → label "verified".
 5. Priority = 0.91 × fire weight × asset weight (near tiger habitat) → P1.
 6. Inbox: RFO Masinagudi sees it at the top; assigns guard.masinagudi → state ASSIGNED.
 7. Guard (offline) walks there, taps "Fire", adds photo → stored in outbox → syncs at 18:20 → state VERIFYING → RESOLVED.
 8. Verdict FIRE saved as a label (event id, model version, p_fire, verdict, who, when).
 9. Monthly: retrain on new labels → fire-verifier@2027.01 runs in shadow; promote only if it beats the old one
    on the held-out reserve.
```

---

## 3. Deep dive

### 3.1 Data model (Postgres + PostGIS)

Shaped like EarthRanger/Gundi (**events** and **observations**) so exporting to SMART/EarthRanger later is a small
adapter, not a rewrite.

```text
geo_units      id, kind (RESERVE|RANGE|BEAT), name, parent_id, geom (MultiPolygon 4326), source, version
sources        id (firms|gwis|gnw|fire-verifier|water-dryup|stress|field|manual), kind (CONNECTOR|MODEL|PERSON),
               version, last_success_at, last_error, expected_every_minutes
events         id, type, family (FIRE|WATER|LAND|WILDLIFE|OPS), geom (Point, display rounded per type),
               cell_id (1 km grid, for sensitive types), observed_at, created_at, updated_at,
               state, priority (P1..P4), priority_score, confidence, confidence_low, confidence_high,
               confidence_method, label (verified|uncertain|likely_false|null),
               geo_unit_id (smallest unit), reserve, range_name, beat_id,
               assignee_id, parent_event_id (merged into), details JSONB (validated per type),
               primary_source_id, model_version
event_sources  event_id, source_id, external_id, received_at, raw JSONB     -- UNIQUE(source_id, external_id)
verdicts       id, event_id, user_id, verdict, note, at, offline_created_at, model_version_at_time, p_at_time
attachments    id, event_id | verdict_id, kind (PHOTO|VOICE), url, sha256, at
observations   id, source_id, subject (patrol/unit), geom, recorded_at                        -- patrol tracks later
ingest_runs    id, source_id, started_at, finished_at, ok, received, created, merged, error   -- monitoring
users, audit_log                                                                               -- exist
```

`incidents` stays as the *operational* record (dispatch, units, resolve report) and links to its events
(`incidents.event_id`). Existing `field_reports` become `verdicts` (migration copies them).

**Event type registry** (code, not a table), one entry per type:

| Type | Family | Producer | Details (JSON Schema) | Location shown |
|---|---|---|---|---|
| `fire_hotspot` | FIRE | FIRMS connector + fire scorer | frp, brightness, satellite, scan, p_fire, shap_reasons | exact pixel (375 m) |
| `fire_danger` | FIRE | GWIS | fwi, class, valid_for | layer, not inbox |
| `water_dryup_risk` | WATER | water model | days_to_half, interval, current_fraction | **1 km cell only** |
| `dry_season_stress` | WATER | stress model | water, ndmi_anomaly, rain_deficit, lst_anomaly, score | beat |
| `disturbance` | LAND | GNW connector + clearing verifier | alert_system, confidence, area_ha, p_clearing | exact |
| `hwc_report` | WILDLIFE | field / import | species, kind (crop, property, injury, death) | **1 km cell only** |
| `carcass` | WILDLIFE | field | species, suspected cause | **1 km cell only** |
| `patrol_gap` | OPS | rule | beat, days_since_patrol | beat |

### 3.2 State machine

```text
   NEW ──assign──► ASSIGNED ──field starts──► VERIFYING ──verdict──► RESOLVED
    │                 │                          │                     (verdict = real)
    │                 └──────────────────────────┴──verdict──► FALSE_ALARM
    ├──merge──► MERGED (points to parent event)
    └──auto-expire after N days with no action──► EXPIRED   (counted, never silently dropped)
```

Rules: only RFO/FD assign; field staff move their own beat's events to VERIFYING/RESOLVED/FALSE_ALARM by
filing a verdict; ML can never move an event past NEW on its own; every transition is audited.

### 3.3 Pipeline steps inside ingest

1. **Validate** against the type's JSON Schema; reject with 422 and record in `ingest_runs`.
2. **Idempotent upsert** on (source, externalId): retries never duplicate.
3. **Route**: `ST_Contains(beat.geom, point)` → beat; else range; else reserve; else *outside* (kept, flagged).
   Until beat polygons arrive, use reserve polygons from WDPA and our current sector strings.
4. **Dedupe**: same family, distance ≤ 1 km, time ≤ 24 h, and not RESOLVED → attach as another source of the
   existing event (keeps every source, raises confidence) instead of creating a new one.
5. **Priority**: `score = type_weight × confidence × asset_weight × recency_decay`;
   bands P1 ≥ 0.7, P2 ≥ 0.4, P3 ≥ 0.2, else P4. Weights live in one config file and are shown in the UI ("why P1").
6. **Audit** and return `{created, merged, rejected}`.

### 3.4 API (new, all under `/api`, all scoped by role and area)

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/events?type=&state=&priority=&bbox=&since=` | all roles (scoped) | Inbox and map |
| GET | `/events/{id}` | all (scoped) | Detail: sources, history, verdicts, model reasons |
| PATCH | `/events/{id}` | RFO, FD | assign, change priority with reason, merge |
| POST | `/events/{id}/verdicts` | Field Staff, RFO, FD | Verdict + note (+ attachments); accepts `offlineCreatedAt` |
| POST | `/events` | Field Staff, RFO, FD | Manual report (e.g. conflict, carcass) |
| POST | `/ingest` | machine token per source | Batch of events from a connector or model |
| GET | `/geo-units?kind=&parent=` | all | Boundaries (simplified) |
| GET | `/sources` | all | Health: last success, lag, errors (drives the "data is stale" banner) |
| GET | `/modules` | all | Module manifest: event types, layers, widgets the frontend should show |
| GET | `/labels/export?type=` | Analyst | Verdicts joined with model outputs, for retraining and papers |
| GET | `/reports/monthly?reserve=&month=` | FD, RFO, Analyst | CSV / PDF |

Existing endpoints stay; `/alerts/verified` and `/water/*` become thin views over `/events` during migration.

### 3.5 Connectors and ML producers

Same interface in `ml/connectors/<name>.py` and `ml/producers/<name>.py`:

```python
class Connector:
    source_id: str
    def fetch(self, since: datetime) -> list[dict]: ...      # raw records from outside
    def to_events(self, raw: list[dict]) -> list[dict]: ...  # contract-shaped events
```

| Job | Runs where | How often | Notes |
|---|---|---|---|
| FIRMS connector | GitHub Actions cron | every 3 h | `FIRMS_MAP_KEY` as repo secret (set by you) |
| GWIS fire danger | GitHub Actions | daily | Map layer (WMS link), not inbox events |
| GNW disturbance | GitHub Actions | daily | Area = 5 reserve polygons |
| Fire scorer | GitHub Actions with an Earth Engine service account, or the laptop | every 3 h / daily | Service account key = repo secret (set by you); laptop fallback |
| Water dry-up | Laptop | every 16 days | Long Earth Engine exports |
| Dry-season stress | Laptop | every 8 days | New model |
| Retrain + shadow | Laptop | monthly | Writes a new model version; promote is a manual, audited step |

**Why not inside Vercel:** serverless functions stop after 30 s and cannot run timers. GitHub Actions gives free
scheduled Python with secrets and logs; the laptop keeps the long Earth Engine work.

**Failure handling:** each job retries 3× with backoff, then writes `ingest_runs.ok = false`. `/sources` shows lag;
the dashboard shows "FIRMS data 7 h old" when a source is late. GitHub emails on failed runs.

### 3.6 Modules (plug-ins)

A module = event types + producer + map layers + widget, declared in one manifest:

```yaml
id: water
eventTypes: [water_dryup_risk, dry_season_stress]
layers: [{id: water-stress, kind: choropleth, source: /api/events?type=water_dryup_risk}]
widgets: [{id: tanker-list, page: reserve-today, roles: [FIELD_DIRECTOR, RANGE_OFFICER]}]
roles: {verdict: [FIELD_STAFF, RANGE_OFFICER, FIELD_DIRECTOR]}
```

The core never imports a module; the frontend reads `/api/modules` and renders what is listed. Turning a module
off is one line.

### 3.7 Feedback loop (the long-term asset)

```text
 verdict ─► labels (event, model_version, p, verdict, who, when)
         ─► /labels/export ─► retrain (spatial + temporal holdout, fixed seed)
         ─► candidate model ─► shadow: scores every event next to the live model, shown to Analyst only
         ─► promote if better on held-out reserve and calibration holds ─► audit "MODEL_PROMOTE"
```

Guard rails: verdicts from one beat are capped per batch (one keen guard can't dominate); "Can't reach" is never
a label; field-vs-model agreement is reported per range.

### 3.8 ML models

**Recipe (same for every model; only data and labels change):**

```text
 1. Data       Earth Engine reduces pixels to tables (1 km cells, alert points, beats) → laptop gets CSV
 2. Labels     what is "true": satellite evidence, field verdicts, department records
 3. Features   weather, vegetation, water, terrain, land cover, history (all free in Earth Engine)
 4. Model      LightGBM by default (fast on CPU, handles missing data, works on small data)
 5. Test       spatial or time holdout only (leave-one-reserve-out / future year), never a random split;
               must beat a simple baseline, with 95% block-bootstrap intervals
 6. Trust      conformal intervals (how sure) + SHAP (top 3 reasons in plain words)
 7. Output     events into the inbox, each with model version, confidence and reasons
 8. Learn      field verdicts → labels → monthly retrain → shadow → promote only if better (3.7)
```

Every model gets the same layout: `ml/<model>/build_dataset.py`, `train.py`, `predict.py`, a pytest test,
seed 42, and a model card JSON (version, data window, features, metrics, conformal thresholds).

**The six models:**

| Model | Status | Label (what "true" means) | Key features | Baseline to beat |
|---|---|---|---|---|
| Fire verifier | *exists* (ROC-AUC 0.676) | Sentinel-2 burn scar (dNBR) after the alert; later field Fire / No fire | Hotspot brightness, FRP, dryness, land cover, past fires | Rule engine, FIRMS confidence |
| Water dry-up | *exists* (C-index 0.743) | Day open water in a 1 km cell halves (Sentinel-1/2) | Water trend, rain, ERA5 heat, history | Climatology, persistence, water balance |
| Dry-season stress | new, free data | Step 1: none (index). Step 2: next-16-day water loss and fire per beat | Water loss, NDMI anomaly, CHIRPS rain shortfall, MODIS LST anomaly | Last period's value, climatology |
| Clearing verifier | new, free data | Whether a Global Nature Watch alert is a real clearing (before/after Sentinel-2 + team hand check) | Vegetation drop size and shape, Sentinel-1 change, slope, roads nearby | The alert's own confidence |
| Conflict risk map | needs department data | Conflict records (e-Parihara) per 1 km cell per month | Distance to forest edge, cropland, crop season (NDVI), water, roads, villages, terrain | Distance to forest edge alone |
| Senna regrowth | needs department data | Field-checked regrowth on cleared plots | Vegetation recovery curve after clearing date, red-edge bands, rain | "Regrown if NDVI returns to pre-clearing level" rule |

**How each new one starts:**

1. **Dry-season stress** (first; needs nothing new). Start as a transparent index: four anomaly scores combined
   per beat, each shown. Check it against known events (Moyar low in March 2026, Kabini 2024, our water dry-up
   results). Then make it a forecast of next-period water loss and fire per beat, so it can be tested.
2. **Clearing verifier.** Copy the fire verifier: swap FIRMS for Global Nature Watch alerts and burn scars for
   before/after vegetation change; keep leave-one-reserve-out. The team hand-checks about 200 alerts.
3. **Conflict risk.** Presence-vs-background training with spatial block CV (conflict points cluster; random
   splits inflate AUC to ~0.9). Output: risk per 1 km cell per month, never animal locations.
4. **Senna regrowth.** Time-series recovery curve per cleared plot, then a classifier trained on plots the field
   team has checked.

**Evaluation metrics (what each model is judged on):**

| Model | Ranking / skill | Calibration and uncertainty | Operational number officers understand |
|---|---|---|---|
| Fire verifier | ROC-AUC, PR-AUC (shown next to the fire share, its no-skill line) | Brier score, reliability curve, conformal coverage and singleton rate per class | False alarms removed while keeping 95% of real fires |
| Water dry-up | Harrell's and Uno's C-index (Uno handles censoring), time-dependent AUC at 16 / 32 / 64 days | Integrated Brier score (censoring-weighted), interval coverage and width | Precision@10 of the tanker list; MAE in days on cells that did dry |
| Dry-season stress | Index: Spearman with next-period water loss and fire count; forecast: skill vs climatology `1 − MSE/MSE_clim` | CRPS if probabilistic | Known stress events caught in the top 10% of beats, and how many days early |
| Clearing verifier | ROC-AUC, PR-AUC, F1 | Brier, reliability curve | User's and producer's accuracy; area-adjusted accuracy (Olofsson good practice) |
| Conflict risk | Spatial-block AUC, continuous Boyce index (right for presence-only data) | Not absolute (presence-background) | Share of incidents inside the top 10% of risk area |
| Senna regrowth | Per-class user's / producer's accuracy, F1 | Reliability curve | Months between real regrowth and detection |

Every metric comes with a 95% block-bootstrap interval (blocks = cell or reserve-month), and every gain over a
baseline is a *paired* bootstrap difference. Folds keep a spatial buffer (≥ 2 km) so neighbouring cells don't
leak. Hyperparameters, if tuned, are tuned inside the training folds only (nested), never on the test reserve.

**Efficiency:**
- One shared feature table: 1 km cell × 8-day period, built once in Earth Engine and stored as float32 Parquet,
  read by water, stress and conflict models (only new columns are exported, not whole tables).
- Export only what changed since the last run (incremental by period); keep raw exports out of git.
- LightGBM: `n_jobs=8` (physical cores), early stopping on a held-out fold, `deterministic=True`, seed 42;
  tuning at most 50 trials, small trees (`num_leaves` 7–31) for small label sets.
- Score only new events (`state=NEW`, no score yet), not the whole history.
- Model files saved with their card; `predict.py` loads once and scores in batches.

**Rules for all models:** a baseline is always reported, including when the model loses; intervals must reach
their stated coverage on held-out data; weather is a coarse covariate (IMD 1°, ERA5 ~9 km); outputs follow
`ml/CONTRACT.md`; sensitive outputs stay at 1 km.

**Not training:** own fire or deforestation detector, fire-danger index, camera-trap model (use SpeciesNet),
landslide model, sandalwood or under-canopy Lantana detection, disease detection, credit-grade carbon.

### 3.9 Field app (PWA)

- Installable from the same site; service worker caches the app shell and today's beat events.
- IndexedDB **outbox**: verdicts, photos (compressed ≤ 300 KB), voice notes (≤ 60 s) queue offline, sync with
  retries; server de-duplicates by client-generated id.
- Strings in English, Tamil, Kannada, Malayalam; big buttons (48 px), works one-handed.
- Shows only the guard's beat; never shows water-source points.

### 3.10 Security and ethics

- People: JWT roles and areas (exists). Machines: one ingest token per source, scoped to its event types.
- Sensitive types (`water_*`, `hwc_report`, `carcass`) store and return the **1 km cell**, never the exact point.
- No Forest Rights Act claimant data, no personal locations of villagers.
- Before real use: `ROLE_PICKER=0`, unique passwords, `AUTH_SECRET` set, Vercel 2FA.

---

## 4. Scale and reliability

| Concern | Plan |
|---|---|
| Size | ≤ 20k events/year; Neon free 0.5 GB lasts years. Raw payloads older than 1 year trimmed |
| Speed | Indexes on (reserve, state, priority), GiST on geom; boundaries simplified for the map |
| Spikes | Fire season ~30 FIRMS alerts/day: trivial; ingest is batched |
| Outages | Vercel or Neon down → field app keeps working offline; outbox syncs later |
| Backups | Neon point-in-time restore + monthly `pg_dump` to the laptop |
| Monitoring | `/health`, `/api/sources` lag, GitHub Actions failure emails, audit log |
| When to change | > 1M events, > 50 concurrent users, or jobs > 30 min → move API to a small always-on server |

---

## 5. Trade-offs

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Event storage | One `events` table + JSONB details validated per type | A table per problem | New modules need no migrations; one inbox query |
| Spatial | PostGIS on Neon | Shapely in Python | Routing and bbox queries in the database; no new service |
| Scheduling | GitHub Actions cron | Vercel Cron, APScheduler, Celery | Vercel can't run long jobs; APScheduler needs an always-on server; Actions is free with secrets |
| Data model | Mirror EarthRanger/Gundi | Our own | Export to SMART/EarthRanger later; officers already know the concepts |
| Field app | PWA | Native Android | One codebase, installs from a link, no store review |
| Architecture | One FastAPI app | Microservices | 3 people, < 100 users |
| Detectors | Plug in FIRMS / GWIS / GNW | Build our own | They exist and are free; our value is verification and forecasting |
| Model updates | Shadow then manual promote | Auto-retrain | A bad model must never reach officers silently |

---

## 6. Who builds what

| Area | Owner | Notes |
|---|---|---|
| Contract (`ml/CONTRACT.md`), backend core, ingest, connectors, producers, tests | Claude Code (branch `ml`) | Contract first |
| Frontend: inbox, event detail, module widgets, PWA, languages | Antigravity (branch `ui`) | Prompts written by Claude |
| Earth Engine runs, model training, paper results | Gautham + Claude | Laptop |
| Forest department data request (beat polygons, conflict records, Senna plots, M-STrIPES exports) | Team (via NIELIT supervisor) | Biggest unblocker |
| Field testing, labelling, Tamil/Kannada/Malayalam strings | Divya K, Harshadha M (proposed) | Confirm |
| Secrets (FIRMS key, Earth Engine service account, ingest tokens) | Gautham | Never entered by Claude |
| Merge to `main` (auto-deploys to Vercel) | Claude | After tests pass |

---

## 7. Build order (no dates; each step ships on its own)

| Step | What | Done when |
|---|---|---|
| 1 | Contract + `geo_units`, `sources`, `events`, `event_sources`, `verdicts`, `ingest_runs`; migrate field reports | Tests pass; existing screens unchanged |
| 2 | `/api/ingest` with validate, upsert, route, dedupe, priority; fire + water files loaded as events | Inbox API returns today's data |
| 3 | Inbox + event detail in the dashboard; old pages read from `/events` | RFO can triage from one list |
| 4 | FIRMS connector on GitHub Actions + `/sources` health banner | New pixels appear ≤ 3 h, stale data visible |
| 5 | Fire scorer as a producer (laptop first, then Actions) | Live alerts carry p_fire and reasons |
| 6 | Field PWA with offline outbox and languages | Guard files a verdict in flight mode, syncs later |
| 7 | Labels export, retrain, shadow, promote | First promoted model with measured gain |
| 8 | Dry-season stress module | Per-beat stress events every 8 days |
| 9 | GNW disturbance connector + clearing verifier | Clearing alerts scored |
| 10 | One data-gated module: conflict risk map **or** Senna regrowth | Depends on department data |
| 11 | Monthly reports | FD downloads a PDF |

**Not building:** own fire / deforestation detector, fire-danger index, camera-trap model, landslide model,
sandalwood or under-canopy Lantana detection, disease detection, carbon credits, native app, compensation
payments, anything replacing M-STrIPES or official warnings.

---

## 8. Open questions (need a decision)

1. Beat boundaries: ask the department, or draw approximate beats from range maps for the demo?
2. Fire scorer: get an Earth Engine service account (runs unattended) or keep scoring on the laptop?
3. Which data-gated module first, conflict or Senna, depends on which data the department shares.
4. Who in the team owns field testing and translations?

## 9. Revisit as it grows

- More than 5 reserves or other states → state/circle/division levels in `geo_units`, per-state weights.
- Real officers using it → proper accounts, password reset, offline login, data-sharing agreement.
- More than ~50 concurrent users or long jobs → move the API off serverless.
- Patrol tracks (`observations`) at volume → partition by month.
- Export adapter to SMART/EarthRanger (SERCA) once a partner asks for it.

Who builds which part, in what order and how it is checked: [WORK_PLAN.md](WORK_PLAN.md).
