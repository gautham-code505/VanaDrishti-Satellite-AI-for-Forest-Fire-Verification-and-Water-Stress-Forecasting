# Development Guide

1. Copy `.env.example` to `.env` at the repository root and add `GROQ_API_KEY` or `GEMINI_API_KEY`. Never commit `.env`.
2. Install Python dependencies with `pip install -r requirements.txt`.
3. Install web dependencies with `npm --prefix frontend install`.

Run the API from the repository root:

```text
uvicorn backend.app.main:app --reload --port 8000
```

Run the dashboard in another terminal:

```text
npm --prefix frontend run dev
```

Before merging work, run `pytest backend/tests ai/tests -q`, `npm --prefix frontend run test`, and `npm --prefix frontend run build`.
