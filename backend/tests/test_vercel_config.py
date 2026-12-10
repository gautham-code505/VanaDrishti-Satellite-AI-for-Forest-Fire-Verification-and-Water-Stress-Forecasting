"""vercel.json must pass Vercel's schema limits (a failed check blocks every deploy)."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_include_files_fits_vercel_limit():
    cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    for fn in cfg["functions"].values():
        assert len(fn.get("includeFiles", "")) <= 256
        assert len(fn.get("excludeFiles", "")) <= 256
