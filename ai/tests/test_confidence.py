import pytest
from ai.src.evaluation.confidence_engine import ConfidenceEngine

def test_full_data_completeness():
    """
    Verifies that complete and valid telemetry yields maximum confidence.
    """
    incident_data = {
        "weather": {
            "tempCelsius": 35.0,
            "humidityPercent": 15.0,
            "windSpeedKmh": 25.0,
            "windDirection": "SW",
            "droughtIndex": 700
        },
        "location": {
            "lat": 37.7749,
            "lng": -119.4194,
            "altitudeMeters": 1500,
            "sector": "Sector 3C - High Canopy Conifer"
        },
        "gps_accuracy_meters": 3.0,
        "sensorCompleteness": 1.0,
        "resourceAvailabilityCheck": True
    }
    
    results = ConfidenceEngine.calculate_confidence(incident_data)
    
    assert results["confidence_score"] == 1.0
    assert len(results["data_gaps"]) == 0
    assert results["factors_assessed"]["temperature_valid"] is True
    assert results["factors_assessed"]["gps_precision"] == "HIGH"


def test_missing_weather_telemetry():
    """
    Verifies confidence degradation when key weather inputs are absent.
    """
    incident_data = {
        "weather": {
            "humidityPercent": 15.0,
            "windDirection": "SW"
            # Missing temperature, wind speed, drought index
        },
        "location": {
            "lat": 37.7749,
            "lng": -119.4194,
            "altitudeMeters": 1500,
            "sector": "Sector 3C - High Canopy Conifer"
        },
        "gps_accuracy_meters": 3.0,
        "sensorCompleteness": 1.0,
        "resourceAvailabilityCheck": True
    }
    
    results = ConfidenceEngine.calculate_confidence(incident_data)
    
    # Missing temp (10 points), wind speed (10 points), drought index (10 points)
    # Expected score: 1.0 - 0.3 = 0.7
    assert results["confidence_score"] == 0.70
    assert len(results["data_gaps"]) == 3
    assert results["factors_assessed"]["temperature_valid"] is False
    assert results["factors_assessed"]["wind_valid"] is False


def test_invalid_gps_coordinates():
    """
    Verifies degradation on invalid spatial telemetry.
    """
    incident_data = {
        "weather": {
            "tempCelsius": 35.0,
            "humidityPercent": 15.0,
            "windSpeedKmh": 25.0,
            "windDirection": "SW",
            "droughtIndex": 700
        },
        "location": {
            "lat": 150.0,  # Invalid latitude (>90)
            "lng": -119.4194,
            "altitudeMeters": 1500,
            "sector": "Sector 3C"
        }
    }
    
    results = ConfidenceEngine.calculate_confidence(incident_data)
    
    assert results["confidence_score"] == 0.75
    assert "GPS coordinate pair missing or invalid" in results["data_gaps"]
    assert "Sector fuel type classification is generic or unverified" in results["data_gaps"]


# ---------- conformal confidence from verified alerts ----------

ALERT = {"id": "FIRMS_20250312_0042", "lat": 11.58, "lng": 76.55, "date": "2025-03-12", "reserve": "Mudumalai",
         "source": "VIIRS", "p_fire": 0.87, "ci_low": 0.74, "ci_high": 0.95, "label": "verified",
         "top_reasons": ["a", "b", "c"]}


def _incident(lat, lng, stamp="2025-03-12T08:00:00Z"):
    return {"timestamp": stamp, "weather": {"tempCelsius": 35.0, "humidityPercent": 15.0},
            "location": {"lat": lat, "lng": lng, "altitudeMeters": 900, "sector": "Mudumalai scrub"}}


def test_matched_alert_gives_conformal_confidence():
    r = ConfidenceEngine.calculate_confidence(_incident(11.584, 76.552), alerts=[ALERT])  # ~0.5 km away
    assert r["method"] == "conformal" and r["confidence_score"] == 0.87
    assert r["interval"] == [0.74, 0.95] and r["label"] == "verified" and r["alert_id"] == ALERT["id"]
    assert r["data_gaps"], "telemetry gaps are still reported"


def test_far_or_old_alert_falls_back_to_completeness():
    far = ConfidenceEngine.calculate_confidence(_incident(11.70, 76.55), alerts=[ALERT])  # ~13 km
    old = ConfidenceEngine.calculate_confidence(_incident(11.58, 76.55, "2025-03-20T08:00:00Z"), alerts=[ALERT])
    none = ConfidenceEngine.calculate_confidence(_incident(11.58, 76.55), alerts=None)
    for r in (far, old, none):
        assert r["method"] == "data_completeness" and "interval" not in r
