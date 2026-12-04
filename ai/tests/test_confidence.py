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
