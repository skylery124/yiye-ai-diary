from __future__ import annotations

import hmac
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import AiUsage, ChatMessage, Diary, User
from .schemas import AdminLoginIn, UserStatusIn
from .security import create_admin_token, require_admin
from .services import iso_utc, user_to_dict
from .time_utils import current_logical_date, local_now, next_rollover


router = APIRouter(prefix="/admin-api", tags=["admin"])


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
            select(func.count(AiUsage.id)).where(AiUsage.created_at >= day_start_utc)
        )
        or 0
    )
    tokens_this_month = int(
        db.scalar(
            select(func.coalesce(func.sum(AiUsage.total_tokens), 0)).where(
                AiUsage.created_at >= month_start_utc,
                AiUsage.success.is_(True),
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
            "ai_errors_24h": ai_errors_24h,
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
    message_counts: dict[int, int] = {}
    last_active: dict[int, datetime] = {}
    if user_ids:
        diary_counts = dict(
            db.execute(
                select(Diary.user_id, func.count(Diary.id))
                .where(Diary.user_id.in_(user_ids))
                .group_by(Diary.user_id)
            ).all()
        )
        message_counts = dict(
            db.execute(
                select(ChatMessage.user_id, func.count(ChatMessage.id))
                .where(ChatMessage.user_id.in_(user_ids))
                .group_by(ChatMessage.user_id)
            ).all()
        )
        last_active = dict(
            db.execute(
                select(ChatMessage.user_id, func.max(ChatMessage.created_at))
                .where(ChatMessage.user_id.in_(user_ids))
                .group_by(ChatMessage.user_id)
            ).all()
        )

    items = []
    for user in users:
        item = user_to_dict(user)
        item.update(
            {
                "is_active": user.is_active,
                "diary_count": int(diary_counts.get(user.id) or 0),
                "message_count": int(message_counts.get(user.id) or 0),
                "last_active_at": iso_utc(last_active.get(user.id)),
            }
        )
        items.append(item)

    return {
        "items": items,
        "page": page,
        "page_size": page_size,
        "total": total,
        "pages": max(1, (total + page_size - 1) // page_size),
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
        "version": "1.2.0",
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
