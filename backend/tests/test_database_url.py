from backend.app.core.database import normalize_url


def test_hosted_postgres_urls_use_psycopg3():
    assert normalize_url("postgres://u:p@h/db?sslmode=require") == "postgresql+psycopg://u:p@h/db?sslmode=require"
    assert normalize_url("postgresql://u:p@h/db") == "postgresql+psycopg://u:p@h/db"


def test_other_urls_unchanged():
    for url in ("postgresql+psycopg://u@h/db", "sqlite:////tmp/x.db", "sqlite:///./forestvigil.db"):
        assert normalize_url(url) == url
