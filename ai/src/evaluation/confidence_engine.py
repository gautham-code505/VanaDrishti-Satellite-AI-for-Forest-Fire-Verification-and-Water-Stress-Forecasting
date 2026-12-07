import logging
from datetime import date

from ai.src.evaluation import ml_outputs

logger = logging.getLogger(__name__)

_NO_ALERTS = object()


def _incident_date(incident_data: dict) -> date | None:
    stamp = incident_data.get("timestamp") or ""
    try:
        return date.fromisoformat(str(stamp)[:10])
    except ValueError:
        return None


class ConfidenceEngine:
    """
    Confidence of an incident assessment.

    Primary (method "conformal"): when the incident matches a model-verified FIRMS alert
    (ml/outputs/alerts_verified.json, within 1 km and 1 day), the confidence is that alert's
    calibrated fire probability p_fire, with its Venn-Abers interval and 90% conformal label.
    Fallback (method "data_completeness"): the share of required telemetry present and valid.
    Data gaps are always reported.
    """

    @staticmethod
    def calculate_confidence(incident_data: dict, alerts=_NO_ALERTS) -> dict:
        """
        Calculates a score between 0.0 and 1.0.

        Input:
            incident_data: dict with location, weather, timestamp and other sensor attributes.
            alerts: verified alerts to match against (default: the ML output file, real or mock).

        Output:
            dict containing:
                confidence_score: float (0.0 to 1.0)
                method: "conformal" | "data_completeness"
                factors_assessed: dict of checked points and their status
                data_gaps: list of missing/low-quality fields
                and, for "conformal": interval [ci_low, ci_high], label, alert_id
        """
        result = ConfidenceEngine._data_completeness(incident_data)
        location = incident_data.get("location", {})
        lat, lng = location.get("lat"), location.get("lng")
        if lat is None or lng is None:
            return result
        if alerts is _NO_ALERTS:
            try:
                alerts = ml_outputs.load("alerts_verified.json")
            except (OSError, ValueError) as err:  # unreadable file: keep the fallback score
                logger.warning(f"Verified alerts unavailable: {err}")
                alerts = None
        alert = ml_outputs.match_alert(lat, lng, _incident_date(incident_data), alerts)
        if alert is None:
            return result
        result.update(
            confidence_score=round(float(alert["p_fire"]), 2),
            method="conformal",
            interval=[alert["ci_low"], alert["ci_high"]],
            label=alert["label"],
            alert_id=alert["id"],
        )
        result["factors_assessed"]["verified_alert_match"] = True
        return result

    @staticmethod
    def _data_completeness(incident_data: dict) -> dict:
        """Share of required telemetry that is present and valid (the original FIOS score)."""
        factors = {}
        data_gaps = []
        
        # 1. Weather Telemetry Completeness (Max 40 points / 0.40)
        weather = incident_data.get("weather", {})
        temp = weather.get("tempCelsius")
        humidity = weather.get("humidityPercent")
        wind_speed = weather.get("windSpeedKmh")
        wind_dir = weather.get("windDirection")
        drought = weather.get("droughtIndex")
        
        weather_score = 0
        if temp is not None and -20 <= temp <= 65:
            weather_score += 10
            factors["temperature_valid"] = True
        else:
            factors["temperature_valid"] = False
            data_gaps.append("Temperature telemetry missing or outside physical limits")
            
        if humidity is not None and 0 <= humidity <= 100:
            weather_score += 10
            factors["humidity_valid"] = True
        else:
            factors["humidity_valid"] = False
            data_gaps.append("Humidity telemetry missing or outside 0-100% bounds")
            
        if wind_speed is not None and wind_speed >= 0 and wind_dir:
            weather_score += 10
            factors["wind_valid"] = True
        else:
            factors["wind_valid"] = False
            data_gaps.append("Wind speed/direction vector incomplete")
            
        if drought is not None and 0 <= drought <= 1000:
            weather_score += 10
            factors["drought_index_valid"] = True
        else:
            factors["drought_index_valid"] = False
            data_gaps.append("Keetch-Byram Drought Index (KBDI) missing or invalid")
            
        # 2. GPS & Spatial Verification (Max 30 points / 0.30)
        location = incident_data.get("location", {})
        lat = location.get("lat")
        lng = location.get("lng")
        altitude = location.get("altitudeMeters")
        
        gps_score = 0
        if lat is not None and lng is not None and -90 <= lat <= 90 and -180 <= lng <= 180:
            gps_score += 15
            # Assume high accuracy unless explicitly flagged
            gps_accuracy = incident_data.get("gps_accuracy_meters", 5.0)
            if gps_accuracy <= 10.0:
                gps_score += 5
                factors["gps_precision"] = "HIGH"
            else:
                factors["gps_precision"] = "LOW"
                data_gaps.append("GPS dilution of precision (>10m error margin)")
        else:
            factors["gps_precision"] = "INVALID"
            data_gaps.append("GPS coordinate pair missing or invalid")
            
        if altitude is not None and altitude >= -100:
            gps_score += 10
            factors["altitude_valid"] = True
        else:
            factors["altitude_valid"] = False
            data_gaps.append("Altitude coordinates missing")
            
        # 3. Sector & Boundary Verification (Max 15 points / 0.15)
        sector = location.get("sector", "")
        sector_score = 0
        if sector and len(sector.strip()) > 5:
            sector_score += 10
            factors["boundary_verified"] = True
            
            # Check fuel classification details
            if any(fuel in sector.lower() for fuel in ["pine", "conifer", "brush", "scrub", "grass", "canopy"]):
                sector_score += 5
                factors["fuel_classified"] = True
            else:
                factors["fuel_classified"] = False
                data_gaps.append("Sector fuel type classification is generic or unverified")
        else:
            factors["boundary_verified"] = False
            factors["fuel_classified"] = False
            data_gaps.append("Incident sector boundaries unverified in spatial database")

        # 4. Sensor & Resource Health completeness (Max 15 points / 0.15)
        sensor_completeness = incident_data.get("sensorCompleteness", 1.0)
        resource_check = incident_data.get("resourceAvailabilityCheck", True)
        
        sensor_score = 0
        if sensor_completeness >= 0.8:
            sensor_score += 10
            factors["sensors_online"] = True
        else:
            sensor_score += 5
            factors["sensors_online"] = False
            data_gaps.append("Partial sensor dropout (FLIR/Multi-spectral satellite feeds)")
            
        if resource_check:
            sensor_score += 5
            factors["resources_audited"] = True
        else:
            data_gaps.append("Incident response resource allocation status audit pending")
            factors["resources_audited"] = False
            
        # Aggregate scores
        total_points = weather_score + gps_score + sector_score + sensor_score
        confidence_score = float(total_points) / 100.0
        
        return {
            "confidence_score": round(confidence_score, 2),
            "method": "data_completeness",
            "factors_assessed": factors,
            "data_gaps": data_gaps
        }
