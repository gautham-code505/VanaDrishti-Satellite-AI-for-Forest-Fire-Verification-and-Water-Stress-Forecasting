# System Architecture

```text
React dashboard → FastAPI service → SQLite development database
                              └→ Decision Intelligence Engine
                                  ├→ Rule engine and confidence engine
                                  ├→ Groq provider
                                  ├→ Gemini provider
                                  └→ deterministic fallback
```

The frontend proxies `/api` requests to the backend during development. Mock data is shown only if the backend is offline.
