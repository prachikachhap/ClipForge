from sqlalchemy import JSON
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


# Portable JSONB type: uses PostgreSQL JSONB in production and JSON on SQLite for unit tests
JSONBType = JSON().with_variant(JSONB, "postgresql")
