import json
import logging
from typing import Dict, Any, List

logger = logging.getLogger(__name__)

class ResponseValidator:
    """
    Validates and cleans the JSON responses returned by the Gemini API,
    ensuring they conform to the required explainability schema.
    """
    
    REQUIRED_KEYS = [
        "summary", 
        "reason", 
        "evidence", 
        "risk_factors", 
        "recommended_actions", 
        "alternative_actions", 
        "safety_notes", 
        "limitations"
    ]

    @classmethod
    def clean_raw_response(cls, raw_text: str) -> str:
        """
        Cleans markdown wrappers like ```json and other surrounding fluff
        to extract the raw JSON string.
        """
        if not raw_text:
            return ""
            
        cleaned = raw_text.strip()
        
        # Remove markdown fence blocks if present
        if cleaned.startswith("```"):
            lines = cleaned.splitlines()
            # If the first line starts with ``` (e.g. ```json or ```), discard it
            if lines[0].startswith("```"):
                lines = lines[1:]
            # If the last line ends with ```, discard it
            if lines and lines[-1].strip() == "```":
                lines = lines[:-1]
            cleaned = "\n".join(lines).strip()
            
        # Search for first { and last } to crop the content if there's surrounding text
        start_idx = cleaned.find("{")
        end_idx = cleaned.rfind("}")
        
        if start_idx != -1 and end_idx != -1 and end_idx > start_idx:
            cleaned = cleaned[start_idx:end_idx + 1]
            
        return cleaned

    @classmethod
    def validate_and_parse(cls, raw_text: str) -> Dict[str, Any]:
        """
        Parses raw text into JSON, checks all required keys, and sanitizes types.
        Raises ValueError if validation fails.
        """
        cleaned_json = cls.clean_raw_response(raw_text)
        if not cleaned_json:
            raise ValueError("Raw text did not contain any extractable content")
            
        try:
            data = json.loads(cleaned_json)
        except json.JSONDecodeError as jde:
            logger.error(f"JSON parsing error: {jde}. Raw text snippet: {raw_text[:200]}")
            raise ValueError(f"Invalid JSON format in model response: {jde}")

        if not isinstance(data, dict):
            raise ValueError("Model response did not evaluate to a JSON object/dict")
            
        # Verify keys and initialize default list if any is missing
        missing_keys = []
        for key in cls.REQUIRED_KEYS:
            if key not in data:
                missing_keys.append(key)
                
        if missing_keys:
            logger.warning(f"Gemini response was missing keys: {missing_keys}. Patching defaults.")
            
        # Patch/sanitize data
        sanitized = {}
        sanitized["summary"] = str(data.get("summary", "No summary provided by AI."))
        sanitized["reason"] = str(data.get("reason", "No reason details provided by AI."))
        sanitized["evidence"] = str(data.get("evidence", "No evidence description provided by AI."))
        
        # Ensure list types
        for list_key in ["risk_factors", "recommended_actions", "alternative_actions", "safety_notes", "limitations"]:
            val = data.get(list_key, [])
            if isinstance(val, list):
                sanitized[list_key] = [str(item) for item in val if item]
            elif isinstance(val, str):
                # If model returned comma separated string instead of array, split it
                sanitized[list_key] = [item.strip() for item in val.split(",") if item.strip()]
            else:
                sanitized[list_key] = []
                
        # Make sure there is at least something in recommended actions
        if not sanitized["recommended_actions"]:
            sanitized["recommended_actions"] = ["Audit local containment and monitor telemetry."]
            
        return sanitized
