import logging

logger = logging.getLogger(__name__)

class ConfidenceEngine:
    """
    Calculates the confidence score of incident risk assessments based on the presence,
    completeness, and quality of incoming data.
    """
    
    @staticmethod
    def calculate_confidence(incident_data: dict) -> dict:
        """
        Calculates a score between 0.0 and 1.0.
        
        Input:
            incident_data: dict with location, weather, and other sensor attributes.
            
        Output:
            dict containing:
                confidence_score: float (0.0 to 1.0)
                factors_assessed: dict of checked points and their status
                data_gaps: list of missing/low-quality fields
        """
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
            "factors_assessed": factors,
            "data_gaps": data_gaps
        }
