import logging
from typing import Dict, Any, Optional
from ai.src.providers.gemini_client import GeminiClient
from ai.src.explanations.prompt_builder import PromptBuilder
from ai.src.explanations.response_validator import ResponseValidator

logger = logging.getLogger(__name__)

def generate_explanation(
    incident_data: dict, 
    rule_results: dict, 
    confidence_results: dict,
    gemini_client: Optional[GeminiClient] = None
) -> dict:
    """
    Coordinates building prompts, querying Gemini API, validating JSON responses,
    and falling back to rule-based defaults in case of failure.
    
    Inputs:
        incident_data: dict, telemetry and information of the incident
        rule_results: dict, outputs from the rule engine
        confidence_results: dict, confidence assessments from the confidence engine
        gemini_client: Optional[GeminiClient], pre-initialized Gemini client instance
        
    Outputs:
        dict containing the structured explainability fields
    """
    client = gemini_client or GeminiClient()
    
    # 1. Build prompts
    prompt = PromptBuilder.build_user_prompt(incident_data, rule_results, confidence_results)
    sys_instruction = PromptBuilder.get_system_instruction()
    
    # 2. Call Gemini
    raw_response = None
    try:
        raw_response = client.generate_json_response(
            prompt=prompt,
            system_instruction=sys_instruction
        )
    except Exception as e:
        logger.error(f"Failed to query Gemini API in generate_explanation: {e}")
        
    # 3. Validate response
    if raw_response:
        try:
            validated_explanation = ResponseValidator.validate_and_parse(raw_response)
            logger.info("Successfully generated and validated Gemini explainability content.")
            return validated_explanation
        except Exception as ve:
            logger.error(f"Response validation failed for Gemini output: {ve}")
            
    # 4. Fallback if Gemini failed or JSON was invalid
    logger.info("Falling back to deterministic rule engine defaults for explainability.")
    fallback = client.get_fallback_explanation(incident_data, rule_results)
    fallback["source"] = "fallback"  # callers can keep an earlier, richer explanation
    return fallback
