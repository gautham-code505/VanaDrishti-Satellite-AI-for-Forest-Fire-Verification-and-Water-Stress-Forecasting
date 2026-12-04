# API Documentation

Base URL: `http://localhost:8000`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Service health check |
| GET | `/api/incidents` | List incidents |
| POST | `/api/incidents` | Create and evaluate an incident |
| POST | `/api/incidents/{id}/evaluate` | Re-run decision intelligence |
| POST | `/api/incidents/{id}/dispatch` | Officer-confirmed dispatch |
| POST | `/api/incidents/{id}/resolve` | Resolve incident and create report |
| GET | `/api/units` | List dispatch units |
| GET | `/api/reports` | List reports |

Interactive documentation is available at `http://localhost:8000/docs` while the backend is running.
