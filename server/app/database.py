from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings

logger = logging.getLogger("yiye.database")


class Base(DeclarativeBase):
    pass


def _prepare_sqlite_path() -> None:
    if not settings.database_url.startswith("sqlite:///"):
        return

    raw_path = settings.database_url.removeprefix("sqlite:///")
    if raw_path in {"", ":memory:"}:
        return

    db_path = Path(raw_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)


_prepare_sqlite_path()

connect_args = {}
if settings.database_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False, "timeout": 30}

engine = create_engine(
    settings.database_url,
    connect_args=connect_args,
    pool_pre_ping=True,
)

if settings.database_url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def run_schema_migrations() -> None:
    if not settings.database_url.startswith("sqlite"):
        return

    additions = {
        "users": {
            "persona_json": "TEXT NOT NULL DEFAULT '{}'",
            "ai_quota_tokens": "INTEGER NOT NULL DEFAULT 100000",
            "ai_provider": "VARCHAR(32) NOT NULL DEFAULT ''",
            "ai_base_url": "VARCHAR(500) NOT NULL DEFAULT ''",
            "ai_api_key_encrypted": "TEXT NOT NULL DEFAULT ''",
            "ai_chat_model": "VARCHAR(120) NOT NULL DEFAULT ''",
            "ai_summary_model": "VARCHAR(120) NOT NULL DEFAULT ''",
            "ai_last_test_at": "DATETIME",
            "ai_last_test_ok": "BOOLEAN",
            "ai_last_test_message": "VARCHAR(300) NOT NULL DEFAULT ''",
            "ai_config_updated_at": "DATETIME",
        },
        "chat_messages": {
            "attachments_json": "TEXT NOT NULL DEFAULT '[]'",
            "web_sources": "JSON NOT NULL DEFAULT '[]'",
        },
        "diary_entries": {
            "memo": "TEXT NOT NULL DEFAULT ''",
            "emotion_keywords_json": "TEXT NOT NULL DEFAULT '[]'",
        },
        "ai_usage": {
            "billing_source": "VARCHAR(16) NOT NULL DEFAULT 'server'",
        },
    }

    with engine.begin() as connection:
        inspector = inspect(connection)
        existing_tables = set(inspector.get_table_names())
        for table_name, columns in additions.items():
            if table_name not in existing_tables:
                continue
            existing_columns = {
                column["name"] for column in inspector.get_columns(table_name)
            }
            for column_name, definition in columns.items():
                if column_name in existing_columns:
                    continue
                connection.execute(
                    text(
                        f"ALTER TABLE {table_name} "
                        f"ADD COLUMN {column_name} {definition}"
                    )
                )
                logger.info(
                    "schema migration added %s.%s", table_name, column_name
                )

        if {"diaries", "diary_entries"} <= existing_tables and connection.exec_driver_sql(
            "PRAGMA user_version"
        ).scalar_one() < 1:
            legacy_columns = {column["name"] for column in inspector.get_columns("diaries")}
            memory = "memory_summary" if "memory_summary" in legacy_columns else "''"
            result = connection.exec_driver_sql(
                "INSERT INTO diary_entries (id, user_id, logical_date, title, content, summary, "
                "memory_summary, memo, emotion_keywords_json, mood, tags_json, source, "
                "ai_model, created_at, updated_at) "
                "SELECT id, user_id, logical_date, title, content, summary, "
                f"{memory}, '', '[]', mood, tags_json, source, ai_model, created_at, "
                "updated_at FROM diaries"
            )
            connection.exec_driver_sql("PRAGMA user_version = 1")
            logger.info("schema migration copied %s legacy diaries", result.rowcount)
