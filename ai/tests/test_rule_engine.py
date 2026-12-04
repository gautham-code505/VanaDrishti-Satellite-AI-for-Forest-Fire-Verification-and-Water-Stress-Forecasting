import pytest
from ai.src.rule_engine.rule_evaluator import evaluate_rules

def test_critical_fire_weather():
    """
    Tests rule evaluation under critical wildfire conditions.
    """
    weather = {
        "tempCelsius": 38.5,
        "humidityPercent": 12.0,
        "windSpeedKmh": 42.0,
        "windDirection": "SSW",
        "droughtIndex": 820
    }
    location = {
        "sector": "Sector 4B - High Elevation Pine",
        "altitudeMeters": 1840
    }
    
    results = evaluate_rules(weather, location)
    
    # Assertions
    assert results["risk_score"] == 100  # Sum of weights exceeds 100, clamped
    assert "CRITICAL_TEMPERATURE" in [r.split(":")[0] for r in results["triggered_rules"]]
    assert "CRITICAL_HUMIDITY" in [r.split(":")[0] for r in results["triggered_rules"]]
    assert "CRITICAL_WIND_VECTION" in [r.split(":")[0] for r in results["triggered_rules"]]
    assert "CRITICAL_DROUGHT_INDEX" in [r.split(":")[0] for r in results["triggered_rules"]]
    assert "ELEVATED_FUEL_EXPOSURE" in [r.split(":")[0] for r in results["triggered_rules"]]
    assert "North-East" in results["spread_vector"]
    assert "Tanker" in results["recommended_action"]


def test_mild_weather():
    """
    Tests rule evaluation under mild, low-risk conditions.
    """
    weather = {
        "tempCelsius": 20.0,
        "humidityPercent": 60.0,
        "windSpeedKmh": 5.0,
        "windDirection": "N",
        "droughtIndex": 150
    }
    location = {
        "sector": "Sector 1A - Wet Meadow",
        "altitudeMeters": 900
    }
    
    results = evaluate_rules(weather, location)
    
    # Assertions
    assert results["risk_score"] == 0
    assert len(results["triggered_rules"]) == 0
    assert "Baseline" in results["primary_factor"]
    assert "Monitor" in results["recommended_action"]


def test_moderate_conditions():
    """
    Tests boundary conditions and moderate scores.
    """
    weather = {
        "tempCelsius": 30.0,  # +10 risk
        "humidityPercent": 24.0,  # +12 risk
        "windSpeedKmh": 20.0,  # +8 risk
        "windDirection": "WNW",
        "droughtIndex": 450  # +5 risk
    }
    location = {
        "sector": "Sector 2A - Oak Scrub",
        "altitudeMeters": 1200
    }
    
    results = evaluate_rules(weather, location)
    
    # Risk Score: 10 + 12 + 8 + 5 + 5 (scrub fuel) = 40
    assert results["risk_score"] == 40
    assert "South-East" in results["spread_vector"]
    assert "drone" in results["recommended_action"].lower()
