# Testing Guide

| Suite | Command | Covers |
| --- | --- | --- |
| ML | `pytest ml -q` | Reserve boundaries, water audit, cell tables, survival model and metrics, fire dataset and verifier, contract schema (mock and real files), paper results, hand-check sheets |
| Backend | `pytest backend -q` | Incident API, seed data, ML endpoints (filters, week check, 404/422/503) |
| AI | `pytest ai -q` | Rule engine, confidence engine (conformal and data-completeness), LLM providers (skipped without keys) |
| Frontend | `npm --prefix frontend run test` | TypeScript type check against the contract types |
| Build | `npm --prefix frontend run build` | Production bundle |

## Rules

- Every new module gets a pytest test.
- Every ML script has a `--dry-run` mode with synthetic data, so the tests run without Earth Engine or network.
- Evaluation uses spatial (leave-one-reserve-out) or temporal (leave-one-year-out, forward) splits only, with
  fixed seeds. Never random splits.
- `ml/tests/test_contract.py` validates both the `mock_` files and the real outputs against `ml/CONTRACT.md`,
  and checks that water outputs contain no point coordinates.

## Human validation

`python -m evaluation.hand_check make` (from `ml/`) builds blind sheets: 30 water cells and 50 fire alerts.
Three reviewers answer independently; `python -m evaluation.hand_check score <answer CSVs>` reports Fleiss'
kappa and agreement with the automatic labels. See the README.
