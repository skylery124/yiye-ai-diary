from __future__ import annotations

import hmac
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer

from .ai_config import ai_config_summary
from .config import APP_VERSION, settings
from .database import get_db
from .memory import get_memory_book, memory_book_api_dict
from .models import AiUsage, ChatMessage, Diary, User
from .schemas import AdminLoginIn, UserQuotaIn, UserStatusIn
from .security import create_admin_token, require_admin
from .services import (
    diary_to_dict,
    iso_utc,
    message_to_dict,
    persona_for_user,
    quota_snapshot,
    quota_values,
    user_to_dict,
)
from .time_utils import current_logical_date, local_now, next_rollover


router = APIRouter(prefix="/admin-api", tags=["admin"])
logger = logging.getLogger("yiye.admin")


@router.post("/auth/login")
def admin_login(payload: AdminLoginIn) -> dict:
    username_ok = hmac.compare_digest(payload.username, settings.admin_username)
    password_ok = hmac.compare_digest(payload.password, settings.admin_password)
    if not username_ok or not password_ok:
        raise HTTPException(status_code=401, detail="管理员账号或密码不正确")
    return {
        "token": create_admin_token(),
        "name": settings.admin_username,
        "expires_in_hours": settings.admin_token_hours,
    }


def _db_file_size() -> int:
    if not settings.database_url.startswith("sqlite:///"):
        return 0
    path = Path(settings.database_url.removeprefix("sqlite:///"))
    try:
        return path.stat().st_size
    except OSError:
        return 0


def _local_day_utc_start(day) -> datetime:
    local_midnight = datetime.combine(
        day,
        datetime.min.time(),
        tzinfo=local_now().tzinfo,
    )
    return local_midnight.astimezone(timezone.utc).replace(tzinfo=None)


def _get_admin_user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    return user


def _usage_totals_by_user(
    db: Session, user_ids: list[int]
) -> tuple[dict[int, int], dict[int, int], dict[int, datetime]]:
    if not user_ids:
        return {}, {}, {}
    rows = db.execute(
        select(
            AiUsage.user_id,
            func.count(AiUsage.id),
            func.coalesce(func.sum(AiUsage.total_tokens), 0),
            func.max(AiUsage.created_at),
        )
        .where(
            AiUsage.user_id.in_(user_ids),
            AiUsage.success.is_(True),
            AiUsage.billing_source == "server",
        )
        .group_by(AiUsage.user_id)
    ).all()
    return (
        {int(user_id): int(calls or 0) for user_id, calls, _, _ in rows},
        {int(user_id): int(tokens or 0) for user_id, _, tokens, _ in rows},
        {
            int(user_id): last_at
            for user_id, _, _, last_at in rows
            if last_at is not None
        },
    )


def _user_key_totals_by_user(
    db: Session, user_ids: list[int]
) -> tuple[dict[int, int], dict[int, int]]:
    if not user_ids:
        return {}, {}
    rows = db.execute(
        select(
            AiUsage.user_id,
            func.count(AiUsage.id),
            func.coalesce(func.sum(AiUsage.total_tokens), 0),
        )
        .where(
            AiUsage.user_id.in_(user_ids),
            AiUsage.success.is_(True),
            AiUsage.billing_source == "user",
        )
        .group_by(AiUsage.user_id)
    ).all()
    return (
        {int(user_id): int(calls or 0) for user_id, calls, _ in rows},
        {int(user_id): int(tokens or 0) for user_id, _, tokens in rows},
    )


def _quota_used_for_user(db: Session, user_id: int) -> int:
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


def _page_meta(page: int, page_size: int, total: int) -> dict:
    return {
        "page": page,
        "page_size": page_size,
        "total": total,
        "pages": max(1, (total + page_size - 1) // page_size),
    }


@router.get("/stats")
def admin_stats(
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    today = current_logical_date()
    month_start_day = today.replace(day=1)
    day_start_utc = _local_day_utc_start(today)
    month_start_utc = _local_day_utc_start(month_start_day)

    total_users = int(db.scalar(select(func.count(User.id))) or 0)
    active_users = int(
        db.scalar(select(func.count(User.id)).where(User.is_active.is_(True))) or 0
    )
    total_diaries = int(db.scalar(select(func.count(Diary.id))) or 0)
    total_messages = int(db.scalar(select(func.count(ChatMessage.id))) or 0)
    ai_calls_today = int(
        db.scalar(
            select(func.count(AiUsage.id)).where(
                AiUsage.created_at >= day_start_utc,
                AiUsage.billing_source == "server",
            )
        )
        or 0
    )
    tokens_this_month = int(
        db.scalar(
            select(func.coalesce(func.sum(AiUsage.total_tokens), 0)).where(
                AiUsage.created_at >= month_start_utc,
                AiUsage.success.is_(True),
                AiUsage.billing_source == "server",
            )
        )
        or 0
    )
    quota_total_tokens = int(
        db.scalar(select(func.coalesce(func.sum(User.ai_quota_tokens), 0))) or 0
    )
    quota_used_tokens = int(
        db.scalar(
            select(func.coalesce(func.sum(AiUsage.total_tokens), 0)).where(
                AiUsage.user_id.is_not(None),
                AiUsage.success.is_(True),
                AiUsage.billing_source == "server",
            )
        )
        or 0
    )
    ai_errors_24h = int(
        db.scalar(
            select(func.count(AiUsage.id)).where(
                AiUsage.success.is_(False),
                AiUsage.created_at >= datetime.now(timezone.utc).replace(tzinfo=None)
                - timedelta(hours=24),
            )
        )
        or 0
    )
    user_key_calls_this_month = int(
        db.scalar(
            select(func.count(AiUsage.id)).where(
                AiUsage.created_at >= month_start_utc,
                AiUsage.success.is_(True),
                AiUsage.billing_source == "user",
            )
        )
        or 0
    )
    user_key_tokens_this_month = int(
        db.scalar(
            select(func.coalesce(func.sum(AiUsage.total_tokens), 0)).where(
                AiUsage.created_at >= month_start_utc,
                AiUsage.success.is_(True),
                AiUsage.billing_source == "user",
            )
        )
        or 0
    )

    start_day = today - timedelta(days=13)
    message_daily = dict(
        db.execute(
            select(ChatMessage.logical_date, func.count(ChatMessage.id))
            .where(
                ChatMessage.logical_date >= start_day.isoformat(),
                ChatMessage.logical_date <= today.isoformat(),
            )
            .group_by(ChatMessage.logical_date)
        ).all()
    )
    diary_daily = dict(
        db.execute(
            select(Diary.logical_date, func.count(Diary.id))
            .where(
                Diary.logical_date >= start_day.isoformat(),
                Diary.logical_date <= today.isoformat(),
            )
            .group_by(Diary.logical_date)
        ).all()
    )
    daily_activity = []
    for offset in range(14):
        day = start_day + timedelta(days=offset)
        key = day.isoformat()
        daily_activity.append(
            {
                "date": key,
                "messages": int(message_daily.get(key) or 0),
                "diaries": int(diary_daily.get(key) or 0),
            }
        )

    recent_users = list(
        db.scalars(select(User).order_by(User.created_at.desc()).limit(5)).all()
    )

    return {
        "stats": {
            "total_users": total_users,
            "active_users": active_users,
            "total_diaries": total_diaries,
            "total_messages": total_messages,
            "ai_calls_today": ai_calls_today,
            "tokens_this_month": tokens_this_month,
            "quota_total_tokens": quota_total_tokens,
            "quota_used_tokens": quota_used_tokens,
            "quota_remaining_tokens": max(0, quota_total_tokens - quota_used_tokens),
            "ai_errors_24h": ai_errors_24h,
            "user_key_calls_this_month": user_key_calls_this_month,
            "user_key_tokens_this_month": user_key_tokens_this_month,
            "database_size": _db_file_size(),
        },
        "daily_activity": daily_activity,
        "recent_users": [user_to_dict(item) for item in recent_users],
        "system": {
            "provider": "DeepSeek",
            "model": settings.ai_chat_model,
            "summary_model": settings.ai_summary_model,
            "ai_configured": settings.ai_key_configured,
            "timezone": settings.timezone,
            "boundary_hour": settings.day_boundary_hour,
            "logical_date": today.isoformat(),
        },
    }


@router.get("/users")
def admin_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    q: str = Query(default="", max_length=120),
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    filters = []
    if q.strip():
        needle = f"%{q.strip().lower()}%"
        filters.append(
            (func.lower(User.email).like(needle))
            | (func.lower(User.nickname).like(needle))
        )

    count_query = select(func.count(User.id))
    list_query = select(User)
    if filters:
        count_query = count_query.where(*filters)
        list_query = list_query.where(*filters)

    total = int(db.scalar(count_query) or 0)
    users = list(
        db.scalars(
            list_query.order_by(User.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    user_ids = [item.id for item in users]

    diary_counts: dict[int, int] = {}
    ai_diary_counts: dict[int, int] = {}
    manual_diary_counts: dict[int, int] = {}
    message_counts: dict[int, int] = {}
    user_message_counts: dict[int, int] = {}
    assistant_message_counts: dict[int, int] = {}
    last_active: dict[int, datetime] = {}
    if user_ids:
        for user_id, source, count, last_updated in db.execute(
            select(
                Diary.user_id,
                Diary.source,
                func.count(Diary.id),
                func.max(Diary.updated_at),
            )
            .where(Diary.user_id.in_(user_ids))
            .group_by(Diary.user_id, Diary.source)
        ).all():
            uid = int(user_id)
            amount = int(count or 0)
            diary_counts[uid] = diary_counts.get(uid, 0) + amount
            if source == "manual":
                manual_diary_counts[uid] = amount
            else:
                ai_diary_counts[uid] = amount
            if last_updated and (
                uid not in last_active or last_updated > last_active[uid]
            ):
                last_active[uid] = last_updated

        for user_id, role, count, last_created in db.execute(
            select(
                ChatMessage.user_id,
                ChatMessage.role,
                func.count(ChatMessage.id),
                func.max(ChatMessage.created_at),
            )
            .where(ChatMessage.user_id.in_(user_ids))
            .group_by(ChatMessage.user_id, ChatMessage.role)
        ).all():
            uid = int(user_id)
            amount = int(count or 0)
            message_counts[uid] = message_counts.get(uid, 0) + amount
            if role == "assistant":
                assistant_message_counts[uid] = amount
            else:
                user_message_counts[uid] = amount
            if last_created and (
                uid not in last_active or last_created > last_active[uid]
            ):
                last_active[uid] = last_created

    ai_call_counts, used_tokens, last_ai_at = _usage_totals_by_user(db, user_ids)
    user_key_calls, user_key_tokens = _user_key_totals_by_user(db, user_ids)

    items = []
    for user in users:
        item = user_to_dict(user)
        used = int(used_tokens.get(user.id) or 0)
        last_active_at = max(
            (
                value
                for value in (
                    last_active.get(user.id),
                    last_ai_at.get(user.id),
                )
                if value is not None
            ),
            default=None,
        )
        item.update(
            {
                "is_active": user.is_active,
                "diary_count": int(diary_counts.get(user.id) or 0),
                "ai_diary_count": int(ai_diary_counts.get(user.id) or 0),
                "manual_diary_count": int(manual_diary_counts.get(user.id) or 0),
                "message_count": int(message_counts.get(user.id) or 0),
                "user_message_count": int(user_message_counts.get(user.id) or 0),
                "assistant_message_count": int(
                    assistant_message_counts.get(user.id) or 0
                ),
                "ai_call_count": int(ai_call_counts.get(user.id) or 0),
                "user_key_ai_call_count": int(user_key_calls.get(user.id) or 0),
                "user_key_total_tokens": int(user_key_tokens.get(user.id) or 0),
                "ai_access": ai_config_summary(user),
                "quota": quota_values(user.ai_quota_tokens, used),
                "last_active_at": iso_utc(last_active_at),
            }
        )
        items.append(item)

    return {
        "items": items,
        **_page_meta(page, page_size, total),
    }


@router.patch("/users/{user_id}/status")
def admin_update_user_status(
    user_id: int,
    payload: UserStatusIn,
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    user.is_active = payload.is_active
    db.commit()
    return {"id": user.id, "is_active": user.is_active}


@router.get("/users/{user_id}")
def admin_user_detail(
    user_id: int,
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    user = _get_admin_user(db, user_id)
    used_tokens = _quota_used_for_user(db, user_id)
    ai_call_count = int(
        db.scalar(
            select(func.count(AiUsage.id)).where(
                AiUsage.user_id == user_id,
                AiUsage.success.is_(True),
                AiUsage.billing_source == "server",
            )
        )
        or 0
    )
    user_key_ai_call_count = int(
        db.scalar(
            select(func.count(AiUsage.id)).where(
                AiUsage.user_id == user_id,
                AiUsage.success.is_(True),
                AiUsage.billing_source == "user",
            )
        )
        or 0
    )
    user_key_total_tokens = int(
        db.scalar(
            select(func.coalesce(func.sum(AiUsage.total_tokens), 0)).where(
                AiUsage.user_id == user_id,
                AiUsage.success.is_(True),
                AiUsage.billing_source == "user",
            )
        )
        or 0
    )
    ai_error_count = int(
        db.scalar(
            select(func.count(AiUsage.id)).where(
                AiUsage.user_id == user_id,
                AiUsage.success.is_(False),
            )
        )
        or 0
    )
    diary_counts = {
        str(source): int(count or 0)
        for source, count in db.execute(
            select(Diary.source, func.count(Diary.id))
            .where(Diary.user_id == user_id)
            .group_by(Diary.source)
        ).all()
    }
    message_counts = {
        str(role): int(count or 0)
        for role, count in db.execute(
            select(ChatMessage.role, func.count(ChatMessage.id))
            .where(ChatMessage.user_id == user_id)
            .group_by(ChatMessage.role)
        ).all()
    }
    diary_days = set(
        db.scalars(
            select(Diary.logical_date).where(Diary.user_id == user_id).distinct()
        ).all()
    )
    chat_days = set(
        db.scalars(
            select(ChatMessage.logical_date)
            .where(ChatMessage.user_id == user_id)
            .distinct()
        ).all()
    )
    total_chars = int(
        db.scalar(
            select(func.coalesce(func.sum(func.length(Diary.content)), 0)).where(
                Diary.user_id == user_id
            )
        )
        or 0
    )
    memory_chars = int(
        db.scalar(
            select(
                func.coalesce(
                    func.sum(
                        func.length(func.coalesce(Diary.memory_summary, ""))
                    ),
                    0,
                )
            ).where(Diary.user_id == user_id)
        )
        or 0
    )
    last_chat_at = db.scalar(
        select(func.max(ChatMessage.created_at)).where(
            ChatMessage.user_id == user_id
        )
    )
    last_diary_at = db.scalar(
        select(func.max(Diary.updated_at)).where(Diary.user_id == user_id)
    )
    last_active_at = max(
        (item for item in (last_chat_at, last_diary_at) if item is not None),
        default=None,
    )
    usage_by_operation = [
        {
            "operation": operation,
            "calls": int(calls or 0),
            "prompt_tokens": int(prompt_tokens or 0),
            "completion_tokens": int(completion_tokens or 0),
            "total_tokens": int(total_tokens or 0),
        }
        for operation, calls, prompt_tokens, completion_tokens, total_tokens in db.execute(
            select(
                AiUsage.operation,
                func.count(AiUsage.id),
                func.coalesce(func.sum(AiUsage.prompt_tokens), 0),
                func.coalesce(func.sum(AiUsage.completion_tokens), 0),
                func.coalesce(func.sum(AiUsage.total_tokens), 0),
            )
            .where(AiUsage.user_id == user_id, AiUsage.success.is_(True))
            .group_by(AiUsage.operation)
            .order_by(func.sum(AiUsage.total_tokens).desc())
        ).all()
    ]
    usage_by_billing_source = [
        {
            "billing_source": billing_source,
            "calls": int(calls or 0),
            "total_tokens": int(total_tokens or 0),
        }
        for billing_source, calls, total_tokens in db.execute(
            select(
                AiUsage.billing_source,
                func.count(AiUsage.id),
                func.coalesce(func.sum(AiUsage.total_tokens), 0),
            )
            .where(AiUsage.user_id == user_id, AiUsage.success.is_(True))
            .group_by(AiUsage.billing_source)
        ).all()
    ]
    user_item = user_to_dict(user)
    user_item.update(
        {
            "is_active": user.is_active,
            "persona": persona_for_user(user),
            "ai_access": ai_config_summary(user),
        }
    )
    total_messages = sum(message_counts.values())
    total_diaries = sum(diary_counts.values())
    memory_row = get_memory_book(db, user_id)
    return {
        "user": user_item,
        "memory_book": memory_book_api_dict(
            memory_row,
            diary_days=len(diary_days),
        ),
        "quota": quota_values(user.ai_quota_tokens, used_tokens),
        "stats": {
            "diary_count": total_diaries,
            "ai_diary_count": int(diary_counts.get("ai") or 0),
            "manual_diary_count": int(diary_counts.get("manual") or 0),
            "message_count": total_messages,
            "user_message_count": int(message_counts.get("user") or 0),
            "assistant_message_count": int(message_counts.get("assistant") or 0),
            "chat_day_count": len(chat_days),
            "active_days": len(chat_days | diary_days),
            "total_chars": total_chars,
            "memory_chars": memory_chars,
            "total_tokens": used_tokens,
            "ai_call_count": ai_call_count,
            "user_key_ai_call_count": user_key_ai_call_count,
            "user_key_total_tokens": user_key_total_tokens,
            "ai_error_count": ai_error_count,
            "last_active_at": iso_utc(last_active_at),
        },
        "usage_by_operation": usage_by_operation,
        "usage_by_billing_source": usage_by_billing_source,
    }


@router.get("/users/{user_id}/chats")
def admin_user_chats(
    user_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    q: str = Query(default="", max_length=120),
    date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    _get_admin_user(db, user_id)
    filters = [ChatMessage.user_id == user_id]
    if q.strip():
        filters.append(
            func.lower(ChatMessage.content).like(f"%{q.strip().lower()}%")
        )
    if date:
        filters.append(ChatMessage.logical_date == date)

    total = int(
        db.scalar(select(func.count(ChatMessage.id)).where(*filters)) or 0
    )
    role_counts = {
        str(role): int(count or 0)
        for role, count in db.execute(
            select(ChatMessage.role, func.count(ChatMessage.id))
            .where(*filters)
            .group_by(ChatMessage.role)
        ).all()
    }
    messages = list(
        db.scalars(
            select(ChatMessage)
            .options(defer(ChatMessage.attachments_json))
            .where(*filters)
            .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return {
        "items": [
            message_to_dict(item, include_attachments=False)
            for item in messages
        ],
        "summary": {
            "user_messages": int(role_counts.get("user") or 0),
            "assistant_messages": int(role_counts.get("assistant") or 0),
        },
        **_page_meta(page, page_size, total),
    }


@router.get("/users/{user_id}/diaries")
def admin_user_diaries(
    user_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    q: str = Query(default="", max_length=120),
    source: str | None = Query(default=None, pattern=r"^(ai|manual)$"),
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    _get_admin_user(db, user_id)
    filters = [Diary.user_id == user_id]
    if q.strip():
        needle = f"%{q.strip().lower()}%"
        filters.append(
            (func.lower(Diary.title).like(needle))
            | (func.lower(Diary.content).like(needle))
            | (func.lower(Diary.summary).like(needle))
            | (func.lower(Diary.memory_summary).like(needle))
            | (func.lower(Diary.emotion_keywords_json).like(needle))
            | (func.lower(Diary.memo).like(needle))
        )
    if source:
        filters.append(Diary.source == source)

    total = int(db.scalar(select(func.count(Diary.id)).where(*filters)) or 0)
    diaries = list(
        db.scalars(
            select(Diary)
            .where(*filters)
            .order_by(Diary.logical_date.desc(), Diary.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return {
        "items": [diary_to_dict(item) for item in diaries],
        **_page_meta(page, page_size, total),
    }


@router.get("/users/{user_id}/usage")
def admin_user_usage(
    user_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    _get_admin_user(db, user_id)
    filters = [AiUsage.user_id == user_id]
    total = int(db.scalar(select(func.count(AiUsage.id)).where(*filters)) or 0)
    rows = list(
        db.scalars(
            select(AiUsage)
            .where(*filters)
            .order_by(AiUsage.created_at.desc(), AiUsage.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return {
        "items": [
            {
                "id": item.id,
                "operation": item.operation,
                "model": item.model,
                "billing_source": item.billing_source,
                "prompt_tokens": item.prompt_tokens,
                "completion_tokens": item.completion_tokens,
                "total_tokens": item.total_tokens,
                "success": item.success,
                "error": (item.error or "")[:500] or None,
                "created_at": iso_utc(item.created_at),
            }
            for item in rows
        ],
        **_page_meta(page, page_size, total),
    }


@router.patch("/users/{user_id}/quota")
def admin_update_user_quota(
    user_id: int,
    payload: UserQuotaIn,
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    user = _get_admin_user(db, user_id)
    previous = int(user.ai_quota_tokens or 0)
    user.ai_quota_tokens = payload.quota_tokens
    db.commit()
    db.refresh(user)
    logger.info(
        "admin quota changed user=%s previous=%s current=%s",
        user.id,
        previous,
        user.ai_quota_tokens,
    )
    return {
        "id": user.id,
        "quota": quota_snapshot(db, user),
    }


@router.get("/diaries")
def admin_diaries(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    q: str = Query(default="", max_length=120),
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    filters = []
    if q.strip():
        needle = f"%{q.strip().lower()}%"
        filters.append(
            (func.lower(Diary.title).like(needle))
            | (func.lower(User.email).like(needle))
            | (func.lower(User.nickname).like(needle))
        )

    count_query = select(func.count(Diary.id)).join(User, Diary.user_id == User.id)
    list_query = select(Diary, User.email, User.nickname).join(User, Diary.user_id == User.id)
    if filters:
        count_query = count_query.where(*filters)
        list_query = list_query.where(*filters)

    total = int(db.scalar(count_query) or 0)
    rows = db.execute(
        list_query.order_by(Diary.updated_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "items": [
            {
                "id": diary.id,
                "date": diary.logical_date,
                "title": diary.title,
                "summary": diary.summary,
                "mood": diary.mood,
                "source": diary.source,
                "updated_at": iso_utc(diary.updated_at),
                "user_email": email,
                "user_nickname": nickname,
            }
            for diary, email, nickname in rows
        ],
        "page": page,
        "page_size": page_size,
        "total": total,
        "pages": max(1, (total + page_size - 1) // page_size),
    }


@router.get("/system")
def admin_system(
    _admin: dict = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    recent_errors = list(
        db.scalars(
            select(AiUsage)
            .where(AiUsage.success.is_(False))
            .order_by(AiUsage.created_at.desc())
            .limit(5)
        ).all()
    )
    base_host = urlparse(settings.ai_base_url).hostname or "unknown"
    return {
        "version": APP_VERSION,
        "environment": settings.app_env,
        "server_time": local_now().isoformat(),
        "next_rollover": next_rollover().isoformat(),
        "timezone": settings.timezone,
        "day_boundary_hour": settings.day_boundary_hour,
        "ai": {
            "provider": "DeepSeek",
            "configured": settings.ai_key_configured,
            "base_host": base_host,
            "chat_model": settings.ai_chat_model,
            "summary_model": settings.ai_summary_model,
        },
        "database": {
            "engine": "SQLite",
            "size_bytes": _db_file_size(),
            "users": int(db.scalar(select(func.count(User.id))) or 0),
            "diaries": int(db.scalar(select(func.count(Diary.id))) or 0),
            "messages": int(db.scalar(select(func.count(ChatMessage.id))) or 0),
        },
        "auto_generate_diaries": settings.auto_generate_diaries,
        "recent_ai_errors": [
            {
                "operation": item.operation,
                "model": item.model,
                "error": (item.error or "")[:300],
                "created_at": iso_utc(item.created_at),
            }
            for item in recent_errors
        ],
    }
