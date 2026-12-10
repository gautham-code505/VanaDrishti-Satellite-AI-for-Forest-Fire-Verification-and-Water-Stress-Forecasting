"""Package the fire verifier for live scoring: one final model plus what scoring needs, in ml/models/fire_verifier/.

train.py evaluates with leave-one-reserve-out folds and keeps no model. For live alerts we fit one model on every
labelled alert (fit set) and keep a spatially separate calibration set, exactly like one fold's inner split:
  model.txt          LightGBM booster
  calibration.json   calibration scores and labels (Venn-Abers interval + Mondrian conformal label), no locations
  meta.json          version, features, alpha, counts, training data hash
  history.csv.gz     past FIRMS detections (lat, lng, date; public NASA data) for the "earlier years within 1 km" feature

Usage (run from ml/):
  python -m fire_verifier.package_model --dry-run    # from fire_dataset_dryrun.csv into ml/models/fire_verifier_dryrun/
  python -m fire_verifier.package_model
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fire_verifier import train
from fire_verifier.build_dataset import DRY_RUN_CSV as DATASET_DRYRUN
from fire_verifier.build_dataset import OUT_CSV as DATASET
from fire_verifier.load_firms import DRY_RUN_CSV as ALERTS_DRYRUN
from fire_verifier.load_firms import OUT_CSV as ALERTS

ML_DIR = Path(__file__).resolve().parents[1]
MODELS = ML_DIR / "models"


def bundle_dir(dry_run: bool = False) -> Path:
    return MODELS / ("fire_verifier_dryrun" if dry_run else "fire_verifier")


def version_dir(version: str) -> Path:
    """Retrained bundles: ml/models/fire_verifier/versions/<version>/ (the first model stays in fire_verifier/)."""
    return bundle_dir() / "versions" / version.replace("@", "_")


def find_bundle(version: str | None) -> Path | None:
    """Folder holding this version's bundle, or None."""
    if not version:
        return None
    for path in (bundle_dir(), version_dir(version)):
        meta = path / "meta.json"
        if meta.exists() and json.loads(meta.read_text(encoding="utf-8")).get("version") == version:
            return path
    return None


def package(rows: Sequence[dict], history: Sequence[dict], out: Path, data_hash: str) -> dict:
    labelled = [r for r in rows if r.get("label") in ("0", "1")]
    if len(labelled) < 50:
        raise SystemExit(f"Only {len(labelled)} labelled alerts: need at least 50.")
    cal_mask = train.spatial_cal_split(labelled)
    fit_rows = [r for r, c in zip(labelled, cal_mask) if not c]
    cal_rows = [r for r, c in zip(labelled, cal_mask) if c]
    booster = train.fit_lgb(train.feature_matrix(fit_rows), train.labels_of(fit_rows))
    cal_scores = booster.predict(train.feature_matrix(cal_rows))

    out.mkdir(parents=True, exist_ok=True)
    model_text = booster.model_to_string()
    (out / "model.txt").write_text(model_text, encoding="utf-8")
    version = "fire-verifier@" + hashlib.sha256(model_text.encode()).hexdigest()[:8]
    (out / "calibration.json").write_text(json.dumps({
        "scores": [round(float(s), 6) for s in cal_scores],
        "labels": [int(v) for v in train.labels_of(cal_rows)],
    }), encoding="utf-8")
    meta = {
        "version": version, "features": train.MODEL_FEATURES, "alpha": train.ALPHA, "seed": train.SEED,
        "n_fit": len(fit_rows), "n_cal": len(cal_rows), "n_history": len(history),
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "training_data_sha256": data_hash,
        "note": "Final model for live scoring. Its accuracy is the leave-one-reserve-out estimate in fire_metrics.json.",
    }
    (out / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["lat", "lng", "date"])
    for a in sorted(history, key=lambda a: (a["date"], a["lat"], a["lng"])):
        w.writerow([a["lat"], a["lng"], a["date"]])
    # mtime=0 so the same history always gives the same bytes (clean git diffs)
    (out / "history.csv.gz").write_bytes(gzip.compress(buf.getvalue().encode(), mtime=0))
    return meta


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    dataset = DATASET_DRYRUN if a.dry_run else DATASET
    alerts = ALERTS_DRYRUN if a.dry_run else ALERTS
    for p in (dataset, alerts):
        if not p.exists():
            raise SystemExit(f"Missing {p}: run load_firms and build_dataset first.")
    rows = train.read_table(dataset)
    history = [{"lat": r["lat"], "lng": r["lng"], "date": r["date"]} for r in train.read_table(alerts)]
    meta = package(rows, history, bundle_dir(a.dry_run), hashlib.sha256(dataset.read_bytes()).hexdigest()[:16])
    print(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
