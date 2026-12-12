from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .ai_config import resolve_ai_config
from .ai_client import AIServiceError, curate_memory_book
from .config import settings
from .models import AiUsage, ChatMessage, Diary, MemoryBook, User, utcnow
from .time_utils import current_logical_date

logger = logging.getLogger("yiye.memory")


MEMORY_BOOK_MAX_CHARS = 2000
MEMORY_CONTEXT_MAX_CHARS = 1600
MEMORY_BOOK_PROMPT_CHARS = 980
MEMORY_RECENT_DIARY_CHARS = 430
MEMORY_RELATED_CHARS = 260
MEMORY_SUMMARY_MAX_CHARS = 240
MEMORY_RECENT_LIMIT = 7
MEMORY_RECENT_NOTE_CHARS = 60
MEMORY_CHAT_MIN_MESSAGES = 10
MEMORY_CHAT_MIN_MESSAGES_FIRST = 6

SECTION_SPECS: dict[str, tuple[str, int, int]] = {
    "facts": ("重要事实", 6, 44),
    "habits": ("习惯与节奏", 6, 44),
    "preferences": ("喜欢与不喜欢", 8, 44),
    "people": ("重要的人", 5, 36),
    "projects": ("正在做的事", 5, 52),
    "emotional": ("情绪与照顾方式", 5, 44),
    "boundaries": ("边界与雷点", 5, 44),
}

SECTION_ALIASES: dict[str, tuple[str, ...]] = {
    "summary": ("summary", "about", "overview", "profile_summary"),
    "facts": ("facts", "profile", "basic_facts"),
    "habits": ("habits", "routines", "routine"),
    "preferences": ("preferences", "likes", "hobbies", "interests"),
    "people": ("people", "relationships", "important_people"),
    "projects": ("projects", "ongoing", "current_projects", "goals"),
    "emotional": (
        "emotional",
        "emotional_patterns",
        "coping",
        "comfort",
    ),
    "boundaries": ("boundaries", "triggers", "avoid", "dislikes"),
    "recent": ("recent", "timeline", "recent_events", "days"),
}

QUERY_STOPWORDS = {
    "今天",
    "昨天",
    "明天",
    "最近",
    "现在",
    "然后",
    "就是",
    "还是",
    "这个",
    "那个",
    "怎么",
    "什么",
    "为什么",
    "可以",
    "一下",
    "有点",
    "真的",
    "感觉",
    "觉得",
    "自己",
    "我们",
    "你们",
    "他们",
    "因为",
    "所以",
    "但是",
    "如果",
    "已经",
}


class MemoryQuotaExceededError(RuntimeError):
    pass


class MemoryMaterialError(RuntimeError):
    pass


_memory_refresh_jobs: set[int] = set()
_memory_locks: dict[int, asyncio.Lock] = {}
_memory_lock_loop: asyncio.AbstractEventLoop | None = None

_SENSITIVE_PATTERNS = (
    (
        re.compile(r"sk-[A-Za-z0-9_-]{8,}"),
        "[已隐藏密钥]",
    ),
    (
        re.compile(
            r"(?i)\b(api[ _-]?key|access[ _-]?token|password|passwd|token)\b"
            r"\s*[:：=]\s*[^\s，。；;]+"
        ),
        r"\1：[已隐藏]",
    ),
    (
        re.compile(r"(?:密码|密钥|口令|验证码)\s*[:：=]\s*[^\s，。；;]+"),
        "[已隐藏敏感信息]",
    ),
    (
        re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)"),
        "[已隐藏证件号]",
    ),
    (
        re.compile(r"(?<!\d)\d{16,19}(?!\d)"),
        "[已隐藏卡号]",
    ),
    (
        re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)"),
        "[已隐藏号码]",
    ),
)


def _redact_sensitive(text: str) -> str:
    result = text
    for pattern, replacement in _SENSITIVE_PATTERNS:
        result = pattern.sub(replacement, result)
    return result


def empty_memory_book() -> dict[str, Any]:
    return {
        "summary": "",
        "facts": [],
        "habits": [],
        "preferences": [],
        "people": [],
        "projects": [],
        "emotional": [],
        "boundaries": [],
        "recent": [],
    }


def _normalise_text(value: Any, limit: int) -> str:
    text = str(value or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[^\S\n]+", " ", text)
    text = re.sub(r"\n{2,}", "；", text)
    text = text.strip(" \t\r\n-•·；;，,、")
    text = _redact_sensitive(text)
    if len(text) > limit:
        text = text[: max(0, limit - 1)].rstrip("，,。.!！？?；;、… ") + "…"
    return text


def _clean_item_list(value: Any, limit: int, item_chars: int) -> list[str]:
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, str):
        value = re.split(r"[\n；;]+", value)
    if not isinstance(value, (list, tuple)):
        return []

    items: list[str] = []
    seen: set[str] = set()
    for raw in value:
        if isinstance(raw, dict):
            raw = raw.get("note") or raw.get("text") or raw.get("value")
        item = _normalise_text(raw, item_chars)
        item = re.sub(r"^(?:\d+[.)、]\s*|[-•·]\s*)", "", item)
        if not item:
            continue
        key = re.sub(r"\s+", "", item).lower()
        if key in seen:
            continue
        seen.add(key)
        items.append(item)
        if len(items) >= limit:
            break
    return items


def _clean_recent(value: Any, limit: int) -> list[dict[str, str]]:
    if isinstance(value, dict):
        value = [
            {"date": key, "note": item}
            for key, item in value.items()
        ]
    if isinstance(value, str):
        value = re.split(r"[\n；;]+", value)
    if not isinstance(value, (list, tuple)):
        return []

    by_date: dict[str, str] = {}
    for raw in value:
        if isinstance(raw, dict):
            raw_date = raw.get("date") or raw.get("day") or ""
            note = raw.get("note") or raw.get("text") or raw.get("value")
        else:
            text = str(raw or "").strip()
            match = re.match(r"^(\d{4}-\d{2}-\d{2})\s*[:：|]?\s*(.*)$", text)
            raw_date = match.group(1) if match else ""
            note = match.group(2) if match else text
        cleaned_date = _normalise_recent_date(raw_date)
        note_text = _normalise_text(note, MEMORY_RECENT_NOTE_CHARS)
        if not cleaned_date or not note_text:
            continue
        by_date[cleaned_date] = note_text

    items = [
        {"date": key, "note": by_date[key]}
        for key in sorted(by_date)
    ]
    return items[-limit:]


def _merge_memory_book_result(raw: Any, current: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return raw
    merged = dict(raw)
    for key in ("summary", *SECTION_SPECS.keys(), "recent"):
        if any(alias in raw for alias in SECTION_ALIASES[key]):
            continue
        merged[key] = current.get(key)
    return merged


def _normalise_recent_date(value: Any) -> str:
    text = str(value or "").strip()
    match = re.match(r"^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})", text)
    if not match:
        return ""
    try:
        return date(
            int(match.group(1)),
            int(match.group(2)),
            int(match.group(3)),
        ).isoformat()
    except ValueError:
        return ""


def _pick_alias(raw: dict[str, Any], key: str) -> Any:
    for alias in SECTION_ALIASES[key]:
        if alias in raw and raw[alias] not in (None, "", [], {}):
            return raw[alias]
    return None


def normalise_memory_book(raw: Any) -> dict[str, Any]:
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw) if raw.strip() else {}
        except json.JSONDecodeError:
            parsed = {}
    else:
        parsed = raw
    if not isinstance(parsed, dict):
        parsed = {}

    book = empty_memory_book()
    summary_value = _pick_alias(parsed, "summary")
    book["summary"] = _normalise_text(summary_value, MEMORY_SUMMARY_MAX_CHARS)

    for key, (_label, item_limit, item_chars) in SECTION_SPECS.items():
        value = _pick_alias(parsed, key)
        if key == "preferences" and isinstance(parsed, dict):
            likes = parsed.get("likes")
            hobbies = parsed.get("hobbies")
            if likes or hobbies:
                combined: list[Any] = []
                if isinstance(likes, (list, tuple, str)):
                    combined.extend(
                        likes if isinstance(likes, (list, tuple)) else [likes]
                    )
                if isinstance(hobbies, (list, tuple, str)):
                    combined.extend(
                        hobbies if isinstance(hobbies, (list, tuple)) else [hobbies]
                    )
                value = combined
        book[key] = _clean_item_list(value, item_limit, item_chars)

    if isinstance(parsed, dict):
        dislikes = parsed.get("dislikes")
        if dislikes:
            dislike_items = _clean_item_list(dislikes, 4, 44)
            book["preferences"] = list(
                dict.fromkeys(
                    book["preferences"]
                    + [f"不喜欢：{item}" for item in dislike_items]
                )
            )[: SECTION_SPECS["preferences"][1]]

    book["recent"] = _clean_recent(_pick_alias(parsed, "recent"), MEMORY_RECENT_LIMIT)
    return _enforce_memory_budget(book)


def memory_book_to_text(
    book: dict[str, Any],
    *,
    max_chars: int = MEMORY_BOOK_MAX_CHARS,
) -> str:
    normalised = book if isinstance(book, dict) else {}
    lines: list[str] = []

    def add_line(label: str, items: list[str]) -> None:
        if not items:
            return
        line = f"{label}：" + "；".join(items)
        current = "\n".join(lines)
        remaining = max_chars - len(current) - (1 if current else 0)
        if remaining <= len(label) + 2:
            return
        if len(line) > remaining:
            line = line[: max(0, remaining - 1)].rstrip("，,。.!！？?；;、… ") + "…"
        lines.append(line)

    summary = _normalise_text(
        normalised.get("summary"),
        MEMORY_SUMMARY_MAX_CHARS,
    )
    if summary:
        add_line("关于你", [summary])
    add_line("重要事实", list(normalised.get("facts") or []))
    add_line("边界与雷点", list(normalised.get("boundaries") or []))
    add_line("习惯与节奏", list(normalised.get("habits") or []))
    add_line("喜欢与不喜欢", list(normalised.get("preferences") or []))
    add_line("情绪与照顾方式", list(normalised.get("emotional") or []))
    add_line("重要的人", list(normalised.get("people") or []))
    add_line("正在做的事", list(normalised.get("projects") or []))

    recent = normalised.get("recent") or []
    recent_items = [
        f"{str(item.get('date', ''))[5:]} {item.get('note', '')}"
        for item in recent
        if isinstance(item, dict) and item.get("date") and item.get("note")
    ]
    add_line("最近记得", recent_items)
    return "\n".join(lines)[:max_chars].strip()


def _enforce_memory_budget(book: dict[str, Any]) -> dict[str, Any]:
    book = {
        **book,
        "facts": list(book.get("facts") or []),
        "habits": list(book.get("habits") or []),
        "preferences": list(book.get("preferences") or []),
        "people": list(book.get("people") or []),
        "projects": list(book.get("projects") or []),
        "emotional": list(book.get("emotional") or []),
        "boundaries": list(book.get("boundaries") or []),
        "recent": list(book.get("recent") or []),
    }
    while len(memory_book_to_text(book, max_chars=10_000)) > MEMORY_BOOK_MAX_CHARS:
        if book["recent"]:
            book["recent"].pop(0)
            continue
        for key in (
            "projects",
            "people",
            "emotional",
            "preferences",
            "habits",
            "facts",
        ):
            if book[key]:
                book[key].pop()
                break
        else:
            summary = str(book.get("summary") or "")
            if len(summary) > 80:
                book["summary"] = summary[:80].rstrip() + "…"
            else:
                break
    return book


def memory_book_has_content(book: dict[str, Any]) -> bool:
    return bool(
        str(book.get("summary") or "").strip()
        or book.get("recent")
        or any(book.get(key) for key, *_rest in SECTION_SPECS.items())
    )


def get_memory_book(
    db: Session,
    user_id: int,
    *,
    create: bool = False,
) -> MemoryBook | None:
    row = db.scalar(select(MemoryBook).where(MemoryBook.user_id == user_id))
    if row is None and create:
        row = MemoryBook(user_id=user_id, content_json="{}")
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def clear_memory_book(db: Session, user_id: int) -> MemoryBook:
    row = get_memory_book(db, user_id, create=True)
    if row is None:
        raise RuntimeError("无法创建记忆本")
    row.content_json = "{}"
    row.char_count = 0
    row.source_days = 0
    row.version = 0
    row.last_message_id = db.scalar(
        select(func.max(ChatMessage.id)).where(ChatMessage.user_id == user_id)
    )
    row.last_diary_date = db.scalar(
        select(func.max(Diary.logical_date)).where(Diary.user_id == user_id)
    )
    row.last_update_date = None
    row.last_compacted_at = utcnow()
    db.commit()
    db.refresh(row)
    return row


def _book_from_row(row: MemoryBook | None) -> dict[str, Any]:
    if row is None:
        return empty_memory_book()
    return normalise_memory_book(row.content_json)


def memory_book_api_dict(
    row: MemoryBook | None,
    *,
    diary_days: int = 0,
) -> dict[str, Any]:
    book = _book_from_row(row)
    return {
        **book,
        "char_count": len(memory_book_to_text(book, max_chars=10_000)),
        "source_days": int(row.source_days or 0) if row else 0,
        "diary_days": int(diary_days),
        "version": int(row.version or 0) if row else 0,
        "last_update_date": row.last_update_date if row else None,
        "updated_at": _iso_utc(row.updated_at) if row else None,
        "has_content": memory_book_has_content(book),
    }


def memory_stats_for_user(db: Session, user_id: int) -> dict[str, Any]:
    row = get_memory_book(db, user_id)
    book = _book_from_row(row)
    diary_days = int(
        db.scalar(
            select(func.count(func.distinct(Diary.logical_date))).where(
                Diary.user_id == user_id
            )
        )
        or 0
    )
    return {
        "days": diary_days,
        "chars": len(memory_book_to_text(book, max_chars=10_000)),
        "book_chars": len(memory_book_to_text(book, max_chars=10_000)),
        "book_source_days": int(row.source_days or 0) if row else 0,
        "book_updated_at": _iso_utc(row.updated_at) if row else None,
        "has_book": bool(row and memory_book_has_content(book)),
    }


def _query_terms(text: str) -> set[str]:
    terms: set[str] = set()
    for chunk in re.findall(r"[\u4e00-\u9fff]{2,}|[a-zA-Z0-9_]{2,}", text.lower()):
        if chunk in QUERY_STOPWORDS:
            continue
        if re.fullmatch(r"[a-zA-Z0-9_]+", chunk):
            terms.add(chunk)
            continue
        if len(chunk) <= 6:
            terms.add(chunk)
        for index in range(len(chunk) - 1):
            pair = chunk[index : index + 2]
            if pair not in QUERY_STOPWORDS:
                terms.add(pair)
        if len(terms) >= 48:
            break
    return terms


def _diary_haystack(diary: Diary) -> str:
    parts = [
        diary.title,
        diary.summary,
        diary.memory_summary,
        diary.mood,
        diary.tags_json,
        diary.emotion_keywords_json,
        (diary.content or "")[:700],
    ]
    return " ".join(str(part or "") for part in parts).lower()


def _safe_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _recent_diary_block(
    db: Session,
    user_id: int,
    today: date,
    *,
    max_chars: int = MEMORY_RECENT_DIARY_CHARS,
) -> tuple[str, str | None]:
    latest_date = db.scalar(
        select(func.max(Diary.logical_date)).where(
            Diary.user_id == user_id,
            Diary.logical_date < today.isoformat(),
        )
    )
    if not latest_date:
        return "", None

    entries = list(
        db.scalars(
            select(Diary)
            .where(
                Diary.user_id == user_id,
                Diary.logical_date == latest_date,
            )
            .order_by(Diary.id.asc())
        ).all()
    )
    if not entries:
        return "", None

    label = "昨天" if latest_date == (today - timedelta(days=1)).isoformat() else "最近一天"
    header = f"{label} · {latest_date}："
    available = max(0, max_chars - len(header))
    per_entry = max(36, available // max(1, len(entries)))
    lines: list[str] = []
    used = len(header)
    for index, entry in enumerate(entries):
        content = re.sub(r"\s+", " ", entry.content or "").strip()
        title = re.sub(r"\s+", " ", entry.title or "").strip()
        source = "手写" if entry.source == "manual" else "AI 整理"
        max_detail = per_entry
        if index == len(entries) - 1:
            max_detail = max(per_entry, max_chars - used)
        detail = f"《{title}》（{source}，{entry.mood}）{content}"
        if len(detail) > max_detail:
            detail = detail[: max(0, max_detail - 1)].rstrip() + "…"
        remaining = max_chars - used
        if remaining <= 20:
            break
        if len(detail) > remaining:
            detail = detail[: max(0, remaining - 1)].rstrip() + "…"
        lines.append(detail)
        used += len(detail) + 1
    if not lines:
        return "", latest_date
    return header + " / ".join(lines), latest_date


def _related_diary_block(
    db: Session,
    user_id: int,
    today: date,
    query_text: str,
    *,
    exclude_dates: set[str] | None = None,
    max_chars: int = MEMORY_RELATED_CHARS,
) -> str:
    exclude_dates = set(exclude_dates or ())
    start = today - timedelta(days=120)
    diaries = list(
        db.scalars(
            select(Diary)
            .where(
                Diary.user_id == user_id,
                Diary.logical_date >= start.isoformat(),
                Diary.logical_date < today.isoformat(),
            )
            .order_by(Diary.logical_date.desc(), Diary.id.desc())
            .limit(80)
        ).all()
    )
    if not diaries:
        return ""

    terms = _query_terms(query_text)
    scored: list[tuple[float, Diary]] = []
    for diary in diaries:
        if diary.logical_date in exclude_dates:
            continue
        haystack = _diary_haystack(diary)
        overlap = sum(len(term) for term in terms if term in haystack)
        diary_date = _safe_date(diary.logical_date)
        if diary_date is None:
            continue
        age = max(0, (today - diary_date).days)
        recency = max(0.0, (45 - age) / 45) * 3
        score = overlap * 2 + recency
        if terms and overlap == 0:
            continue
        scored.append((score, diary))

    if not scored and not terms:
        for item in diaries:
            diary_date = _safe_date(item.logical_date)
            if diary_date is None:
                continue
            age = max(0, (today - diary_date).days)
            scored.append((max(0.0, (45 - age) / 45), item))

    scored.sort(key=lambda item: item[0], reverse=True)
    lines: list[str] = []
    used = 0
    for _score, diary in scored[:4]:
        memory = re.sub(
            r"\s+",
            " ",
            (diary.memory_summary or diary.summary or diary.content or "").strip(),
        )
        if not memory:
            continue
        line = f"- {diary.logical_date}：{memory[:90]}"
        remaining = max_chars - used
        if remaining <= 18:
            break
        if len(line) > remaining:
            line = line[: max(0, remaining - 1)] + "…"
        lines.append(line)
        used += len(line) + 1
    return "\n".join(lines)


def _recent_memory_fallback(
    db: Session,
    user_id: int,
    *,
    exclude_date: str | None,
    max_chars: int = 700,
) -> str:
    diaries = list(
        db.scalars(
            select(Diary)
            .where(Diary.user_id == user_id)
            .order_by(Diary.logical_date.desc(), Diary.id.desc())
            .limit(24)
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
        line = f"- {diary.logical_date}（{diary.mood}）：{memory[:100]}"
        remaining = max_chars - used
        if remaining <= 24:
            break
        if len(line) > remaining:
            line = line[: remaining - 1] + "…"
        lines.append(line)
        used += len(line) + 1
    return "\n".join(lines)


def build_chat_memory_context(
    db: Session,
    user_id: int,
    *,
    query_text: str = "",
    exclude_date: str | None = None,
    max_chars: int = MEMORY_CONTEXT_MAX_CHARS,
) -> str:
    if not settings.memory_enabled:
        return ""
    today = _safe_date(exclude_date) or current_logical_date()
    row = get_memory_book(db, user_id)
    book = _book_from_row(row)

    blocks: list[str] = []
    book_text = memory_book_to_text(book, max_chars=MEMORY_BOOK_PROMPT_CHARS)
    if book_text:
        blocks.append("【记忆本】\n" + book_text)
    elif not memory_book_has_content(book):
        fallback = _recent_memory_fallback(
            db,
            user_id,
            exclude_date=exclude_date,
            max_chars=min(700, max_chars),
        )
        if fallback:
            blocks.append("【近期重点】\n" + fallback)

    recent_text, latest_date = _recent_diary_block(
        db,
        user_id,
        today,
        max_chars=MEMORY_RECENT_DIARY_CHARS,
    )
    if recent_text:
        blocks.append("【最近日记】\n" + recent_text)

    related_text = _related_diary_block(
        db,
        user_id,
        today,
        query_text,
        exclude_dates={latest_date} if latest_date else set(),
        max_chars=MEMORY_RELATED_CHARS,
    )
    if related_text:
        blocks.append("【相关旧记忆】\n" + related_text)

    context = "\n\n".join(block for block in blocks if block).strip()
    if len(context) <= max_chars:
        return context
    return context[: max(0, max_chars - 1)].rstrip() + "…"


def _iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _usage_total(db: Session, user_id: int) -> int:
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


def _record_usage(
    db: Session,
    user_id: int,
    *,
    result: Any | None = None,
    error: str | None = None,
    billing_source: str = "server",
    model: str | None = None,
) -> None:
    usage = getattr(result, "usage", None) or {}
    db.add(
        AiUsage(
            user_id=user_id,
            operation="memory_update",
            model=str(
                getattr(result, "model", None)
                or model
                or settings.ai_summary_model
            ),
            billing_source=(
                billing_source if billing_source in {"server", "user"} else "server"
            ),
            prompt_tokens=int(usage.get("prompt_tokens") or 0),
            completion_tokens=int(usage.get("completion_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
            success=error is None,
            error=(error or "")[:1000] or None,
        )
    )
    db.commit()


def _diary_source_material(entries: list[Diary], *, max_chars: int = 6000) -> str:
    blocks: list[str] = []
    used = 0
    for entry in entries:
        content = re.sub(r"\s+", " ", entry.content or "").strip()
        memory = re.sub(r"\s+", " ", entry.memory_summary or "").strip()
        tags = ""
        try:
            parsed_tags = json.loads(entry.tags_json or "[]")
            if isinstance(parsed_tags, list):
                tags = "、".join(str(item) for item in parsed_tags[:6])
        except json.JSONDecodeError:
            pass
        block = (
            f"{entry.logical_date} | {'手写' if entry.source == 'manual' else 'AI 整理'}"
            f" | 《{entry.title}》 | 心情 {entry.mood}"
            + (f" | 标签 {tags}" if tags else "")
            + f" | 正文：{content[:1200]}"
            + (f" | 当日记忆：{memory[:260]}" if memory else "")
        )
        remaining = max_chars - used
        if remaining <= 40:
            break
        if len(block) > remaining:
            block = block[: max(0, remaining - 1)] + "…"
        blocks.append(block)
        used += len(block) + 1
    return "\n".join(blocks)


def _chat_source_material(messages: list[ChatMessage], *, max_chars: int = 4000) -> str:
    blocks: list[str] = []
    used = 0
    for message in messages:
        content = re.sub(r"\s+", " ", message.content or "").strip()
        attachments: list[str] = []
        try:
            parsed = json.loads(message.attachments_json or "[]")
        except json.JSONDecodeError:
            parsed = []
        if isinstance(parsed, list):
            for item in parsed:
                if not isinstance(item, dict):
                    continue
                name = re.sub(r"\s+", " ", str(item.get("name") or "")).strip()
                excerpt = re.sub(
                    r"\s+",
                    " ",
                    str(item.get("text_excerpt") or ""),
                ).strip()
                if name and excerpt:
                    attachments.append(f"{name}：{excerpt[:240]}")
                elif name:
                    attachments.append(name)
        if not content and not attachments:
            continue
        stamp = message.created_at.strftime("%m-%d %H:%M") if message.created_at else ""
        attachment_text = "；附件：" + " / ".join(attachments[:3]) if attachments else ""
        block = f"{stamp} | {content[:600]}{attachment_text}"
        remaining = max_chars - used
        if remaining <= 30:
            break
        if len(block) > remaining:
            block = block[: max(0, remaining - 1)] + "…"
        blocks.append(block)
        used += len(block) + 1
    return "\n".join(blocks)


def _source_diaries(
    db: Session,
    user_id: int,
    row: MemoryBook,
    *,
    force: bool,
) -> list[Diary]:
    query = select(Diary).where(Diary.user_id == user_id)
    cutoff = row.last_compacted_at
    last_date = row.last_diary_date
    initial_load = not force and not cutoff and not last_date
    if not force and (cutoff or last_date):
        conditions = []
        if last_date:
            conditions.append(Diary.logical_date > last_date)
        if cutoff:
            conditions.append(Diary.updated_at > cutoff)
        if conditions:
            query = query.where(conditions[0] if len(conditions) == 1 else conditions[0] | conditions[1])
    elif force:
        recent_start = (current_logical_date() - timedelta(days=14)).isoformat()
        query = query.where(Diary.logical_date >= recent_start)

    if force or initial_load:
        entries = list(
            db.scalars(
                query.order_by(Diary.logical_date.desc(), Diary.id.desc()).limit(20)
            ).all()
        )
        entries.reverse()
    else:
        entries = list(
            db.scalars(
                query.order_by(Diary.logical_date.asc(), Diary.id.asc()).limit(20)
            ).all()
        )
    if not entries and force:
        entries = list(
            db.scalars(
                select(Diary)
                .where(Diary.user_id == user_id)
                .order_by(Diary.logical_date.desc(), Diary.id.desc())
                .limit(6)
            ).all()
        )
        entries.reverse()
    return entries


def _source_messages(
    db: Session,
    user_id: int,
    row: MemoryBook,
    *,
    force: bool,
) -> list[ChatMessage]:
    query = select(ChatMessage).where(
        ChatMessage.user_id == user_id,
        ChatMessage.role == "user",
    )
    if not force and row.last_message_id:
        query = query.where(ChatMessage.id > row.last_message_id)
    messages = list(
        db.scalars(
            query.order_by(ChatMessage.id.asc()).limit(40)
        ).all()
    )
    return messages


def should_refresh_memory_after_chat(db: Session, user: User) -> bool:
    row = get_memory_book(db, user.id)
    today = current_logical_date().isoformat()
    if row and row.last_update_date == today:
        return False
    last_message_id = int(row.last_message_id or 0) if row else 0
    count = int(
        db.scalar(
            select(func.count(ChatMessage.id)).where(
                ChatMessage.user_id == user.id,
                ChatMessage.role == "user",
                ChatMessage.id > last_message_id,
            )
        )
        or 0
    )
    threshold = (
        MEMORY_CHAT_MIN_MESSAGES
        if row and row.char_count
        else MEMORY_CHAT_MIN_MESSAGES_FIRST
    )
    return count >= threshold


async def _refresh_memory_book_locked(
    db: Session,
    user: User,
    *,
    include_chat: bool = False,
    force: bool = False,
    raise_errors: bool = False,
) -> tuple[dict[str, Any], bool]:
    started_at = utcnow()
    row = get_memory_book(db, user.id, create=True)
    if row is None:
        return empty_memory_book(), False
    current = _book_from_row(row)

    ai_config = resolve_ai_config(user)
    billing_source = ai_config.source if ai_config is not None else "server"
    summary_model = (
        ai_config.summary_model
        if ai_config is not None
        else settings.ai_summary_model
    )
    used_tokens = _usage_total(db, user.id)
    if billing_source == "server" and used_tokens >= int(user.ai_quota_tokens or 0):
        if raise_errors:
            raise MemoryQuotaExceededError("AI 额度已用完，暂时无法更新记忆本")
        return current, False

    diaries = _source_diaries(db, user.id, row, force=force)
    messages = (
        _source_messages(db, user.id, row, force=force)
        if include_chat
        else []
    )
    if not diaries and not messages:
        if raise_errors:
            raise MemoryMaterialError("还没有可以整理的新记录")
        return current, False

    diary_material = _diary_source_material(diaries)
    chat_material = _chat_source_material(messages)
    try:
        raw, result = await curate_memory_book(
            user.nickname,
            current,
            diary_material=diary_material,
            chat_material=chat_material,
            ai_config=ai_config,
        )
    except AIServiceError as exc:
        _record_usage(
            db,
            user.id,
            error=str(exc),
            billing_source=billing_source,
            model=summary_model,
        )
        logger.warning("memory update failed user=%s error=%s", user.id, exc)
        if raise_errors:
            raise
        return current, False
    except Exception as exc:
        logger.exception("memory update crashed user=%s", user.id)
        _record_usage(
            db,
            user.id,
            error=str(exc),
            billing_source=billing_source,
            model=summary_model,
        )
        if raise_errors:
            raise
        return current, False

    updated = normalise_memory_book(_merge_memory_book_result(raw, current))
    if not memory_book_has_content(updated) and memory_book_has_content(current):
        _record_usage(
            db,
            user.id,
            result=result,
            billing_source=billing_source,
        )
        logger.warning("memory update returned empty book user=%s", user.id)
        if raise_errors:
            raise AIServiceError("AI 没有返回有效的记忆本内容")
        return current, False

    row.content_json = json.dumps(updated, ensure_ascii=False, separators=(",", ":"))
    row.char_count = len(memory_book_to_text(updated, max_chars=10_000))
    row.source_days = int(
        db.scalar(
            select(func.count(func.distinct(Diary.logical_date))).where(
                Diary.user_id == user.id
            )
        )
        or 0
    )
    if diaries:
        latest_date = max(entry.logical_date for entry in diaries)
        if not row.last_diary_date or latest_date > row.last_diary_date:
            row.last_diary_date = latest_date
    if include_chat and messages:
        row.last_message_id = max(int(message.id) for message in messages)
    row.last_update_date = current_logical_date().isoformat()
    row.last_compacted_at = started_at
    row.version = int(row.version or 0) + 1
    db.add(row)
    db.commit()
    db.refresh(row)
    _record_usage(
        db,
        user.id,
        result=result,
        billing_source=billing_source,
    )
    return updated, True


def _memory_lock_for(user_id: int) -> asyncio.Lock:
    global _memory_lock_loop
    loop = asyncio.get_running_loop()
    if _memory_lock_loop is not loop:
        _memory_lock_loop = loop
        _memory_locks.clear()
    return _memory_locks.setdefault(int(user_id), asyncio.Lock())


async def refresh_memory_book(
    db: Session,
    user: User,
    *,
    include_chat: bool = False,
    force: bool = False,
    raise_errors: bool = False,
) -> tuple[dict[str, Any], bool]:
    if not settings.memory_enabled:
        return empty_memory_book(), False
    lock = _memory_lock_for(user.id)
    async with lock:
        return await _refresh_memory_book_locked(
            db,
            user,
            include_chat=include_chat,
            force=force,
            raise_errors=raise_errors,
        )


async def maybe_refresh_memory_after_chat(db: Session, user: User) -> bool:
    if not settings.memory_enabled:
        return False
    if not should_refresh_memory_after_chat(db, user):
        return False
    try:
        _book, updated = await refresh_memory_book(
            db,
            user,
            include_chat=True,
        )
        return updated
    except Exception:
        logger.exception("chat memory refresh failed user=%s", user.id)
        return False


async def refresh_memory_after_chat_job(bind: Any, user_id: int) -> None:
    if user_id in _memory_refresh_jobs:
        return
    _memory_refresh_jobs.add(user_id)
    try:
        with Session(bind=bind, expire_on_commit=False) as db:
            user = db.get(User, user_id)
            if user is None or not user.is_active:
                return
            await maybe_refresh_memory_after_chat(db, user)
    except Exception:
        logger.exception("background chat memory refresh failed user=%s", user_id)
    finally:
        _memory_refresh_jobs.discard(user_id)


async def auto_maintain_memory_books(db: Session) -> int:
    if not settings.memory_enabled:
        return 0
    updated_count = 0
    last_user_id = 0
    while True:
        users = list(
            db.scalars(
                select(User)
                .where(User.is_active.is_(True), User.id > last_user_id)
                .order_by(User.id.asc())
                .limit(50)
            ).all()
        )
        if not users:
            break
        for user in users:
            last_user_id = max(last_user_id, int(user.id))
            row = get_memory_book(db, user.id)
            latest_date = db.scalar(
                select(func.max(Diary.logical_date)).where(
                    Diary.user_id == user.id
                )
            )
            if not latest_date:
                continue
            has_newer_day = bool(
                row and row.last_diary_date and row.last_diary_date < latest_date
            )
            has_edited_entry = bool(
                row
                and row.last_compacted_at
                and db.scalar(
                    select(func.count(Diary.id)).where(
                        Diary.user_id == user.id,
                        Diary.updated_at > row.last_compacted_at,
                    )
                )
            )
            if row and row.last_compacted_at and not has_newer_day and not has_edited_entry:
                continue
            try:
                _book, updated = await refresh_memory_book(db, user)
                if updated:
                    updated_count += 1
            except Exception:
                logger.exception("auto memory refresh failed user=%s", user.id)
            await _sleep_between_users()
    return updated_count


async def _sleep_between_users() -> None:
    import asyncio

    await asyncio.sleep(0.5)
