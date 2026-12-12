import os


os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://almanac:test-password@localhost:5432/almanac",
)
os.environ.setdefault("JWT_SECRET", "stage-one-test-secret-that-is-at-least-32-bytes")
