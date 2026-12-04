import logging

logger = logging.getLogger(__name__)

def evaluate_rules(weather: dict, location: dict) -> dict:
    """
    Evaluates a set of deterministic rules on weather and location telemetry
    to calculate a base risk score, list triggered rules, and determine spread dynamics.
    
    Inputs:
        weather: dict with keys: tempCelsius, humidityPercent, windSpeedKmh, windDirection, droughtIndex
        location: dict with keys: sector, altitudeMeters, lat, lng
        
    Outputs:
        dict containing:
            risk_score: int (0 to 100)
            triggered_rules: list of str
            primary_factor: str
            spread_vector: str
            recommended_action: str
    """
    triggered_rules = []
    risk_score = 0
    
    # 1. Temperature Check (Max +25)
    temp = weather.get("tempCelsius", 0.0)
    if temp >= 38.0:
        triggered_rules.append("CRITICAL_TEMPERATURE: Temperature exceeds 38°C extreme threshold.")
        risk_score += 25
    elif temp >= 33.0:
        triggered_rules.append("HIGH_TEMPERATURE: Temperature exceeds 33°C alert threshold.")
        risk_score += 18
    elif temp >= 28.0:
        triggered_rules.append("MODERATE_TEMPERATURE: Temperature above normal seasonal parameters.")
        risk_score += 10
        
    # 2. Humidity Check (Max +25)
    humidity = weather.get("humidityPercent", 100)
    if humidity <= 12:
        triggered_rules.append("CRITICAL_HUMIDITY: Extreme fuel dryness with humidity <= 12%.")
        risk_score += 25
    elif humidity <= 18:
        triggered_rules.append("HIGH_HUMIDITY_ALERT: Dry fuel moisture profile with humidity <= 18%.")
        risk_score += 20
    elif humidity <= 25:
        triggered_rules.append("MODERATE_HUMIDITY: Low ambient moisture content with humidity <= 25%.")
        risk_score += 12

    # 3. Wind Speed Check (Max +25)
    wind_speed = weather.get("windSpeedKmh", 0.0)
    wind_dir = weather.get("windDirection", "N")
    if wind_speed >= 40:
        triggered_rules.append("CRITICAL_WIND_VECTION: Gusts exceed 40 km/h; high risk of rapid crown spread.")
        risk_score += 25
    elif wind_speed >= 25:
        triggered_rules.append("HIGH_WIND_ALERT: Moderate to high wind vectors between 25-40 km/h.")
        risk_score += 15
    elif wind_speed >= 15:
        triggered_rules.append("MODERATE_WIND: Gentle wind velocity, ground spread threat only.")
        risk_score += 8

    # 4. Drought Index Check (Max +15)
    drought = weather.get("droughtIndex", 0)
    if drought >= 800:
        triggered_rules.append("CRITICAL_DROUGHT_INDEX: Severe cumulative fuel deficit (KBDI >= 800).")
        risk_score += 15
    elif drought >= 600:
        triggered_rules.append("HIGH_DROUGHT_ALERT: High soil moisture depletion index (KBDI >= 600).")
        risk_score += 10
    elif drought >= 400:
        triggered_rules.append("MODERATE_DROUGHT: Elevated drought conditions (KBDI >= 400).")
        risk_score += 5

    # 5. Altitude and Sector Fuel Check (Max +10)
    altitude = location.get("altitudeMeters", 0)
    sector = location.get("sector", "").lower()
    
    # Pine and dry slope high altitude increases risk
    if altitude >= 1500 and ("pine" in sector or "conifer" in sector):
        triggered_rules.append("ELEVATED_FUEL_EXPOSURE: High altitude canopy with dense pine/conifer fuels.")
        risk_score += 10
    elif "scrub" in sector or "brush" in sector:
        triggered_rules.append("DRY_SCRUB_FUEL: Medium-risk ground brush fuels present.")
        risk_score += 5

    # Clamp risk score to 100
    risk_score = min(max(risk_score, 0), 100)

    # Determine primary risk factors
    factors = []
    if temp >= 33: factors.append("extreme heat")
    if humidity <= 18: factors.append("critically low fuel moisture")
    if wind_speed >= 25: factors.append("high winds")
    if drought >= 600: factors.append("drought stress")
    
    if not factors:
        primary_factor = "Baseline weather and terrain factors"
    else:
        primary_factor = f"Coinciding {', '.join(factors)}"

    # Determine spread vector
    spread_dir = "unknown"
    if wind_dir in ["SSW", "SW", "WSW", "S"]:
        spread_dir = "North-East"
    elif wind_dir in ["NNE", "NE", "ENE", "N"]:
        spread_dir = "South-West"
    elif wind_dir in ["WNW", "NW", "NNW", "W"]:
        spread_dir = "South-East"
    elif wind_dir in ["ESE", "SE", "SSE", "E"]:
        spread_dir = "North-West"
    
    spread_vector = f"{spread_dir}ward spread potential"
    if wind_speed > 25:
        spread_vector += f" along local wind corridor ({wind_dir} direction)"

    # Determine rule engine recommendation
    if risk_score >= 85:
        recommended_action = "Immediate deployment of Aerial Tanker and heavy ground crew forces."
    elif risk_score >= 60:
        recommended_action = "Dispatch local ground crews and support vehicles for containment line creation."
    elif risk_score >= 35:
        recommended_action = "Re-route reconnaissance drones for continuous FLIR sensor patrol."
    else:
        recommended_action = "Monitor status via stationary fire watch towers and satellite feeds."

    return {
        "risk_score": risk_score,
        "triggered_rules": triggered_rules,
        "primary_factor": primary_factor,
        "spread_vector": spread_vector,
        "recommended_action": recommended_action,
    }
