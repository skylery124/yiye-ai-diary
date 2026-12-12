from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from .ai_client import AIResult, AIServiceError, NoDiaryMaterialError, generate_diary
from .config import settings
from .models import AiUsage, ChatMessage, Diary, User
from .time_utils import current_logical_date


logger = logging.getLogger("yiye.diaries")
DIARY_GENERATION_LOCK = asyncio.Lock()

DEFAULT_PERSONA: dict[str, Any] = {
    "name": "一页",
    "preset": "warm",
    "note": "温柔、清醒、会主动追问细节，不机械安慰",
    "humor": 30,
    "curiosity": 70,
    "directness": 50,
}

PERSONA_PRESET_LABELS = {
    "warm": "温柔陪伴",
    "clear": "清醒知心",
    "light": "轻快朋友",
    "quiet": "沉静诗人",
    "custom": "自定义",
}


class NoChatMessagesError(RuntimeError):
    pass


class ManualDiaryConflictError(RuntimeError):
    pass


def iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    else:
        value = value.astimezone(timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


def user_to_dict(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "nickname": user.nickname,
        "created_at": iso_utc(user.created_at),
        "last_login_at": iso_utc(user.last_login_at),
    }


def _clamp_score(value: Any, fallback: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = fallback
    return max(0, min(100, number))


def normalise_persona(raw: Any) -> dict[str, Any]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw or "{}")
        except json.JSONDecodeError:
            raw = {}
    if not isinstance(raw, dict):
        raw = {}

    preset = str(raw.get("preset") or DEFAULT_PERSONA["preset"]).strip().lower()
    if preset not in PERSONA_PRESET_LABELS:
        preset = DEFAULT_PERSONA["preset"]
    name = str(raw.get("name") or DEFAULT_PERSONA["name"]).strip()[:12]
    if not name:
        name = DEFAULT_PERSONA["name"]
    if "note" in raw:
        note = re.sub(r"\s+", " ", str(raw.get("note") or "")).strip()[:200]
    else:
        note = DEFAULT_PERSONA["note"]

    return {
        "name": name,
        "preset": preset,
        "preset_label": PERSONA_PRESET_LABELS[preset],
        "note": note,
        "humor": _clamp_score(raw.get("humor"), DEFAULT_PERSONA["humor"]),
        "curiosity": _clamp_score(
            raw.get("curiosity"), DEFAULT_PERSONA["curiosity"]
        ),
        "directness": _clamp_score(
            raw.get("directness"), DEFAULT_PERSONA["directness"]
        ),
    }


def persona_for_user(user: User) -> dict[str, Any]:
    return normalise_persona(getattr(user, "persona_json", "{}"))


def persona_storage_dict(persona: dict[str, Any]) -> dict[str, Any]:
    normalised = normalise_persona(persona)
    return {
        "name": normalised["name"],
        "preset": normalised["preset"],
        "note": normalised["note"],
        "humor": normalised["humor"],
        "curiosity": normalised["curiosity"],
        "directness": normalised["directness"],
    }


def message_to_dict(message: ChatMessage) -> dict:
    return {
        "id": message.id,
        "role": message.role,
        "content": message.content,
        "date": message.logical_date,
        "created_at": iso_utc(message.created_at),
    }


def diary_to_dict(diary: Diary, message_count: int | None = None) -> dict:
    try:
        tags = json.loads(diary.tags_json or "[]")
    except json.JSONDecodeError:
        tags = []
    return {
        "id": diary.id,
        "date": diary.logical_date,
        "title": diary.title,
        "content": diary.content,
        "summary": diary.summary,
        "memory_summary": diary.memory_summary,
        "mood": diary.mood,
        "tags": tags if isinstance(tags, list) else [],
        "source": diary.source,
        "ai_model": diary.ai_model,
        "message_count": message_count,
        "created_at": iso_utc(diary.created_at),
        "updated_at": iso_utc(diary.updated_at),
    }


def record_usage(
    db: Session,
    *,
    user_id: int | None,
    operation: str,
    model: str,
    result: AIResult | None = None,
    error: str | None = None,
) -> None:
    usage = result.usage if result else {}
    row = AiUsage(
        user_id=user_id,
        operation=operation,
        model=model,
        prompt_tokens=int(usage.get("prompt_tokens") or 0),
        completion_tokens=int(usage.get("completion_tokens") or 0),
        total_tokens=int(usage.get("total_tokens") or 0),
        success=error is None,
        error=(error or "")[:1000] or None,
    )
    db.add(row)
    db.commit()


def count_messages_for_day(db: Session, user_id: int, logical_date: str) -> int:
    return int(
        db.scalar(
            select(func.count(ChatMessage.id)).where(
                ChatMessage.user_id == user_id,
                ChatMessage.logical_date == logical_date,
            )
        )
        or 0
    )


def build_memory_context(
    db: Session,
    user_id: int,
    *,
    exclude_date: str | None = None,
    max_chars: int = 900,
    limit: int = 21,
) -> str:
    diaries = list(
        db.scalars(
            select(Diary)
            .where(Diary.user_id == user_id)
            .order_by(Diary.logical_date.desc(), Diary.id.desc())
            .limit(limit)
        ).all()
    )

    lines: list[str] = []
    used = 0
    for diary in diaries:
        if exclude_date and diary.logical_date == exclude_date:
            continue
        memory = re.sub(
            r"\s+",
            " ",
            (diary.memory_summary or diary.summary or "").strip(),
        )
        if not memory:
            continue
        line = f"- {diary.logical_date}（{diary.mood}）：{memory[:220]}"
        remaining = max_chars - used
        if remaining <= 24:
            break
        if len(line) > remaining:
            line = line[: remaining - 1] + "…"
        lines.append(line)
        used += len(line) + 1

    return "\n".join(lines)


async def generate_diary_for_day(
    db: Session,
    user: User,
    logical_date: str,
    *,
    append: bool = False,
    automatic: bool = False,
) -> Diary:
    async with DIARY_GENERATION_LOCK:
        day_scope = (Diary.user_id == user.id, Diary.logical_date == logical_date)
        existing_entries = db.scalars(
            select(Diary).where(*day_scope).order_by(Diary.id.desc()).limit(2)
        ).all()
        existing = existing_entries[0] if existing_entries and not append else None
        if existing and (len(existing_entries) > 1 or existing.source == "manual"):
            raise ManualDiaryConflictError("请使用新版应用管理这一天的日记")
        if automatic and db.scalar(select(Diary.id).where(*day_scope, Diary.source == "ai").limit(1)):
            raise NoChatMessagesError("这一天已有 AI 日记")
        cursor = (
            db.scalar(select(func.max(Diary.last_message_id)).where(*day_scope, Diary.source == "ai"))
            if append else None
        )
        messages = db.scalars(
            select(ChatMessage)
            .where(
                ChatMessage.user_id == user.id,
                ChatMessage.logical_date == logical_date,
                ChatMessage.role == "user",
                ChatMessage.id > (cursor or 0),
            )
            .order_by(ChatMessage.id.asc())
        )
        records = []
        remaining = 24_000
        last_message_id = None
        for message in messages:
            record = message.content.strip()
            if not record:
                continue
            if len(record) + 1 > remaining and records:
                break
            records.append(record[:remaining - 1])
            remaining -= len(records[-1]) + 1
            last_message_id = message.id
        if not records:
            raise NoChatMessagesError("这一天还没有新的用户记录可以整理")

        try:
            generated, result = await generate_diary(
                user.nickname,
                logical_date,
                "\n".join(records),
            )
        except AIServiceError as exc:
            record_usage(
                db,
                user_id=user.id,
                operation="diary_generate",
                model=settings.ai_summary_model,
                error=str(exc),
            )
            raise

        if existing is None:
            existing = Diary(
                user_id=user.id,
                logical_date=logical_date,
                title=generated["title"],
                content=generated["content"],
                summary=generated["summary"],
                memory_summary=generated["memory"],
                mood=generated["mood"],
                tags_json=json.dumps(generated["tags"], ensure_ascii=False),
                source="ai",
                ai_model=result.model,
                last_message_id=last_message_id,
            )
            db.add(existing)
        else:
            existing.title = generated["title"]
            existing.content = generated["content"]
            existing.summary = generated["summary"]
            existing.memory_summary = generated["memory"]
            existing.mood = generated["mood"]
            existing.tags_json = json.dumps(generated["tags"], ensure_ascii=False)
            existing.source = "ai"
            existing.ai_model = result.model
            existing.last_message_id = last_message_id
            existing.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)

        db.commit()
        db.refresh(existing)
        record_usage(
            db,
            user_id=user.id,
            operation="diary_generate",
            model=result.model,
            result=result,
        )
        logger.info(
            "generated diary user=%s date=%s tokens=%s",
            user.id,
            logical_date,
            result.usage.get("total_tokens", 0),
        )
        return existing


async def auto_generate_missing_diaries(db: Session) -> int:
    if not settings.auto_generate_diaries or not settings.ai_key_configured:
        return 0

    today = current_logical_date()
    cutoff = today - timedelta(days=max(1, settings.diary_catchup_days))
    users = list(db.scalars(select(User).where(User.is_active.is_(True))).all())
    generated_count = 0

    for user in users:
        date_rows = db.scalars(
            select(distinct(ChatMessage.logical_date))
            .where(
                ChatMessage.user_id == user.id,
                ChatMessage.role == "user",
                ChatMessage.logical_date < today.isoformat(),
                ChatMessage.logical_date >= cutoff.isoformat(),
            )
            .order_by(ChatMessage.logical_date.asc())
        ).all()
        if not date_rows:
            continue

        diary_dates = set(
            db.scalars(
                select(Diary.logical_date).where(
                    Diary.user_id == user.id,
                    Diary.source == "ai",
                    Diary.logical_date.in_(date_rows),
                )
            ).all()
        )

        for logical_date in date_rows:
            if logical_date in diary_dates:
                continue
            try:
                await generate_diary_for_day(db, user, logical_date, append=True, automatic=True)
                generated_count += 1
            except (NoChatMessagesError, NoDiaryMaterialError):
                continue
            except AIServiceError as exc:
                logger.warning(
                    "auto diary failed user=%s date=%s error=%s",
                    user.id,
                    logical_date,
                    exc,
                )
            await asyncio.sleep(0.8)

    return generated_count


def get_profile(db: Session, user: User) -> dict:
    today = current_logical_date()
    diary_count = int(
        db.scalar(select(func.count(Diary.id)).where(Diary.user_id == user.id)) or 0
    )
    message_count = int(
        db.scalar(
            select(func.count(ChatMessage.id)).where(ChatMessage.user_id == user.id)
        )
        or 0
    )
    total_chars = int(
        db.scalar(
            select(func.coalesce(func.sum(func.length(Diary.content)), 0)).where(
                Diary.user_id == user.id
            )
        )
        or 0
    )
    total_tokens = int(
        db.scalar(
            select(func.coalesce(func.sum(AiUsage.total_tokens), 0)).where(
                AiUsage.user_id == user.id,
                AiUsage.success.is_(True),
            )
        )
        or 0
    )
    memory_days = int(
        db.scalar(
            select(func.count(distinct(Diary.logical_date))).where(
                Diary.user_id == user.id,
                (
                    (Diary.memory_summary != "")
                    | (Diary.summary != "")
                ),
            )
        )
        or 0
    )
    memory_chars = int(
        db.scalar(
            select(
                func.coalesce(
                    func.sum(
                        func.length(
                            func.coalesce(
                                func.nullif(Diary.memory_summary, ""),
                                Diary.summary,
                            )
                        )
                    ),
                    0,
                )
            ).where(Diary.user_id == user.id)
        )
        or 0
    )

    diary_days = set(
        db.scalars(select(Diary.logical_date).where(Diary.user_id == user.id)).all()
    )
    chat_days = set(
        db.scalars(
            select(distinct(ChatMessage.logical_date)).where(
                ChatMessage.user_id == user.id
            )
        ).all()
    )
    active_days = diary_days | chat_days

    cursor = today if today.isoformat() in active_days else today - timedelta(days=1)
    streak = 0
    while cursor.isoformat() in active_days:
        streak += 1
        cursor -= timedelta(days=1)

    week_start = today - timedelta(days=6)
    recent_messages = dict(
        db.execute(
            select(ChatMessage.logical_date, func.count(ChatMessage.id))
            .where(
                ChatMessage.user_id == user.id,
                ChatMessage.logical_date >= week_start.isoformat(),
                ChatMessage.logical_date <= today.isoformat(),
            )
            .group_by(ChatMessage.logical_date)
        ).all()
    )
    recent_diaries = {
        item.logical_date: item
        for item in db.scalars(
            select(Diary).where(
                Diary.user_id == user.id,
                Diary.logical_date >= week_start.isoformat(),
                Diary.logical_date <= today.isoformat(),
            )
        ).all()
    }

    activity = []
    for offset in range(7):
        day = week_start + timedelta(days=offset)
        key = day.isoformat()
        diary = recent_diaries.get(key)
        activity.append(
            {
                "date": key,
                "messages": int(recent_messages.get(key) or 0),
                "has_diary": diary is not None,
                "mood": diary.mood if diary else None,
            }
        )

    latest_diary = db.scalar(
        select(Diary)
        .where(Diary.user_id == user.id)
        .order_by(Diary.logical_date.desc(), Diary.id.desc())
        .limit(1)
    )

    return {
        "user": user_to_dict(user),
        "persona": persona_for_user(user),
        "stats": {
            "diary_count": diary_count,
            "message_count": message_count,
            "total_chars": total_chars,
            "active_days": len(active_days),
            "chat_day_count": len(chat_days),
            "streak_days": streak,
            "total_tokens": total_tokens,
        },
        "memory": {
            "days": memory_days,
            "chars": memory_chars,
        },
        "week_activity": activity,
        "latest_diary": (
            {
                "date": latest_diary.logical_date,
                "title": latest_diary.title,
                "summary": latest_diary.summary,
                "mood": latest_diary.mood,
            }
            if latest_diary
            else None
        ),
        "ai": {
            "configured": settings.ai_key_configured,
            "provider": "DeepSeek",
            "model": settings.ai_chat_model,
        },
    }
