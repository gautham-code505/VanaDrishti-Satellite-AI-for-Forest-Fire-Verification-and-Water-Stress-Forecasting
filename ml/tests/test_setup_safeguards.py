"""Setup mistakes seen on a real laptop run must give clear messages, not tracebacks or leaked keys."""
import subprocess
import sys
from datetime import date
from pathlib import Path

import pytest

from common.ee_init import SetupError, clean_project_id, init_ee
from fire_verifier import load_firms as lf

ML = Path(__file__).resolve().parents[1]
GOOD_KEY = "0123456789abcdef0123456789ABCDEF"


# ---------- Google Cloud project id ----------


@pytest.mark.parametrize("raw", ["YOUR_GCP_PROJECT", "your-project-id", "<project>", "", "   ", None])
def test_placeholder_or_missing_project_is_rejected(raw):
    with pytest.raises(SetupError):
        clean_project_id(raw)


@pytest.mark.parametrize("raw", ["My First Project", "ab", "1vanadrishti", "vanadrishti_123"])
def test_invalid_project_id_is_rejected(raw):
    with pytest.raises(SetupError):
        clean_project_id(raw)


def test_project_id_is_cleaned():
    assert clean_project_id('  "vanadrishti-123456" ') == "vanadrishti-123456"


def test_long_auto_created_project_id_is_accepted():
    pid = "project-2472fc6b-3974-4a38-b56d-0123456789ab"  # new-style project-<uuid> id
    assert clean_project_id(pid) == pid


def test_init_ee_translates_not_found(monkeypatch):
    class FakeEE:
        @staticmethod
        def Initialize(project):
            raise Exception(f"Project 'projects/{project}' not found or deleted.")

    monkeypatch.setitem(sys.modules, "ee", FakeEE)
    with pytest.raises(SetupError, match="does not exist"):
        init_ee("vanadrishti-123456")


def test_setup_error_exits_without_traceback():
    out = subprocess.run(
        [sys.executable, str(ML / "water_forecast" / "audit_week1.py"), "--project", "YOUR_GCP_PROJECT", "--check"],
        capture_output=True, text=True, cwd=ML.parent,
    )
    assert out.returncode != 0
    assert "SETUP PROBLEM" in out.stderr and "Traceback" not in out.stderr


# ---------- FIRMS MAP_KEY ----------


def test_map_key_spaces_and_quotes_are_stripped():
    assert lf.clean_map_key(f"  {GOOD_KEY} ") == GOOD_KEY
    assert lf.clean_map_key(f'"{GOOD_KEY}"') == GOOD_KEY


@pytest.mark.parametrize("raw", [None, "", "YOUR_KEY", "abc123", GOOD_KEY + "0"])
def test_bad_map_key_is_rejected_without_echoing_it(raw):
    with pytest.raises(ValueError) as err:
        lf.clean_map_key(raw)
    if raw and len(raw) > 8:
        assert raw.strip() not in str(err.value)


def test_errors_are_redacted():
    assert GOOD_KEY not in lf.redact(f"URL /api/area/csv/{GOOD_KEY}/VIIRS failed", GOOD_KEY)


def test_loader_stops_after_repeated_failures_and_keeps_old_output(tmp_path, monkeypatch, capsys):
    calls = []

    def always_fail(key, source, start, days):
        calls.append(start)
        raise OSError(f"boom for /api/area/csv/{key}/{source}")

    monkeypatch.setenv("FIRMS_MAP_KEY", f" {GOOD_KEY}")  # leading space, as on the laptop
    monkeypatch.setattr(lf, "fetch_window", always_fail)
    out = tmp_path / "alerts.csv"
    out.write_text("previous good data\n")
    assert lf.main(["--out", str(out), "--years", "2024"]) == 1
    assert len(calls) == lf.MAX_CONSECUTIVE_FAILURES
    assert out.read_text() == "previous good data\n"
    err = capsys.readouterr().err
    assert GOOD_KEY not in err and "<MAP_KEY>" in err


def test_loader_continues_after_an_isolated_failure(tmp_path, monkeypatch):
    def flaky(key, source, start, days):
        if start == date(2024, 1, 1):
            raise OSError("temporary")
        return "latitude,longitude,acq_date,acq_time,confidence\n"

    monkeypatch.setenv("FIRMS_MAP_KEY", GOOD_KEY)
    monkeypatch.setattr(lf, "fetch_window", flaky)
    assert lf.main(["--out", str(tmp_path / "a.csv"), "--years", "2024", "--sources", "VIIRS_SNPP_SP"]) == 1  # 0 alerts


# ---------- running by file path from anywhere ----------


@pytest.mark.parametrize("script", ["water_forecast/audit_week1.py", "water_forecast/build_cells.py",
                                    "fire_verifier/load_firms.py", "fire_verifier/build_dataset.py"])
def test_scripts_run_by_path_from_repo_root(script):
    out = subprocess.run([sys.executable, str(ML / script), "--help"], capture_output=True, text=True, cwd=ML.parent)
    assert out.returncode == 0, out.stderr
    assert "usage" in out.stdout.lower()
