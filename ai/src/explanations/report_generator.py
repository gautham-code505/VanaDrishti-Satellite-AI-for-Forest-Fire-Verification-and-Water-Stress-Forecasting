import json
import logging
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from ai.src.providers.gemini_client import GeminiClient

logger = logging.getLogger(__name__)

def generate_ai_report(
    incident: dict, 
    dispatch_units: List[dict], 
    outcome: str = "CONTAINED",
    gemini_client: Optional[GeminiClient] = None
) -> dict:
    """
    Generates a post-incident AI summary report documenting tactical responses,
    environmental characteristics, resource usage, and recommendations.
    
    Inputs:
        incident: dict, the emergency incident data
        dispatch_units: list of dict, units that were dispatched
        outcome: str, outcome status of the incident (e.g. CONTAINED, RESOLVED)
        gemini_client: Optional[GeminiClient], pre-initialized Gemini client instance
        
    Outputs:
        dict containing the structured AI Report fields
    """
    client = gemini_client or GeminiClient()
    
    # Compile dispatch metrics
    personnel_count = sum(unit.get("personnelCount", 0) for unit in dispatch_units)
    avg_eta = 0.0
    if dispatch_units:
        avg_eta = sum(unit.get("etaMinutes", 0) for unit in dispatch_units) / len(dispatch_units)
        
    report_data = {
        "incident_id": incident.get("id", "UNKNOWN"),
        "code_name": incident.get("codeName", "UNKNOWN"),
        "title": incident.get("title", "Unnamed Incident"),
        "affected_area_hectares": incident.get("affectedAreaHectares", 0),
        "severity": incident.get("severity", "MODERATE"),
        "weather": incident.get("weather", {}),
        "location": incident.get("location", {}),
        "outcome": outcome,
        "dispatch_summary": {
            "units_deployed_count": len(dispatch_units),
            "total_personnel_engaged": personnel_count,
            "avg_unit_eta_minutes": round(avg_eta, 1),
            "deployed_units": [u.get("name", u.get("id")) for u in dispatch_units]
        }
    }
    
    # Prompt Gemini for a professional post-mortem executive summary
    sys_instruction = (
        "You are the VanaDrishti post-mortem analysis specialist. "
        "Your task is to compile a professional, detailed post-incident operational report "
        "summarizing the containment success, evaluating dispatch effectiveness, and outlining lessons learned. "
        "Your output must be structured JSON containing: "
        "'executive_summary', 'dispatch_effectiveness_rating' (e.g., HIGH/MED/LOW), 'tactical_analysis', "
        "'lessons_learned', 'reforestation_risk_level' (e.g. LOW/MOD/HIGH)."
    )
    
    prompt = (
        f"Generate a post-incident report for the following containment data:\n\n"
        f"{json.dumps(report_data, indent=2)}\n\n"
        f"Return raw JSON with keys: 'executive_summary', 'dispatch_effectiveness_rating', "
        f"'tactical_analysis', 'lessons_learned', 'reforestation_risk_level'."
    )
    
    raw_response = None
    if client.client:
        try:
            raw_response = client.generate_json_response(
                prompt=prompt,
                system_instruction=sys_instruction
            )
        except Exception as e:
            logger.error(f"Error querying Gemini for post-mortem report: {e}")
            
    # Parse report
    parsed_report = {}
    if raw_response:
        try:
            # Clean and validate
            from ai.src.explanations.response_validator import ResponseValidator
            cleaned = ResponseValidator.clean_raw_response(raw_response)
            parsed_report = json.loads(cleaned)
        except Exception as pe:
            logger.error(f"Error parsing post-mortem report JSON: {pe}")
            
    # Default Fallback values
    if not parsed_report or not isinstance(parsed_report, dict):
        logger.info("Generating deterministic fallback report summary.")
        parsed_report = {
            "executive_summary": f"Incident {report_data['code_name']} was successfully {outcome.lower()}. Containment was established in Sector {report_data['location'].get('sector')} after affecting {report_data['affected_area_hectares']} hectares under dry weather conditions.",
            "dispatch_effectiveness_rating": "HIGH" if avg_eta <= 10 else "MODERATE",
            "tactical_analysis": f"Deployment of {len(dispatch_units)} units with {personnel_count} total personnel engaged. Initial response ETA averaged {round(avg_eta, 1)} minutes. Firebreak operations successfully mitigated the {incident.get('aiRisk', {}).get('spreadVector', 'spread vector')}.",
            "lessons_learned": [
                "Early drone thermal anomalies continue to provide the highest lead time.",
                "Wind speed vector thresholds should trigger automated heavy tanker pre-positioning."
            ],
            "reforestation_risk_level": "HIGH" if report_data['affected_area_hectares'] > 100 else "MODERATE"
        }
        
    # Combine everything into a unified AI report schema
    report = {
        "incidentId": report_data["incident_id"],
        "codeName": report_data["code_name"],
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "affectedAreaHectares": report_data["affected_area_hectares"],
        "outcome": outcome,
        "personnelEngaged": personnel_count,
        "averageEtaMinutes": round(avg_eta, 1),
        "executiveSummary": parsed_report.get("executive_summary", ""),
        "dispatchEffectivenessRating": parsed_report.get("dispatch_effectiveness_rating", "MODERATE"),
        "tacticalAnalysis": parsed_report.get("tactical_analysis", ""),
        "lessonsLearned": parsed_report.get("lessons_learned", []),
        "reforestationRiskLevel": parsed_report.get("reforestation_risk_level", "MODERATE")
    }
    
    return report
