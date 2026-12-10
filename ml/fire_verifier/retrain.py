"""Retrain the fire verifier with field verdicts and register it as the shadow model (ml/CONTRACT.md, "Learning loop").

  1. pull field labels from the app (GET /api/labels/export, firms ingest key); rows carry the inputs the model saw;
  2. add them to the satellite (dNBR) training table;
  3. leave-one-reserve-out CV of the live recipe (satellite labels) and the candidate (satellite + field), both
     scored on satellite labels only → cvAucDelta;
  4. package the candidate into ml/models/fire_verifier/versions/<version>/ and write its model card;
  5. register it as the shadow. The live feed then scores with it too; the Model Room decides on promotion.
With no field labels to learn from it stops and says so: nothing is written.

Usage (run from ml/):
  python -m fire_verifier.retrain --dry-run            # synthetic table + synthetic field labels; registers nothing
  python -m fire_verifier.retrain --no-register        # real data, write the bundle and card only
  python -m fire_verifier.retrain                      # needs VD_API_URL and VD_INGEST_KEY_FIRMS
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import shutil
import sys
import tempfile
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from fire_verifier import train
from fire_verifier.build_dataset import DRY_RUN_CSV as DATASET_DRYRUN
from fire_verifier.build_dataset import OUT_CSV as DATASET
from fire_verifier.load_firms import DRY_RUN_CSV as ALERTS_DRYRUN
from fire_verifier.load_firms import OUT_CSV as ALERTS
from fire_verifier.model_card import make_card
from fire_verifier.package_model import MODELS, bundle_dir, package

FIELD_PREFIX = "field:"


def fetch_labels(api_url: str, key: str) -> dict:
    req = urllib.request.Request(api_url.rstrip("/") + "/api/labels/export?family=FIRE", headers={"X-Ingest-Key": key})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 (our own API)
            return json.loads(resp.read())
    except urllib.error.HTTPError as err:
        raise SystemExit(f"Labels export refused ({err.code})") from None


def field_rows(items: Sequence[dict]) -> list[dict]:
    """Label export rows with stored inputs → training rows (same columns as the dNBR table)."""
    rows = []
    for it in items:
        f = it.get("features")
        if not f or not it.get("reserve"):
            continue
        row = {k: ("" if v is None else str(v)) for k, v in f.items()}
        row.update(id=FIELD_PREFIX + it["eventId"], lat=str(it["lat"]), lng=str(it["lng"]), reserve=it["reserve"],
                   date=it["observedAt"], label=str(int(it["label"])), source="field")
        rows.append(row)
    return rows


def synthetic_labels(dnbr: Sequence[dict], n: int = 60, seed: int = 11) -> dict:
    """Dry run only: pretend patrols checked n detections (copies of table rows, 10% label noise)."""
    rng = random.Random(seed)
    lab = [r for r in dnbr if r.get("label") in ("0", "1")]
    items = []
    for i, r in enumerate(rng.sample(lab, min(n, len(lab)))):
        y = int(r["label"]) if rng.random() > 0.1 else 1 - int(r["label"])
        feats = {c: r.get(c) for c in train.MODEL_FEATURES if not c.startswith("wind_dir_")}
        feats["wind_dir"] = r.get("wind_dir")
        items.append({"eventId": f"EVT-DRY{i:04d}", "observedAt": r["date"], "reserve": r["reserve"],
                      "lat": float(r["lat"]), "lng": float(r["lng"]), "label": y, "features": feats})
    return {"items": items, "counts": {"dropped": {"cannotReach": 0, "conflict": 0}}}


def cv_on_satellite(rows: Sequence[dict]) -> dict:
    """LORO CV; metrics on satellite-labelled out-of-fold rows only (field rows are never scored here)."""
    _, _, oof = train.run(rows)
    sat = [o for o in oof if not o["id"].startswith(FIELD_PREFIX)]
    y = np.array([int(o["label"]) for o in sat])
    return train.binary_metrics(y, np.array([o["p_model"] for o in sat]))


def retrain(dnbr: Sequence[dict], labels: dict, history: Sequence[dict], out_root: Path, base_version: str,
            data_hash: str, dry_run: bool = False) -> dict | None:
    items = labels.get("items", [])
    field = field_rows(items)
    if not field:
        print(f"No field labels with stored model inputs yet ({len(items)} labels in all): nothing to learn from.",
              file=sys.stderr)
        return None
    live_cv = cv_on_satellite(dnbr)
    cand_cv = cv_on_satellite([*dnbr, *field])
    with tempfile.TemporaryDirectory() as tmp:
        meta = package([*dnbr, *field], history, Path(tmp), data_hash)
        dest = out_root / "versions" / meta["version"].replace("@", "_")
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(tmp, dest)
    sat_lab = [r for r in dnbr if r.get("label") in ("0", "1")]
    metrics = {
        "version": meta["version"], "baseVersion": base_version, "trainedAt": meta["trained_at"], "dryRun": dry_run,
        "labels": {"dnbr": len(sat_lab), "dnbrFire": sum(r["label"] == "1" for r in sat_lab), "field": len(field),
                   "fieldFire": sum(r["label"] == "1" for r in field), "fieldNoFeatures": len(items) - len(field),
                   "dropped": labels.get("counts", {}).get("dropped", {"cannotReach": 0, "conflict": 0})},
        "cv": {"split": "leave-one-reserve-out, satellite labels", "live": live_cv, "candidate": cand_cv},
        "cvAucDelta": round((cand_cv["roc_auc"] or 0) - (live_cv["roc_auc"] or 0), 4),
    }
    card = make_card(metrics)
    (dest / "metrics.json").write_text(json.dumps(metrics, indent=1) + "\n", encoding="utf-8")
    (dest / "card.md").write_text(card, encoding="utf-8")
    return {"metrics": metrics, "card": card, "path": dest}


def register(api_url: str, key: str, metrics: dict, card: str) -> dict:
    body = json.dumps({"version": metrics["version"], "family": "FIRE", "metrics": metrics, "card": card}).encode()
    req = urllib.request.Request(api_url.rstrip("/") + "/api/models", data=body, method="POST",
                                 headers={"Content-Type": "application/json", "X-Ingest-Key": key})
    with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 (our own API)
        return json.loads(resp.read())


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-register", action="store_true")
    ap.add_argument("--labels-file", type=Path, help="a saved /api/labels/export response instead of the API")
    a = ap.parse_args(argv)

    dataset, alerts = (DATASET_DRYRUN, ALERTS_DRYRUN) if a.dry_run else (DATASET, ALERTS)
    for p in (dataset, alerts):
        if not p.exists():
            raise SystemExit(f"Missing {p}: run load_firms and build_dataset first.")
    dnbr = train.read_table(dataset)
    history = [{"lat": r["lat"], "lng": r["lng"], "date": r["date"]} for r in train.read_table(alerts)]
    api, key = os.environ.get("VD_API_URL"), os.environ.get("VD_INGEST_KEY_FIRMS")
    if a.labels_file:
        labels = json.loads(a.labels_file.read_text(encoding="utf-8"))
    elif a.dry_run:
        labels = synthetic_labels(dnbr)
    else:
        if not api or not key:
            raise SystemExit("Set VD_API_URL and VD_INGEST_KEY_FIRMS (or pass --labels-file).")
        labels = fetch_labels(api, key)
    base = json.loads((bundle_dir() / "meta.json").read_text(encoding="utf-8"))["version"]
    out_root = MODELS / "fire_verifier_dryrun" if a.dry_run else bundle_dir()
    result = retrain(dnbr, labels, history, out_root, base, hashlib.sha256(dataset.read_bytes()).hexdigest()[:16],
                     a.dry_run)
    if result is None:
        return 0
    m = result["metrics"]
    print(f"Candidate {m['version']}: field labels {m['labels']['field']}, CV ROC-AUC live "
          f"{m['cv']['live']['roc_auc']} -> candidate {m['cv']['candidate']['roc_auc']} ({m['cvAucDelta']:+.3f})")
    print(f"Wrote {result['path']}")
    if a.dry_run or a.no_register:
        print("Not registered" + (" (dry run: synthetic data, not for the paper)" if a.dry_run else ""))
        return 0
    if not api or not key:
        raise SystemExit("Set VD_API_URL and VD_INGEST_KEY_FIRMS to register.")
    reg = register(api, key, m, result["card"])
    print(f"Registered {reg['version']} as {reg['status']}. Commit {result['path']} so the feed can load it.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
