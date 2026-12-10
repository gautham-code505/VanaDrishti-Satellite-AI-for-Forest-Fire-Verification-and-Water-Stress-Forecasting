# VanaDrishti Forest OS — Work Plan

Who does what to build [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md), in order, and how each piece is checked.
No dates: each milestone ships on its own and is live after it passes its check.

## Owners

| Owner | Works in | Branch | Does |
|---|---|---|---|
| **Claude Code** | `ml/`, `backend/`, `ai/`, `ml/CONTRACT.md`, `vercel.json` | `ml` | Contract, database, ingest pipeline, connectors, models, evaluation, tests; merges to `main`; checks everything |
| **Antigravity** | `frontend/`, `.github/workflows/`, `docs/i18n/` | `ui` | Dashboard, inbox, field PWA, languages, CI workflows, frontend performance |
| **Gautham** | — | — | Secrets (FIRMS key, Earth Engine service account, ingest tokens), forest department contact, decisions |
| **Divya K, Harshadha M** (proposed) | — | — | Hand-checking labels, field testing on phones, Tamil / Kannada / Malayalam strings review |

Rules that keep it fast and safe:
- **Contract first.** Claude writes the API shape in `ml/CONTRACT.md` plus a mock JSON file *before* the backend
  exists, so Antigravity builds against the mock in parallel.
- **No shared files.** Antigravity never edits `backend/` or `ml/`; Claude never edits `frontend/`. CI workflows
  are Antigravity's but only run commands Claude names.
- **Every Antigravity commit is checked by Claude before it reaches `main`**: build + type check, contract match,
  role rules, privacy (no exact water / animal points), bundle size, live check on desktop and phone.
- Push to `main` = live (Vercel auto-deploy). Only Claude merges to `main`, only after tests pass.

## Milestones

Each row lists both owners' parts; parts in the same row run in parallel.

| # | Milestone | Claude Code | Antigravity | Check before `main` |
|---|---|---|---|---|
| M0 | **Groundwork** | Shared 1 km × 8-day feature table design; metrics module (`ml/evaluation/metrics.py`: Uno C, time-AUC, IBS, Boyce, block bootstrap) with tests | CI: GitHub Actions runs `pytest` (backend, ml) and `tsc` + `build` on every push to `ml`/`ui`; lazy-load pages (bundle now 529 KB in one file → target < 250 KB first load) | CI green on both branches; first-load JS measured |
| M1 | **Event core** | Contract for events/geo-units/sources/verdicts/ingest + mock files; tables + migration of field reports; `/api/events`, `/api/events/{id}`, verdicts, `/api/geo-units`, `/api/sources`; reserve boundaries | Inbox page (priority-sorted list + map + filters) and Event detail panel built **against the mock files**; "why P1" explanation; stale-data banner from `/api/sources` | Backend tests; inbox works on real API; roles and areas respected |
| M2 | **Ingest pipeline** | `/api/ingest` (validate, idempotent upsert, route, dedupe, priority); load fire + water outputs as events; `ingest_runs` | Switch old pages (alerts, water, triage) to read `/api/events`; source/model/confidence chips on every event | Same numbers as before on old pages; duplicate test passes |
| M3 | **Live fire feed** | FIRMS connector + fire scorer (`predict.py`) as jobs; workflow file content given to Antigravity | Scheduled workflow `.github/workflows/firms.yml` (every 3 h) using secrets Gautham sets | New pixels appear ≤ 3 h; scorer adds p_fire + reasons |
| M4 | **Field PWA** | Verdict endpoint accepts offline ids, photos, voice (size limits); attachments storage | Installable PWA, offline outbox (IndexedDB), photo ≤ 300 KB, voice ≤ 60 s, languages EN/TA/KN/ML | Verdict filed in flight mode syncs once; phone check at 375 px |
| M5 | **Learning loop** | `/labels/export`; retrain + shadow + promote scripts; model cards | Analyst "Model Room": shadow vs live comparison, agreement per range, promote button (FD/Analyst, audited) | A promoted model with measured gain, or an honest "no gain" |
| M6 | **Dry-season stress** | Earth Engine NDMI / CHIRPS / LST features into the shared table; index, then forecast; metrics | Stress layer + per-beat widget via `/api/modules` | Index catches known events; forecast beats climatology or is reported as not |
| M7 | **Clearing verifier** | DIST-ALERT patches (the data behind Global Nature Watch); verifier (fire method) behind a gate; hand-check sample of 200 | Clearing layer + triage card; hand-check page for the team | Share of alerts that are real clearings with intervals, checker κ (PA needs non-alert samples: not reported). Dec 2026: 2,073 patches, 80 proxy-labelled (2 clearings) → all unverified until the hand check |
| M8 | **Data-gated module** | Conflict risk **or** Senna regrowth, whichever data arrives | Its layer and widget | Spatial-block metrics. **Dec 2026: Senna from public data tried and stopped** (`ml/senna/feasibility.py`, `ml/outputs/paper/senna_feasibility.json`): 174 iNaturalist records in the region, 30 usable outside Bengaluru, 4 inside the reserves; dry-season greenness at sightings vs Mudumalai forest AUC 0.52, greener-than-surroundings AUC 0.54 (≥ 0.15 above: 10% vs 3%). Waiting on department data (`docs/DATA_REQUEST.md`) |
| M9 | **Reports** | `/api/reports/monthly` CSV + data for PDF | PDF layout and download | FD downloads a correct month |

Not before M1: the event core is what every later step plugs into.

## How Claude checks Antigravity's work (every commit)

1. `git fetch`, read the diff (only `frontend/`, `.github/`, `docs/i18n/` touched).
2. `npx tsc --noEmit`, `npm run build`; bundle size not grown without reason.
3. Contract match: every API call and field name exists in `ml/CONTRACT.md`.
4. Roles: hidden or disabled actions match the backend role table; no action the backend would refuse.
5. Privacy: no exact water-source or animal coordinates rendered or logged.
6. Run it: each role at 1366 px and 375 px, light and dark; console has no errors.
7. Merge `ui` into `main` only if 1–6 pass; otherwise send Antigravity a fix list.

## Decisions needed from Gautham

1. Beat boundaries: ask the forest department, or draw approximate beats for the demo?
2. Fire scorer: Earth Engine service account (runs unattended on GitHub Actions) or laptop?
3. First data-gated module: conflict or Senna?
4. Confirm Divya and Harshadha's roles.
