"""Groq provider adapter for VanaDrishti explainability requests."""

import logging
import os
import time
from typing import Optional

from ai.src.providers.gemini_client import GeminiClient

logger = logging.getLogger(__name__)

try:
    from groq import Groq
    GROQ_AVAILABLE = True
except ImportError:
    GROQ_AVAILABLE = False
    logger.warning("groq SDK is not installed; Groq provider is unavailable.")


class GroqClient(GeminiClient):
    """OpenAI-compatible Groq client with the same interface as GeminiClient."""

    def __init__(self, api_key: Optional[str] = None):
        self.api_key = api_key or os.environ.get("GROQ_API_KEY")
        self.client = None

        if GROQ_AVAILABLE and self.api_key:
            try:
                self.client = Groq(api_key=self.api_key)
                logger.info("Groq client initialized successfully.")
            except Exception as exc:
                logger.error("Unable to initialize Groq client: %s", exc)
        elif not self.api_key:
            logger.info("GROQ_API_KEY is not configured; continuing to next provider.")

    def generate_json_response(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        model: str = "llama-3.3-70b-versatile",
        max_retries: int = 2,
        initial_backoff: float = 1.0,
        timeout_seconds: float = 10.0,
    ) -> Optional[str]:
        if not self.client:
            return None

        messages = []
        if system_instruction:
            messages.append({"role": "system", "content": system_instruction})
        messages.append({"role": "user", "content": prompt + "\nReturn valid JSON only."})

        backoff = initial_backoff
        for attempt in range(1, max_retries + 1):
            try:
                response = self.client.chat.completions.create(
                    model=model,
                    messages=messages,
                    temperature=0.2,
                    max_tokens=1200,
                    timeout=timeout_seconds,
                )
                content = response.choices[0].message.content if response.choices else None
                if content:
                    return content
                raise ValueError("Empty response returned from Groq")
            except Exception as exc:
                logger.warning("Groq request failed (%s/%s): %s", attempt, max_retries, exc)
                if attempt == max_retries:
                    return None
                time.sleep(backoff)
                backoff *= 2
        return None
