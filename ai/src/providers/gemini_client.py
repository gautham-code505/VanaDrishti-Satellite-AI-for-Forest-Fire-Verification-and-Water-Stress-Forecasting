import os
import time
import logging
from typing import Optional, Dict, Any

logger = logging.getLogger(__name__)

# Try importing the new Google Gen AI SDK
try:
    from google import genai
    from google.genai import types
    from google.genai.errors import APIError
    GENAI_AVAILABLE = True
except ImportError:
    GENAI_AVAILABLE = False
    logger.warning("google-genai SDK not installed or unavailable. Gemini client will use fallback mode.")

class GeminiClient:
    """
    Client for interacting with Gemini using the official Google Gen AI SDK.
    Features robust retry handling, timeout management, and deterministic fallback.
    """
    
    def __init__(self, api_key: Optional[str] = None):
        # Read API key from parameter or environment
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY")
        self.client = None
        
        if GENAI_AVAILABLE and self.api_key:
            try:
                # Initialize the official GenAI Client
                self.client = genai.Client(api_key=self.api_key)
                logger.info("GenAI client initialized successfully.")
            except Exception as e:
                logger.error(f"Error initializing GenAI client: {e}")
                self.client = None
        else:
            if not self.api_key:
                logger.warning("GEMINI_API_KEY environment variable is missing. Client will run in fallback mode.")

    def generate_json_response(
        self, 
        prompt: str, 
        system_instruction: Optional[str] = None,
        model: str = "gemini-2.5-flash",
        max_retries: int = 3,
        initial_backoff: float = 1.0,
        timeout_seconds: float = 10.0
    ) -> Optional[str]:
        """
        Sends a prompt to Gemini and requests a structured JSON response.
        Retries on transient errors and falls back to None on complete failure.
        """
        if not self.client:
            logger.warning("Gemini Client is not configured. Falling back to rule engine defaults.")
            return None
            
        # Prepare content config
        config = {}
        if system_instruction:
            config["system_instruction"] = system_instruction
            
        # Enforce JSON output format
        # In google-genai SDK, response_mime_type is set inside types.GenerateContentConfig
        try:
            content_config = types.GenerateContentConfig(
                response_mime_type="application/json",
                system_instruction=system_instruction,
                temperature=0.2, # low temperature for decision support reasoning consistency
            )
        except Exception as config_err:
            logger.error(f"Failed to prepare GenerateContentConfig: {config_err}")
            return None

        backoff = initial_backoff
        for attempt in range(1, max_retries + 1):
            try:
                # Execute the content generation call
                # Note: google-genai client uses client.models.generate_content
                response = self.client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=content_config
                )
                
                # Check response
                if response and response.text:
                    return response.text
                else:
                    raise ValueError("Empty response text returned from Gemini API")
                    
            except APIError as api_err:
                logger.warning(f"Gemini API Error (Attempt {attempt}/{max_retries}): {api_err}")
                if attempt == max_retries:
                    logger.error("Max retries reached. Gemini API call failed.")
                    return None
            except Exception as other_err:
                logger.error(f"Unexpected error in Gemini API call (Attempt {attempt}/{max_retries}): {other_err}")
                if attempt == max_retries:
                    return None
                    
            # Exponential backoff wait
            time.sleep(backoff)
            backoff *= 2.0
            
        return None

    def get_fallback_explanation(self, incident_data: dict, rule_results: dict) -> dict:
        """
        Produces a high-quality deterministic fallback response mimicking the Gemini
        structured JSON structure to guarantee system resilience.
        """
        severity = incident_data.get("severity", "MODERATE")
        risk_score = rule_results.get("risk_score", 50)
        primary_factor = rule_results.get("primary_factor", "Weather conditions")
        spread_vector = rule_results.get("spread_vector", "Stationary spread potential")
        recommended_action = rule_results.get("recommended_action", "Monitor status.")
        
        # Structure matching explainability expectations
        return {
            "summary": f"Deterministic fallback analysis for incident {incident_data.get('id', 'unknown')}.",
            "reason": f"Active wildfire warning evaluated with base risk score of {risk_score}/100. Deterministic assessment triggered due to unavailable AI connection.",
            "evidence": f"Weather metrics: Temp={incident_data.get('weather', {}).get('tempCelsius')}°C, Humidity={incident_data.get('weather', {}).get('humidityPercent')}%, Wind={incident_data.get('weather', {}).get('windSpeedKmh')}km/h.",
            "risk_factors": [
                "Low fuel moisture levels",
                "Atmospheric vapor pressure deficit",
                "Regional drought stress conditions"
            ],
            "recommended_actions": [
                recommended_action,
                "Audit local containment line status immediately."
            ],
            "alternative_actions": [
                "Pre-position auxiliary ground crew near sector boundary.",
                "Increase aerial drone sensor telemetry frequency."
            ],
            "safety_notes": [
                "Avoid deploying personnel directly into unverified spread vectors.",
                "Ensure all field crews maintain visual contact with tactical officers."
            ],
            "limitations": [
                "Fallback response; natural language reasoning model offline.",
                "Analysis constrained to rule-based logic without live imagery auditing."
            ]
        }
