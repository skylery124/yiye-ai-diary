from __future__ import annotations

import asyncio
import json
import logging
import re
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from .ai_config import ai_config_summary, resolve_ai_config
from .ai_client import AIResult, AIServiceError, NoDiaryMaterialError, generate_diary
from .config import settings
from .memory import memory_stats_for_user
from .models import AiUsage, ChatMessage, Diary, User
from .persona_cards import PERSONA_NOTE_MAX_CHARS, PERSONA_PRESET_LABELS
from .schemas import MAX_PREVIEW_DATA_CHARS
from .time_utils import current_logical_date


logger = logging.getLogger("yiye.diaries")
DIARY_GENERATION_LOCK = asyncio.Lock()
DEFAULT_USER_QUOTA_TOKENS = 100_000

DEFAULT_PERSONA: dict[str, Any] = {
    "name": "一页",
    "preset": "warm",
    "note": "温柔、清醒，会接住情绪，也能一起想办法",
    "directness": 50,
}


class NoChatMessagesError(RuntimeError):
    pass


class ManualDiaryConflictError(RuntimeError):
    pass


class AIQuotaExceededError(RuntimeError):
    pass


ATTACHMENT_PREVIEW_RETENTION_DAYS = 30


def attachment_storage_chars(db: Session, user_id: int) -> int:
    return int(
        db.scalar(
            select(
                func.coalesce(
                    func.sum(func.length(ChatMessage.attachments_json)),
                    0,
                )
            ).where(ChatMessage.user_id == user_id)
        )
        or 0
    )


def prune_expired_attachment_previews(
    db: Session,
    user_id: int,
    *,
    retention_days: int = ATTACHMENT_PREVIEW_RETENTION_DAYS,
) -> int:
    cutoff = datetime.utcnow() - timedelta(days=max(0, retention_days))
    messages = list(
        db.scalars(
            select(ChatMessage).where(
                ChatMessage.user_id == user_id,
                ChatMessage.created_at < cutoff,
                ChatMessage.attachments_json.like("%preview_data%"),
            )
        ).all()
    )
    changed = 0
    for message in messages:
        try:
            parsed = json.loads(message.attachments_json or "[]")
        except json.JSONDecodeError:
            continue
        if not isinstance(parsed, list):
            continue
        message_changed = False
        for item in parsed:
            if not isinstance(item, dict) or not item.get("preview_data"):
                continue
            item.pop("preview_data", None)
            message_changed = True
        if not message_changed:
            continue
        message.attachments_json = json.dumps(
            parsed,
            ensure_ascii=False,
            separators=(",", ":"),
        )
        changed += 1
    if changed:
        db.commit()
    return changed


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


def quota_values(quota_tokens: int, used_tokens: int) -> dict:
    quota = max(0, int(quota_tokens or 0))
    used = max(0, int(used_tokens or 0))
    remaining = max(0, quota - used)
    usage_percent = (
        round(min(100.0, used / quota * 100), 1) if quota > 0 else 100.0
    )
    return {
        "quota_tokens": quota,
        "used_tokens": used,
        "remaining_tokens": remaining,
        "over_quota_tokens": max(0, used - quota),
        "usage_percent": usage_percent,
    }


def used_tokens_for_user(db: Session, user_id: int) -> int:
    return int(
        db.scalar(
            select(func.coalesce(func.sum(AiUsage.total_tokens), 0)).where(
                AiUsage.user_id == user_id,
                AiUsage.success.is_(True),
                AiUsage.billing_source == "server",
            )
        )
        or 0
    )


def quota_snapshot(db: Session, user: User) -> dict:
    quota = getattr(user, "ai_quota_tokens", DEFAULT_USER_QUOTA_TOKENS)
    return quota_values(int(quota or 0), used_tokens_for_user(db, user.id))


def _clamp_score(value: Any, fallback: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = fallback
    return max(0, min(100, number))


def _normalise_persona_note(value: Any) -> str:
    text = str(value or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[^\S\n]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()[:PERSONA_NOTE_MAX_CHARS]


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
        note = _normalise_persona_note(raw.get("note"))
    else:
        note = DEFAULT_PERSONA["note"]

    return {
        "name": name,
        "preset": preset,
        "preset_label": PERSONA_PRESET_LABELS[preset],
        "note": note,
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
        "directness": normalised["directness"],
    }


def message_attachments(message: ChatMessage) -> list[dict[str, Any]]:
    raw = getattr(message, "attachments_json", None)
    if not isinstance(raw, str) or not raw.strip():
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return []
    if not isinstance(parsed, list):
        return []

    attachments: list[dict[str, Any]] = []
    for item in parsed:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "").strip().lower()
        if kind not in {"image", "file"}:
            continue
        name = re.sub(r"\s+", " ", str(item.get("name") or "")).strip()[:80]
        mime_type = str(item.get("mime_type") or "").strip()[:100]
        try:
            size_bytes = max(0, int(item.get("size_bytes") or 0))
        except (TypeError, ValueError):
            size_bytes = 0
        preview = item.get("preview_data")
        if (
            not isinstance(preview, str)
            or not preview.strip()
            or len(preview) > MAX_PREVIEW_DATA_CHARS
            or re.match(
                r"^data:image/(jpeg|png|webp);base64,",
                preview,
                re.IGNORECASE,
            )
            is None
        ):
            preview = None
        excerpt = item.get("text_excerpt")
        if not isinstance(excerpt, str) or not excerpt.strip():
            excerpt = None
        elif len(excerpt) > 20_000:
            excerpt = excerpt[:20_000]

        attachments.append(
            {
                "kind": kind,
                "name": name or "未命名附件",
                "mime_type": mime_type,
                "size_bytes": size_bytes,
                "preview_data": preview if kind == "image" else None,
                "text_excerpt": excerpt if kind == "file" else None,
            }
        )
    return attachments[:3]


def _attachment_chat_note(attachment: dict[str, Any]) -> str:
    name = attachment["name"]
    if attachment["kind"] == "image":
        return (
            f"用户附了照片（文件名：{name}）。"
            "你看不到画面，不能假装看过，也不要猜测或编造照片内容。"
        )
    excerpt = attachment.get("text_excerpt")
    if excerpt:
        return (
            f"用户附了一个文本文件（文件名：{name}），"
            f"以下是文件正文摘录：\n{excerpt}"
        )
    mime_type = attachment.get("mime_type") or "未知类型"
    return (
        f"用户附了一个文件（文件名：{name}，类型：{mime_type}），"
        "没有可读取的文本内容。"
    )


def build_ai_user_content(message: ChatMessage) -> str:
    text = (message.content or "").strip()
    if message.role != "user":
        return text
    notes = [
        _attachment_chat_note(item) for item in message_attachments(message)
    ]
    if not notes:
        return text
    block = "[消息附件]\n" + "\n".join(f"- {note}" for note in notes)
    return f"{text}\n\n{block}" if text else block


def _attachment_diary_material(attachment: dict[str, Any]) -> str:
    name = attachment["name"]
    if attachment["kind"] == "image":
        return (
            f"用户附了一张照片（文件名：{name}），"
            "无法识别画面，不能编造照片内容。"
        )
    excerpt = attachment.get("text_excerpt")
    if excerpt:
        return (
            f"用户附了一个文本文件（文件名：{name}），"
            f"内容摘录：\n{excerpt}"
        )
    return f"用户附了一个文件（文件名：{name}），没有可读取的文本内容。"


def build_diary_material(message: ChatMessage) -> str:
    text = (message.content or "").strip()
    if message.role != "user":
        return ""
    materials = [
        _attachment_diary_material(item)
        for item in message_attachments(message)
    ]
    if not materials:
        return text
    block = "[用户附件]\n" + "\n".join(f"- {item}" for item in materials)
    return f"{text}\n\n{block}" if text else block


def message_to_dict(
    message: ChatMessage, *, include_attachments: bool = True
) -> dict:
    return {
        "id": message.id,
        "role": message.role,
        "content": message.content,
        "date": message.logical_date,
        "created_at": iso_utc(message.created_at),
        "web_sources": message.web_sources or [],
        "attachments": (
            [
                {
                    "kind": item["kind"],
                    "name": item["name"],
                    "mime_type": item["mime_type"],
                    "size_bytes": item["size_bytes"],
                    "preview_data": item["preview_data"],
                }
                for item in message_attachments(message)
            ]
            if include_attachments
            else []
        ),
    }


def diary_to_dict(diary: Diary, message_count: int | None = None) -> dict:
    try:
        tags = json.loads(diary.tags_json or "[]")
    except json.JSONDecodeError:
        tags = []
    try:
        emotion_keywords = json.loads(diary.emotion_keywords_json or "[]")
    except json.JSONDecodeError:
        emotion_keywords = []
    return {
        "id": diary.id,
        "date": diary.logical_date,
        "title": diary.title,
        "content": diary.content,
        "summary": diary.summary,
        "memory_summary": diary.memory_summary,
        "memo": diary.memo,
        "emotion_keywords": (
            emotion_keywords if isinstance(emotion_keywords, list) else []
        ),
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
    billing_source: str = "server",
) -> None:
    usage = result.usage if result else {}
    row = AiUsage(
        user_id=user_id,
        operation=operation,
        model=model,
        billing_source=billing_source if billing_source in {"server", "user"} else "server",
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
            (diary.memory_summary or "").strip(),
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
            record = build_diary_material(message)
            if not record:
                continue
            if len(record) + 1 > remaining and records:
                break
            records.append(record[:remaining - 1])
            remaining -= len(records[-1]) + 1
            last_message_id = message.id
        if not records:
            raise NoChatMessagesError("这一天还没有新的用户记录可以整理")

        ai_config = resolve_ai_config(user)
        if (
            (ai_config is None or ai_config.source == "server")
            and quota_snapshot(db, user)["remaining_tokens"] <= 0
        ):
            raise AIQuotaExceededError("AI 额度已用完，请联系管理员调整额度")

        try:
            generated, result = await generate_diary(
                user.nickname,
                logical_date,
                "\n".join(records),
                ai_config=ai_config,
            )
        except AIServiceError as exc:
            record_usage(
                db,
                user_id=user.id,
                operation="diary_generate",
                model=(
                    ai_config.summary_model
                    if ai_config is not None
                    else settings.ai_summary_model
                ),
                error=str(exc),
                billing_source=(
                    ai_config.source if ai_config is not None else "server"
                ),
            )
            raise

        if existing is None:
            existing = Diary(
                user_id=user.id,
                logical_date=logical_date,
                title=generated["title"],
                content=generated["content"],
                summary=generated["summary"],
                memory_summary=generated.get("memory", ""),
                memo=generated.get("memo", ""),
                emotion_keywords_json=json.dumps(
                    generated.get("emotion_keywords", []), ensure_ascii=False
                ),
                mood=generated["mood"],
                tags_json=json.dumps(generated.get("tags", []), ensure_ascii=False),
                source="ai",
                ai_model=result.model,
                last_message_id=last_message_id,
            )
            db.add(existing)
        else:
            existing.title = generated["title"]
            existing.content = generated["content"]
            existing.summary = generated["summary"]
            existing.memory_summary = generated.get("memory", "")
            existing.memo = generated.get("memo", "")
            existing.emotion_keywords_json = json.dumps(
                generated.get("emotion_keywords", []), ensure_ascii=False
            )
            existing.mood = generated["mood"]
            existing.tags_json = json.dumps(
                generated.get("tags", []), ensure_ascii=False
            )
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
            billing_source=(
                ai_config.source if ai_config is not None else "server"
            ),
        )
        logger.info(
            "generated diary user=%s date=%s tokens=%s",
            user.id,
            logical_date,
            result.usage.get("total_tokens", 0),
        )
        return existing


async def auto_generate_missing_diaries(db: Session) -> int:
    if not settings.auto_generate_diaries:
        return 0

    today = current_logical_date()
    cutoff = today - timedelta(days=max(1, settings.diary_catchup_days))
    users = list(db.scalars(select(User).where(User.is_active.is_(True))).all())
    generated_count = 0

    for user in users:
        try:
            ai_config = resolve_ai_config(user)
        except ValueError as exc:
            logger.warning("auto diary skipped invalid ai config user=%s error=%s", user.id, exc)
            continue
        if ai_config is None:
            continue
        if (
            ai_config.source == "server"
            and quota_snapshot(db, user)["remaining_tokens"] <= 0
        ):
            continue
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
            except AIQuotaExceededError:
                break
            except AIServiceError as exc:
                logger.warning(
                    "auto diary failed user=%s date=%s error=%s",
                    user.id,
                    logical_date,
                    exc,
                )
            await asyncio.sleep(0.8)

    return generated_count


def _recent_month_keys(today: date, count: int = 6) -> list[str]:
    keys: list[str] = []
    month_index = today.year * 12 + today.month - 1
    for offset in range(count - 1, -1, -1):
        value = month_index - offset
        year, zero_based_month = divmod(value, 12)
        keys.append(f"{year:04d}-{zero_based_month + 1:02d}")
    return keys


def _longest_streak(days: set[date]) -> int:
    longest = 0
    current = 0
    previous: date | None = None
    for day in sorted(days):
        if previous is not None and day == previous + timedelta(days=1):
            current += 1
        else:
            current = 1
        longest = max(longest, current)
        previous = day
    return longest


def diary_stats_for_user(db: Session, user_id: int) -> dict[str, Any]:
    today = current_logical_date()
    diaries = list(
        db.scalars(
            select(Diary)
            .where(Diary.user_id == user_id)
            .order_by(Diary.logical_date.desc(), Diary.id.desc())
        ).all()
    )
    month_prefix = today.strftime("%Y-%m")
    parsed_days: set[date] = set()
    month_moods: Counter[str] = Counter()
    emotion_counts: Counter[str] = Counter()
    tag_counts: Counter[str] = Counter()
    month_counts: Counter[str] = Counter()
    recent_month_keys = _recent_month_keys(today)
    recent_month_set = set(recent_month_keys)
    ai_count = 0
    manual_count = 0
    total_chars = 0

    for diary in diaries:
        total_chars += len(diary.content or "")
        if diary.source == "manual":
            manual_count += 1
        else:
            ai_count += 1
        try:
            parsed_day = date.fromisoformat(diary.logical_date)
        except (TypeError, ValueError):
            parsed_day = None
        if parsed_day is not None:
            parsed_days.add(parsed_day)
            month_key = parsed_day.strftime("%Y-%m")
            if month_key in recent_month_set:
                month_counts[month_key] += 1
        if diary.logical_date.startswith(month_prefix):
            month_moods[str(diary.mood or "平静")] += 1

        try:
            emotions = json.loads(diary.emotion_keywords_json or "[]")
        except json.JSONDecodeError:
            emotions = []
        if isinstance(emotions, list):
            for emotion in emotions[:2]:
                word = str(emotion or "").strip()[:20]
                if word:
                    emotion_counts[word] += 1

        try:
            tags = json.loads(diary.tags_json or "[]")
        except json.JSONDecodeError:
            tags = []
        if isinstance(tags, list):
            for tag in tags[:4]:
                value = str(tag or "").strip()[:20]
                if value:
                    tag_counts[value] += 1

    cursor = today if today in parsed_days else today - timedelta(days=1)
    current_streak = 0
    while cursor in parsed_days:
        current_streak += 1
        cursor -= timedelta(days=1)

    month_days = {
        day for day in parsed_days if day.strftime("%Y-%m") == month_prefix
    }
    return {
        "total": len(diaries),
        "this_month": month_counts.get(month_prefix, 0),
        "month": month_prefix,
        "month_days": len(month_days),
        "ai_count": ai_count,
        "manual_count": manual_count,
        "active_days": len(parsed_days),
        "current_streak": current_streak,
        "longest_streak": _longest_streak(parsed_days),
        "total_chars": total_chars,
        "month_moods": [
            {"mood": mood, "count": count}
            for mood, count in sorted(
                month_moods.items(), key=lambda item: (-item[1], item[0])
            )
        ],
        "top_emotions": [
            {"word": word, "count": count}
            for word, count in emotion_counts.most_common(6)
        ],
        "top_tags": [
            {"tag": tag, "count": count}
            for tag, count in tag_counts.most_common(6)
        ],
        "recent_months": [
            {"month": month_key, "count": month_counts[month_key]}
            for month_key in recent_month_keys
        ],
    }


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
                AiUsage.billing_source == "server",
            )
        )
        or 0
    )
    memory = memory_stats_for_user(db, user.id)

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
        "quota": quota_values(user.ai_quota_tokens, total_tokens),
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
            **memory,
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
            **ai_config_summary(user),
        },
    }
