"""vercel.json must pass Vercel's schema limits (a failed check blocks every deploy)."""
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_include_files_fits_vercel_limit():
    cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    for fn in cfg["functions"].values():
        assert len(fn.get("includeFiles", "")) <= 256
        assert len(fn.get("excludeFiles", "")) <= 256


def test_vercelignore_uploads_the_files_the_api_reads(tmp_path):
    """.vercelignore decides what is uploaded at all; includeFiles cannot bring back an ignored file."""
    shutil.copy(ROOT / ".vercelignore", tmp_path / ".gitignore")
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    needed = ["ml/common/reserve_boundaries.geojson", "ml/models/fire_verifier/meta.json",
              "ml/outputs/water_grid.geojson", 
              "ml/outputs/alerts_verified.json", "ml/outputs/stress_grid.geojson", "ml/outputs/clearing_verified.json", "api/index.py"]
    run = subprocess.run(["git", "-c", "core.excludesFile=", "check-ignore", "--no-index", *needed],
                         cwd=tmp_path, capture_output=True, text=True)
    assert run.stdout.split() == []
