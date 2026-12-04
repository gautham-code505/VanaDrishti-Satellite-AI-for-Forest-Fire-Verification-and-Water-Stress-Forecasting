import json
import pytest
from unittest.mock import MagicMock, patch

from ai.src.explanations.prompt_builder import PromptBuilder
from ai.src.explanations.response_validator import ResponseValidator
from ai.src.explanations.explainability import generate_explanation
from ai.src.explanations.report_generator import generate_ai_report
from ai.src.providers.gemini_client import GeminiClient

def test_prompt_builder():
    """
    Checks that PromptBuilder embeds inputs into system instruction and user prompt.
    """
    incident = {"id": "INC-123", "title": "Fire 1", "weather": {"tempCelsius": 40}}
    rules = {"risk_score": 90, "primary_factor": "Heat"}
    confidence = {"confidence_score": 0.9}
    
    user_prompt = PromptBuilder.build_user_prompt(incident, rules, confidence)
    sys_prompt = PromptBuilder.get_system_instruction()
    
    assert "INC-123" in user_prompt
    assert "90" in user_prompt
    assert "safety-critical" in sys_prompt


def test_response_validator_clean():
    """
    Checks response cleaning from markdown wrapping and fluff.
    """
    raw_markdown = "```json\n{\n  \"summary\": \"Test summary\"\n}\n```"
    cleaned = ResponseValidator.clean_raw_response(raw_markdown)
    assert cleaned == "{\n  \"summary\": \"Test summary\"\n}"
    
    raw_fluff = "Here is the result:\n{\n  \"reason\": \"Extreme dry wind\"\n}\nHave a nice day!"
    cleaned_fluff = ResponseValidator.clean_raw_response(raw_fluff)
    assert cleaned_fluff == "{\n  \"reason\": \"Extreme dry wind\"\n}"


def test_response_validator_schema_validation():
    """
    Verifies validation and default value injection.
    """
    valid_json = json.dumps({
        "summary": "Wildfire threat level critical.",
        "reason": "Vapor pressure deficit high.",
        "evidence": "12% humidity",
        "risk_factors": ["Heat", "Wind"],
        "recommended_actions": ["Dispatch drone"],
        "alternative_actions": ["Monitor tower"],
        "safety_notes": ["Crew safety first"],
        "limitations": ["Sensor error possible"]
    })
    
    parsed = ResponseValidator.validate_and_parse(valid_json)
    assert parsed["summary"] == "Wildfire threat level critical."
    assert len(parsed["risk_factors"]) == 2
    
    # Missing optional keys are patched by validator
    incomplete_json = json.dumps({
        "summary": "Fire watch active",
        "reason": "Heat wave",
        "evidence": "35C temp",
    })
    
    parsed_patched = ResponseValidator.validate_and_parse(incomplete_json)
    assert parsed_patched["summary"] == "Fire watch active"
    assert parsed_patched["recommended_actions"] == ["Audit local containment and monitor telemetry."]
    assert isinstance(parsed_patched["safety_notes"], list)


@patch("ai.src.providers.gemini_client.GENAI_AVAILABLE", True)
def test_gemini_client_fallback_on_missing_key():
    """
    Verifies that GeminiClient degrades gracefully to fallback dictionary when API Key is missing.
    """
    client = GeminiClient(api_key=None) # no key provided
    assert client.client is None
    
    incident = {"id": "INC-001", "weather": {"tempCelsius": 35}}
    rules = {"risk_score": 60, "primary_factor": "Dryness"}
    
    fallback = client.get_fallback_explanation(incident, rules)
    assert "INC-001" in fallback["summary"]
    assert "limitations" in fallback


def test_explainability_orchestrated_fallback():
    """
    Checks that the orchestrator generate_explanation uses fallback when API client encounters error.
    """
    # Create client mock that throws exception
    mock_client = MagicMock(spec=GeminiClient)
    mock_client.client = True
    mock_client.generate_json_response.side_effect = Exception("API connection refused")
    mock_client.get_fallback_explanation.return_value = {"summary": "Mock fallback"}
    
    incident = {}
    rules = {}
    confidence = {}
    
    res = generate_explanation(incident, rules, confidence, gemini_client=mock_client)
    assert res["summary"] == "Mock fallback"
    mock_client.get_fallback_explanation.assert_called_once()


def test_ai_report_generator_fallback():
    """
    Verifies that post-incident report compiles correct structure using fallback.
    """
    incident = {
        "id": "INC-2026-99",
        "codeName": "TEST-FIRE",
        "affectedAreaHectares": 50,
        "location": {"sector": "Sector 1A"},
        "weather": {"tempCelsius": 30}
    }
    units = [
        {"id": "U1", "name": "Crew 1", "personnelCount": 10, "etaMinutes": 5},
        {"id": "U2", "name": "Crew 2", "personnelCount": 5, "etaMinutes": 15}
    ]
    
    report = generate_ai_report(incident, units, outcome="RESOLVED")
    
    assert report["incidentId"] == "INC-2026-99"
    assert report["codeName"] == "TEST-FIRE"
    assert report["outcome"] == "RESOLVED"
    assert report["personnelEngaged"] == 15
    assert report["averageEtaMinutes"] == 10.0
    assert "reforestationRiskLevel" in report
