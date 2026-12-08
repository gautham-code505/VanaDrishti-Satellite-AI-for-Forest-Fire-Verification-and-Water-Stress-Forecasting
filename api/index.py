"""Vercel entry point: the FastAPI backend as one Python function.

vercel.json rewrites /api/* and /health here; FastAPI sees the original path. The operations database is a
SQLite file in /tmp (the only writable folder), re-seeded on each cold start, so demo edits do not persist.
ML outputs are read from ml/outputs/ bundled with the function.
"""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

os.environ.setdefault("DATABASE_URL", "sqlite:////tmp/forestvigil.db")
os.environ.setdefault("VANADRISHTI_ML_OUTPUTS", str(ROOT / "ml" / "outputs"))

from backend.app.main import app  # noqa: E402

__all__ = ["app"]
