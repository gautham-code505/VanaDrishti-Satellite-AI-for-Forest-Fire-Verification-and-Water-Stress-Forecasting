from ai.src.providers.groq_client import GroqClient


def test_groq_client_fallback_without_key(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    client = GroqClient()

    assert client.client is None
    fallback = client.get_fallback_explanation(
        {"id": "INC-GROQ", "weather": {}},
        {"risk_score": 50, "primary_factor": "Dryness"},
    )
    assert "INC-GROQ" in fallback["summary"]
