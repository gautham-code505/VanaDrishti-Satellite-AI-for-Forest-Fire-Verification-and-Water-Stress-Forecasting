import logging
import json
from typing import Dict, Any, List, Optional
from ai.src.rule_engine.rule_evaluator import evaluate_rules
from ai.src.evaluation.confidence_engine import ConfidenceEngine
from ai.src.explanations.explainability import generate_explanation
from ai.src.explanations.report_generator import generate_ai_report
from ai.src.explanations.response_validator import ResponseValidator
from ai.src.providers.gemini_client import GeminiClient
from ai.src.providers.groq_client import GroqClient
from dotenv import load_dotenv

# Load ignored local development secrets when the service starts.
load_dotenv()

logger = logging.getLogger(__name__)

class DecisionIntelligenceEngine:
    """
    Main entry point for the VanaDrishti Decision Intelligence Engine (FDIE).
    Coordinates the pipeline: Incident Context -> Rule Engine -> Confidence Engine -> Gemini Explainability.
    """
    
    def __init__(self, api_key: Optional[str] = None):
        # Groq is preferred when configured. Gemini and the deterministic rule
        # engine remain fallbacks so quota or network failures do not stop a mission.
        self.gemini_client = GroqClient(api_key=api_key)
        if not self.gemini_client.client:
            self.gemini_client = GeminiClient(api_key=api_key)
        logger.info("DecisionIntelligenceEngine initialized with %s.", type(self.gemini_client).__name__)

    def evaluate_incident(self, incident_data: dict) -> dict:
        """
        Runs the full assessment pipeline on incident data.
        
        Input:
            incident_data: dict containing id, title, severity, location, weather, and other metadata
            
        Output:
            dict containing the full assessment report, including the raw rule and confidence results,
            and the final integrated airisk analysis block.
        """
        logger.info(f"Evaluating incident {incident_data.get('id', 'unknown')}...")
        
        # 1. Context Collection & Validation
        weather = incident_data.get("weather", {})
        location = incident_data.get("location", {})
        
        # 2. Rule Engine and Risk Scoring
        rule_results = evaluate_rules(weather, location)
        
        # 3. Confidence Engine
        confidence_results = ConfidenceEngine.calculate_confidence(incident_data)
        
        # 4. Gemini Explainability
        ai_explanation = generate_explanation(
            incident_data=incident_data,
            rule_results=rule_results,
            confidence_results=confidence_results,
            gemini_client=self.gemini_client
        )
        
        # 5. Build AIRiskAnalysis compliant block
        # Extract recommended action (prefer Gemini's first recommended action if available)
        recommended_action = rule_results["recommended_action"]
        if ai_explanation.get("recommended_actions"):
            recommended_action = ai_explanation["recommended_actions"][0]
            
        ai_risk_block = {
            "riskScorePercent": rule_results["risk_score"],
            "confidenceScore": confidence_results["confidence_score"],
            "primaryFactor": rule_results["primary_factor"],
            "spreadVector": rule_results["spread_vector"],
            "recommendedAction": recommended_action,
            "aiExplanation": ai_explanation.get("reason", ai_explanation.get("summary", "No details available."))
        }
        
        # We can also attach the full explanation details under helper keys for extended UI inspection
        assessment = {
            "id": incident_data.get("id"),
            "aiRisk": ai_risk_block,
            "fullExplainability": ai_explanation,
            "confidenceDetails": confidence_results,
            "ruleDetails": rule_results
        }
        
        return assessment

    def generate_post_incident_report(self, incident: dict, dispatch_units: List[dict], outcome: str = "CONTAINED") -> dict:
        """
        Generates a post-incident report summarizing details.
        """
        return generate_ai_report(
            incident=incident,
            dispatch_units=dispatch_units,
            outcome=outcome,
            gemini_client=self.gemini_client
        )

    def generate_daily_brief_recommendation(self, brief_context: dict) -> str:
        """Return one concise, operational recommendation for the daily brief."""
        fallback = (
            f"Prioritize patrol coverage in {brief_context['weather']['sector']} and verify "
            "the highest-risk incident before the next operational handover."
        )
        prompt = (
            "You are VanaDrishti's daily operations advisor. Based only on this JSON, "
            "return JSON with a single key named recommendation. The recommendation must be "
            "one concise, safety-first sentence and must not invent facts.\n\n"
            + json.dumps(brief_context)
        )
        try:
            raw_response = self.gemini_client.generate_json_response(
                prompt=prompt,
                system_instruction="Provide concise, safety-first forest operations advice.",
            )
            if raw_response:
                payload = json.loads(ResponseValidator.clean_raw_response(raw_response))
                recommendation = str(payload.get("recommendation", "")).strip()
                if recommendation:
                    return recommendation
        except Exception as exc:
            logger.warning("Daily brief AI summary failed; using deterministic fallback: %s", exc)
        return fallback
