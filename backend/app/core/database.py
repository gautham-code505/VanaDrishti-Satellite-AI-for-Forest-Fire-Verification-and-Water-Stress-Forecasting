import os
import logging
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

logger = logging.getLogger(__name__)

# Base class for SQLAlchemy models
Base = declarative_base()



def normalize_url(url: str) -> str:
    """Use the installed psycopg 3 driver; hosted Postgres (Neon, Vercel) gives postgres://."""
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


# Retrieve database URL from environment variables
DATABASE_URL = normalize_url(os.environ.get(
    "DATABASE_URL",
    "postgresql://forestvigil:forestvigil@localhost:5432/forestvigil"
))

# Resilient connection initialization
engine = None
SessionLocal = None

try:
    # Attempt to connect to PostgreSQL if configured
    if DATABASE_URL.startswith("postgresql"):
        logger.info(f"Connecting to PostgreSQL database at {DATABASE_URL.split('@')[-1]}")
        engine = create_engine(
            DATABASE_URL, 
            pool_pre_ping=True,
            # Fail fast; no server-side prepared statements, which break behind
            # Neon's PgBouncer pooler (transaction mode).
            connect_args={"connect_timeout": 5, "prepare_threshold": None}
        )
        # Test connection
        with engine.connect() as conn:
            pass
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
        logger.info("Successfully connected to PostgreSQL database.")
except Exception as pg_err:
    logger.warning(
        f"PostgreSQL connection failed: {pg_err}. "
        "Falling back to local SQLite database for operations."
    )
    engine = None

if engine is None:
    # Use SQLite fallback
    # sqlite:///./forestvigil.db
    # DATABASE_URL=sqlite:///... picks the file (serverless hosts can only write to /tmp).
    sqlite_url = DATABASE_URL if DATABASE_URL.startswith("sqlite") else "sqlite:///./forestvigil.db"
    logger.info(f"Initializing SQLite engine at {sqlite_url}")
    engine = create_engine(
        sqlite_url, 
        connect_args={"check_same_thread": False}
    )
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def get_db():
    """
    FastAPI dependency that provides a local database session and handles closure.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
