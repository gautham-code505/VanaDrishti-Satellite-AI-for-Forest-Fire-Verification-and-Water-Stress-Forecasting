# Development Guide

## Setup

1. Copy `.env.example` to `.env` at the repository root and add `GROQ_API_KEY` or `GEMINI_API_KEY`
   (optional: without them the app uses deterministic text). Never commit `.env`.
2. App dependencies: `pip install -r requirements.txt` and `npm --prefix frontend install`.
3. ML dependencies (Python 3.11): `pip install -r ml/requirements.txt`, then `earthengine authenticate`.
   Set `EE_PROJECT` to your Earth Engine project and `FIRMS_MAP_KEY` to your NASA FIRMS key.

## Run

```text
uvicorn backend.app.main:app --reload --port 8000     # API, from the repository root
npm --prefix frontend run dev                          # dashboard on http://localhost:3000
```

The operations database defaults to PostgreSQL on `localhost:5432`; if no server answers, the API falls back to
SQLite (`forestvigil.db` in the repository root) after a connection timeout. For laptop development, set
`DATABASE_URL=sqlite:///./forestvigil.db` in `.env` to skip the wait.

The API reads `ml/outputs/`. To use outputs from another checkout, set `VANADRISHTI_ML_OUTPUTS` to that folder
before starting it. `GET /api/ml/status` shows whether each file is real or mock.

Sign-in: the sign-in screen lists six role accounts (`ml/CONTRACT.md`); click one to enter as that role, no
password. They are created at startup. `ROLE_PICKER=0` turns the picker off; then accounts need passwords
(`DEMO_PASSWORD` gives the six role accounts one). Tokens are signed with `AUTH_SECRET`; without it a deployment
derives a secret from its Postgres `DATABASE_URL`, and a laptop uses a fixed development secret.

To rebuild the ML outputs, follow "Reproducing the paper results" in the [README](../README.md).

## Branches and folders

| Branch | Folder | Owner | Edits |
| --- | --- | --- | --- |
| `ml` | `vanadrishti-ml` | Claude Code | `ml/`, `backend/`, `ai/`, `database/`, `docs/`, tests |
| `ui` | `vanadrishti` | Antigravity | `frontend/` only |
| `main` | merged | Gautham | `ml` and `ui` merged before each release |

Never switch branches inside another tool's folder. Change `ml/CONTRACT.md` first whenever a data shape changes.
Commits carry plain messages, with no co-author or AI attribution lines.

## Before merging

```text
pytest ml backend ai -q
npm --prefix frontend run test
npm --prefix frontend run build
```
