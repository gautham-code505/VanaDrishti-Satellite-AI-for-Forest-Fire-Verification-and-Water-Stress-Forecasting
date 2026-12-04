import json
from typing import Dict, Any

class PromptBuilder:
    """
    Constructs system instructions and user prompts for the Gemini model to analyze
    incident risk data and provide explainable decision-support recommendations.
    """

    @staticmethod
    def get_system_instruction() -> str:
        return (
            "You are the VanaDrishti AI Decision Intelligence Explainer.\n"
            "Your objective is to provide a structured, explainable analysis of forest wildfire incidents "
            "based on incoming telemetry and deterministic rule engine outputs.\n\n"
            "CRITICAL OPERATIONAL RULES:\n"
            "1. You are a decision support system. You MUST NOT make safety-critical operational decisions yourself. "
            "All recommendations are suggestions for the human Incident Commander / Officer, who always has the final approval.\n"
            "2. Never say 'I have decided to dispatch X'. Instead say: 'Recommended tactical action is to dispatch X'.\n"
            "3. You must base your reasoning on the provided weather telemetry, location sector characteristics, and the "
            "deterministic risk score calculated by our Rule Engine.\n"
            "4. Your output MUST be valid JSON, containing exactly the keys specified in the prompt.\n"
            "5. Do not include markdown formatting like ```json or ``` in your response, output raw JSON text only."
        )

    @staticmethod
    def build_user_prompt(
        incident_data: dict, 
        rule_results: dict, 
        confidence_results: dict
    ) -> str:
        """
        Builds the user prompt containing incident context, weather metrics,
        rule engine risk outputs, and confidence ratings.
        """
        # Format weather
        weather = incident_data.get("weather", {})
        location = incident_data.get("location", {})
        
        prompt_data = {
            "incident_id": incident_data.get("id", "UNKNOWN"),
            "code_name": incident_data.get("codeName", "UNKNOWN"),
            "title": incident_data.get("title", "Unnamed Incident"),
            "severity": incident_data.get("severity", "MODERATE"),
            "status": incident_data.get("status", "ACTIVE"),
            "affected_area_hectares": incident_data.get("affectedAreaHectares", 0),
            
            "location": {
                "sector": location.get("sector", "Unknown Sector"),
                "altitude_meters": location.get("altitudeMeters", 0),
                "latitude": location.get("lat"),
                "longitude": location.get("lng"),
            },
            "weather": {
                "temperature_celsius": weather.get("tempCelsius"),
                "humidity_percent": weather.get("humidityPercent"),
                "wind_speed_kmh": weather.get("windSpeedKmh"),
                "wind_direction": weather.get("windDirection"),
                "drought_index": weather.get("droughtIndex"),
            },
            "deterministic_analysis": {
                "base_risk_score": rule_results.get("risk_score"),
                "primary_factor": rule_results.get("primary_factor"),
                "spread_vector": rule_results.get("spread_vector"),
                "rule_recommendation": rule_results.get("recommended_action"),
                "triggered_rules": rule_results.get("triggered_rules", []),
            },
            "confidence_metrics": {
                "confidence_score": confidence_results.get("confidence_score"),
                "assessed_factors": confidence_results.get("factors_assessed", {}),
                "data_gaps": confidence_results.get("data_gaps", []),
            }
        }

        # Build prompt text
        prompt = (
            f"Analyze the following incident data and deterministic evaluations:\n\n"
            f"{json.dumps(prompt_data, indent=2)}\n\n"
            f"Please generate a detailed, explainable risk assessment in JSON format with the following keys:\n"
            f"- 'summary': A concise summary of the situation (1-2 sentences).\n"
            f"- 'reason': A detailed explanation of why the risk score is what it is, referencing the weather metrics.\n"
            f"- 'evidence': The core telemetry data points that support this risk assessment (e.g. low humidity, high winds).\n"
            f"- 'risk_factors': A list of key factors driving the risk (e.g. drought index, conifer fuel load).\n"
            f"- 'recommended_actions': A list of tactical responses suggested for human officer approval.\n"
            f"- 'alternative_actions': A list of backup or secondary tactical options.\n"
            f"- 'safety_notes': Operational safety precautions for crews deployed in this sector.\n"
            f"- 'limitations': Limitations of this automated assessment based on data gaps or confidence score.\n"
        )
        
        return prompt
