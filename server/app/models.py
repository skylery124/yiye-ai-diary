from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(512), nullable=False)
    nickname: Mapped[str] = mapped_column(String(40), nullable=False)
    persona_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    ai_provider: Mapped[str] = mapped_column(
        String(32), nullable=False, default="", server_default=""
    )
    ai_base_url: Mapped[str] = mapped_column(
        String(500), nullable=False, default="", server_default=""
    )
    ai_api_key_encrypted: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    ai_chat_model: Mapped[str] = mapped_column(
        String(120), nullable=False, default="", server_default=""
    )
    ai_summary_model: Mapped[str] = mapped_column(
        String(120), nullable=False, default="", server_default=""
    )
    ai_last_test_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ai_last_test_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    ai_last_test_message: Mapped[str] = mapped_column(
        String(300), nullable=False, default="", server_default=""
    )
    ai_config_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime, nullable=True
    )
    ai_quota_tokens: Mapped[int] = mapped_column(
        Integer, nullable=False, default=100_000
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    diaries: Mapped[list[Diary]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    messages: Mapped[list[ChatMessage]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    memory_book: Mapped[MemoryBook | None] = relationship(
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    logical_date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    attachments_json: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="[]",
        server_default="[]",
    )
    web_sources: Mapped[list[dict[str, str]]] = mapped_column(
        JSON, nullable=False, default=list, server_default="[]"
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)

    user: Mapped[User] = relationship(back_populates="messages")

    __table_args__ = (
        Index("ix_chat_user_date_created", "user_id", "logical_date", "created_at"),
    )


class Diary(Base):
    __tablename__ = "diary_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    logical_date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    memory_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    memo: Mapped[str] = mapped_column(Text, nullable=False, default="")
    emotion_keywords_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="[]"
    )
    mood: Mapped[str] = mapped_column(String(20), nullable=False, default="平静")
    tags_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="ai")
    ai_model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    last_message_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=utcnow, onupdate=utcnow
    )

    user: Mapped[User] = relationship(back_populates="diaries")

    __table_args__ = (
        Index("ix_diary_entry_user_date", "user_id", "logical_date"),
        {"sqlite_autoincrement": True},
    )


class AiUsage(Base):
    __tablename__ = "ai_usage"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    operation: Mapped[str] = mapped_column(String(32), nullable=False)
    model: Mapped[str] = mapped_column(String(120), nullable=False)
    billing_source: Mapped[str] = mapped_column(
        String(16), nullable=False, default="server", server_default="server"
    )
    prompt_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    success: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)

    __table_args__ = (Index("ix_ai_usage_created", "created_at"),)


class MemoryBook(Base):
    __tablename__ = "memory_books"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    content_json: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="{}",
        server_default="{}",
    )
    char_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    source_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_diary_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    last_message_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_update_date: Mapped[str | None] = mapped_column(String(10), nullable=True)
    last_compacted_at: Mapped[datetime | None] = mapped_column(
        DateTime, nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
    )

    user: Mapped[User] = relationship(back_populates="memory_book")
