"""M8 feasibility helpers: record filter, point-in-reserve, AUC, summary (no network, no Earth Engine)."""
from senna import feasibility as f


def test_usable_filters_bad_and_city_records():
    obs = [
        {"id": 1, "location": "11.6,76.5", "positional_accuracy": 50, "observed_on": "2024-03-01", "quality_grade": "needs_id"},
        {"id": 2, "location": "11.6,76.5", "positional_accuracy": 900, "observed_on": "2024-03-01", "quality_grade": "research"},
        {"id": 3, "location": "11.6,76.5", "positional_accuracy": 50, "observed_on": "2015-03-01", "quality_grade": "research"},
        {"id": 4, "location": "12.95,77.6", "positional_accuracy": 10, "observed_on": "2024-03-01", "quality_grade": "research"},
        {"id": 5, "location": "11.6,76.5", "positional_accuracy": 10, "observed_on": "2024-03-01", "quality_grade": "casual"},
        {"id": 6, "location": "11.6,76.5", "positional_accuracy": 10, "observed_on": "2024-03-01", "quality_grade": "research", "obscured": True},
        {"id": 7, "location": None},
    ]
    assert [p["id"] for p in f.usable(obs)] == [1]


def test_reserve_of_and_auc():
    square = {"type": "Polygon", "coordinates": [[[76, 11], [77, 11], [77, 12], [76, 12], [76, 11]]]}
    multi = {"type": "MultiPolygon", "coordinates": [[[[78, 11], [79, 11], [79, 12], [78, 12], [78, 11]]]]}
    out = {"A": square, "B": multi}
    assert f.reserve_of(11.5, 76.5, out) == "A" and f.reserve_of(11.5, 78.5, out) == "B"
    assert f.reserve_of(13, 76.5, out) is None
    assert f.auc([2, 3], [0, 1]) == 1.0 and f.auc([0], [1]) == 0.0 and f.auc([1], [1]) == 0.5
    assert f.auc([], [1]) is None


def test_summary_has_no_coordinates():
    s = f.summarise(10, [{"id": 1, "lat": 11.6, "lng": 76.5}], {"Mudumalai": 1},
                    {"dry": [0.6], "nb": [0.5], "anom": [0.2]}, {"dry": [0.5, 0.4], "nb": [0.5, 0.5], "anom": [0.0, -0.1]})
    assert s["usable_forest_region"] == 1 and s["share_anomaly_ge_0_15"] == {"sightings": 1.0, "background": 0.0}
    assert "11.6" not in str(s) and "76.5" not in str(s)
