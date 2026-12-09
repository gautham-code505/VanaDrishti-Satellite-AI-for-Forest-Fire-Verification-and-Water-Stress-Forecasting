"""Hand-check sheets: JRC rule, stratified blind sampling, sheets leak nothing, scoring maths."""
import csv
import random
import re

import pytest

from evaluation import hand_check as H

# The dry-run sheets read the pipeline's *_dryrun outputs, which are made locally and not committed.
needs_dryrun = pytest.mark.skipif(
    not all((H.OUT / n).exists() for n in ("water_oof_predictions_dryrun.csv", "water_cells_jrc_dryrun.csv",
                                           "fire_dataset_dryrun.csv", "alerts_verified_dryrun.json",
                                           "fire_oof_predictions_dryrun.csv")),
    reason="run the pipeline dry run first (outputs are not in git)")


def test_jrc_dry_rule_matches_training_definition():
    assert H.jrc_dry({1: (1000, 1.0), 3: (900, 1.0), 4: (400, 1.0)}) is True
    assert H.jrc_dry({1: (1000, 1.0), 3: (900, 1.0), 4: (600, 1.0), 5: (700, 1.0)}) is False
    assert H.jrc_dry({1: (1000, 0.5), 4: (100, 1.0)}) is None  # January not observed
    assert H.jrc_dry({1: (1000, 1.0), 4: (100, 0.3)}) is None  # nothing usable in Mar-May


def _water_cands(n_cells=40):
    rng = random.Random(1)
    out = []
    for c in range(n_cells):
        for y in (2021, 2022, 2023):
            out.append({"cell_id": f"ANA_{c:04d}", "reserve": "Anamalai", "year": y, "s2_dry": rng.random() < 0.6,
                        "jrc_dry": rng.random() < 0.7, "model_days": rng.uniform(0, 100)})
    return out


def test_water_sample_is_stratified_deterministic_and_one_year_per_cell():
    cands = _water_cands()
    a, b = H.sample_water(cands), H.sample_water(cands)
    assert [(x["cell_id"], x["year"]) for x in a] == [(x["cell_id"], x["year"]) for x in b]
    assert len(a) == H.N_WATER
    assert len({x["cell_id"] for x in a}) == len(a)
    strata = {(x["s2_dry"], x["jrc_dry"]) for x in a}
    assert len(strata) == 4  # disagreements are represented


def test_fire_sample_balances_dnbr_labels():
    rng = random.Random(2)
    cands = [{"id": f"FIRMS_2024010{k % 9 + 1}_{k:04d}", "reserve": "Bandipur", "date": "2024-01-05",
              "lat": 11.8, "lng": 76.5, "dnbr_label": int(k % 10 != 0),
              "conformal_label": rng.choice(["verified", "uncertain", "likely_false"]), "p_fire": 0.5,
              "p_model_oof": 0.5} for k in range(400)]
    s = H.sample_fire(cands)
    assert len(s) == H.N_FIRE
    assert sum(x["dnbr_label"] for x in s) == H.N_FIRE - H.N_FIRE // 2
    assert len({x["id"] for x in s}) == len(s)


def test_solid_png_is_valid_png():
    png = H.solid_png((10, 20, 30), px=4)
    assert png.startswith(b"\x89PNG\r\n\x1a\n") and png.endswith(b"IEND\xaeB`\x82")


def test_sheets_are_blind_and_key_holds_labels(tmp_path):
    water = H.sample_water(_water_cands())[:6]
    for i, it in enumerate(water):
        it["item_id"] = f"W{i + 1:02d}"
    fire = [{"item_id": "F01", "id": "FIRMS_20240105_0001", "reserve": "Bandipur", "date": "2024-01-05",
             "lat": 11.81234, "lng": 76.54321, "dnbr_label": 1, "conformal_label": "verified", "p_fire": 0.9,
             "p_model_oof": 0.88}]
    H.build(tmp_path, water, fire)
    sheet = (tmp_path / "water_sheet.html").read_text(encoding="utf-8") + (tmp_path / "fire_sheet.html").read_text(encoding="utf-8")
    for leak in ["ANA_00", "FIRMS_", "11.81234", "76.54321", "verified", "jrc_dry", "s2_dry", "p_fire", "Anamalai"]:
        assert leak not in sheet, leak
    assert sheet.count('class="card"') == 7
    key = list(csv.DictReader((tmp_path / "key.csv").open(encoding="utf-8")))
    assert {r["sheet"] for r in key} == {"water", "fire"}
    assert all("lat" not in r and "lng" not in r for r in key)
    assert next(r for r in key if r["item_id"] == "F01")["conformal_label"] == "verified"


def test_fleiss_kappa_known_values():
    cats = ["a", "b"]
    assert H.fleiss_kappa([["a", "a", "a"], ["b", "b", "b"]], cats) == pytest.approx(1.0)
    # 4 items x 3 raters: P_bar = 1/2, P_e = (7/12)^2 + (5/12)^2 = 74/144 -> kappa = -2/70
    k = H.fleiss_kappa([["a", "a", "b"], ["a", "b", "b"], ["a", "a", "a"], ["b", "b", "a"]], cats)
    assert k == pytest.approx(-1 / 35, abs=1e-4)
    with pytest.raises(ValueError):
        H.fleiss_kappa([["a", "b"], ["a"]], cats)


def test_majority_ignores_cant_tell_and_ties():
    assert H.majority(["burn", "burn", "no_burn"]) == "burn"
    assert H.majority(["burn", "no_burn", "cant_tell"]) is None
    assert H.majority(["cant_tell", "cant_tell", "burn"]) == "burn"
    assert H.majority(["cant_tell"]) is None


def test_score_end_to_end(tmp_path):
    key = tmp_path / "key.csv"
    with key.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["item_id", "sheet", "s2_dry", "jrc_dry", "dnbr_label", "conformal_label"])
        w.writeheader()
        w.writerows([{"item_id": "W01", "sheet": "water", "s2_dry": 1, "jrc_dry": 0},
                     {"item_id": "W02", "sheet": "water", "s2_dry": 0, "jrc_dry": 0},
                     {"item_id": "F01", "sheet": "fire", "dnbr_label": 1, "conformal_label": "verified"},
                     {"item_id": "F02", "sheet": "fire", "dnbr_label": 0, "conformal_label": "uncertain"}])
    files = []
    for name, ans in [("Divya", ["halved", "not_halved", "burn", "no_burn"]),
                      ("Harshadha", ["halved", "not_halved", "burn", "burn"]),
                      ("Gautham", ["halved", "cant_tell", "burn", "no_burn"])]:
        p = tmp_path / f"{name}.csv"
        with p.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["sheet", "item_id", "reviewer", "answer", "note"])
            for item, a in zip(["W01", "W02", "F01", "F02"], ans):
                w.writerow(["x", item, name, a, ""])
        files.append(p)
    r = H.score(files, key)
    assert r["reviewers"] == ["divya", "gautham", "harshadha"]
    assert r["water"]["sentinel2_vs_hand"] == {"n": 2, "agreement": 1.0}
    assert r["water"]["jrc_vs_hand"] == {"n": 2, "agreement": 0.5}
    assert r["fire"]["dnbr_label_vs_hand"] == {"n": 2, "agreement": 1.0}
    assert r["fire"]["conformal_vs_hand"] == {"n": 1, "agreement": 1.0}
    assert r["water"]["fleiss_kappa"] is not None


@needs_dryrun
def test_dry_run_make_writes_sheets(tmp_path, monkeypatch):
    out = tmp_path / "hc"
    info = H.make(out, dry_run=True)
    assert info["counts"]["water"] > 0 and info["counts"]["fire"] > 0
    html = (out / "water_sheet.html").read_text(encoding="utf-8")
    assert "data:image/png;base64," in html
    assert not re.search(r"\b1[01]\.\d{3,}", html)  # no lat-like numbers


@needs_dryrun
def test_form_export_keeps_blind_order_and_builds_script(tmp_path):
    out = tmp_path / "hc"
    H.make(out, dry_run=True)
    counts = H.make_form(out)
    assert counts["water"] > 0 and counts["fire"] > 0
    specs = H.form_spec(out)
    for spec in specs:
        assert [q["id"] for q in spec["items"]] == H.sheet_order(out / f"{spec['sheet']}_sheet.html")
        for q in spec["items"]:
            assert (out / H.FORM_FOLDER / q["image"]).stat().st_size > 0
            assert H.FORM_ID_RE.search(q["question"]).group(1) == q["id"]
    gs = (out / "create_forms.gs").read_text(encoding="utf-8")
    assert "function createForms()" in gs and "__SPECS__" not in gs
    for leak in ("FIRMS_", "_00", "likely_false", "jrc", "s2_dry"):
        assert leak not in gs, leak


def test_google_forms_csv_is_scored(tmp_path):
    key = tmp_path / "key.csv"
    with key.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["item_id", "sheet", "s2_dry", "jrc_dry", "dnbr_label", "conformal_label"])
        w.writeheader()
        w.writerows([{"item_id": "W01", "sheet": "water", "s2_dry": 1, "jrc_dry": 1},
                     {"item_id": "W02", "sheet": "water", "s2_dry": 0, "jrc_dry": 1}])
    form_csv = tmp_path / "water_responses.csv"
    halved, kept = H.WATER_ANSWERS[0][1], H.WATER_ANSWERS[1][1]
    with form_csv.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["Timestamp", "Your name", "Cell 1 [W02]: did the water halve?", "Cell 2 [W01]: did the water halve?"])
        w.writerow(["2026/12/08 10:00", "Divya", kept, halved])
        w.writerow(["2026/12/08 10:05", "Harshadha", kept, halved])
    ans = H.read_answers([form_csv])
    assert ans["W01"] == {"divya": "halved", "harshadha": "halved"}
    assert ans["W02"] == {"divya": "not_halved", "harshadha": "not_halved"}
    r = H.score([form_csv], key)
    assert r["water"]["sentinel2_vs_hand"] == {"n": 2, "agreement": 1.0}
    assert r["water"]["fleiss_kappa"] == pytest.approx(1.0)
