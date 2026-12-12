from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .admin_api import router as admin_router
from .ai_client import AIServiceError, converse
from .android_releases import router as android_release_router
from .config import settings
from .database import (
    Base,
    SessionLocal,
    engine,
    get_db,
    run_schema_migrations,
)
from .models import ChatMessage, Diary, User
from .schemas import (
    ChatIn,
    DiaryPutIn,
    LoginIn,
    PersonaIn,
    RefreshProfileIn,
    RegisterIn,
)
from .security import (
    create_user_token,
    get_current_user,
    hash_password,
    verify_password,
)
from .services import (
    ManualDiaryConflictError,
    NoChatMessagesError,
    auto_generate_missing_diaries,
    build_memory_context,
    count_messages_for_day,
    diary_to_dict,
    generate_diary_for_day,
    get_profile,
    iso_utc,
    message_to_dict,
    normalise_persona,
    persona_for_user,
    persona_storage_dict,
    record_usage,
    user_to_dict,
)
from .time_utils import (
    current_logical_date,
    local_now,
    next_rollover,
    parse_iso_date,
)


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("yiye")


async def diary_auto_loop() -> None:
    if not settings.auto_generate_diaries:
        return

    await asyncio.sleep(4)
    while True:
        try:
            with SessionLocal() as db:
                count = await auto_generate_missing_diaries(db)
                if count:
                    logger.info("auto generated %s diaries", count)
        except Exception:
            logger.exception("auto diary generation loop failed")

        now = local_now()
        next_run = now.replace(
            hour=settings.day_boundary_hour,
            minute=5,
            second=0,
            microsecond=0,
        )
        if next_run <= now:
            next_run = next_run + timedelta(days=1)
        await asyncio.sleep(max(60, (next_run - now).total_seconds()))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    run_schema_migrations()
    task = None
    if settings.auto_generate_diaries and settings.ai_key_configured:
        task = asyncio.create_task(diary_auto_loop())
    yield
    if task:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title=settings.api_title,
    version="1.2.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.app_env != "production" else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.app_env != "production" else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)
app.include_router(admin_router)
app.include_router(android_release_router)


@app.get("/healthz")
def healthz() -> dict:
    return {"ok": True, "service": settings.app_name, "version": "1.2.0"}


@app.get("/v1/time")
def server_time() -> dict:
    now = local_now()
    boundary = next_rollover()
    return {
        "logical_date": current_logical_date().isoformat(),
        "timezone": settings.timezone,
        "boundary_hour": settings.day_boundary_hour,
        "now": now.isoformat(),
        "next_rollover": boundary.isoformat(),
        "seconds_until_rollover": max(0, int((boundary - now).total_seconds())),
    }


@app.post("/v1/auth/register")
def register(payload: RegisterIn, db: Session = Depends(get_db)) -> dict:
    email = str(payload.email).lower().strip()
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(status_code=409, detail="这个邮箱已经注册过了")

    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        nickname=payload.nickname.strip(),
        last_login_at=datetime.utcnow(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return {
        "token": create_user_token(user.id),
        "user": user_to_dict(user),
        "persona": persona_for_user(user),
        "time": {
            "logical_date": current_logical_date().isoformat(),
            "boundary_hour": settings.day_boundary_hour,
            "timezone": settings.timezone,
        },
    }


@app.post("/v1/auth/login")
def login(payload: LoginIn, db: Session = Depends(get_db)) -> dict:
    email = str(payload.email).lower().strip()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="邮箱或密码不正确")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="账号已停用，请联系管理员")

    user.last_login_at = datetime.utcnow()
    db.commit()
    db.refresh(user)
    return {
        "token": create_user_token(user.id),
        "user": user_to_dict(user),
        "persona": persona_for_user(user),
        "time": {
            "logical_date": current_logical_date().isoformat(),
            "boundary_hour": settings.day_boundary_hour,
            "timezone": settings.timezone,
        },
    }


@app.get("/v1/me")
def me(user: User = Depends(get_current_user)) -> dict:
    return {"user": user_to_dict(user), "persona": persona_for_user(user)}


@app.patch("/v1/me")
def update_me(
    payload: RefreshProfileIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    user.nickname = payload.nickname.strip()
    db.commit()
    db.refresh(user)
    return {"user": user_to_dict(user)}


@app.get("/v1/chat")
def get_chat(
    date: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    today = current_logical_date()
    logical_date = date or today.isoformat()
    try:
        parse_iso_date(logical_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="日期格式应为 YYYY-MM-DD") from exc

    messages = list(
        db.scalars(
            select(ChatMessage)
            .where(
                ChatMessage.user_id == user.id,
                ChatMessage.logical_date == logical_date,
            )
            .order_by(ChatMessage.created_at.asc(), ChatMessage.id.asc())
            .limit(500)
        ).all()
    )
    diary = db.scalar(
        select(Diary).where(
            Diary.user_id == user.id,
            Diary.logical_date == logical_date,
        )
    )
    return {
        "date": logical_date,
        "is_today": logical_date == today.isoformat(),
        "boundary_hour": settings.day_boundary_hour,
        "messages": [message_to_dict(item) for item in messages],
        "has_diary": diary is not None,
        "diary": (
            {
                "date": diary.logical_date,
                "title": diary.title,
                "summary": diary.summary,
                "mood": diary.mood,
                "source": diary.source,
            }
            if diary
            else None
        ),
    }


@app.get("/v1/chat/days")
def chat_days(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rows = db.execute(
        select(
            ChatMessage.logical_date,
            func.count(ChatMessage.id),
            func.max(ChatMessage.created_at),
        )
        .where(ChatMessage.user_id == user.id)
        .group_by(ChatMessage.logical_date)
        .order_by(ChatMessage.logical_date.desc())
        .limit(120)
    ).all()
    diary_dates = set(
        db.scalars(select(Diary.logical_date).where(Diary.user_id == user.id)).all()
    )
    return {
        "items": [
            {
                "date": day,
                "message_count": int(count),
                "last_message_at": iso_utc(last_at),
                "has_diary": day in diary_dates,
            }
            for day, count, last_at in rows
        ]
    }


@app.post("/v1/chat")
async def send_chat(
    payload: ChatIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    today = current_logical_date().isoformat()
    existing_count = count_messages_for_day(db, user.id, today)
    if existing_count >= 240:
        raise HTTPException(status_code=429, detail="今天的对话已经很多了，明天再继续吧")

    user_message = ChatMessage(
        user_id=user.id,
        logical_date=today,
        role="user",
        content=payload.text.strip(),
    )
    db.add(user_message)
    db.commit()
    db.refresh(user_message)

    history = list(
        db.scalars(
            select(ChatMessage)
            .where(
                ChatMessage.user_id == user.id,
                ChatMessage.logical_date == today,
            )
            .order_by(ChatMessage.created_at.asc(), ChatMessage.id.asc())
            .limit(30)
        ).all()
    )
    persona = persona_for_user(user)
    memory_context = build_memory_context(
        db,
        user.id,
        exclude_date=today,
        max_chars=900,
    )

    try:
        ai_result = await converse(
            user.nickname,
            [{"role": item.role, "content": item.content} for item in history],
            persona=persona,
            memory_context=memory_context,
        )
    except AIServiceError as exc:
        record_usage(
            db,
            user_id=user.id,
            operation="chat",
            model=settings.ai_chat_model,
            error=str(exc),
        )
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    assistant_message = ChatMessage(
        user_id=user.id,
        logical_date=today,
        role="assistant",
        content=ai_result.text,
    )
    db.add(assistant_message)
    db.commit()
    db.refresh(assistant_message)
    record_usage(
        db,
        user_id=user.id,
        operation="chat",
        model=ai_result.model,
        result=ai_result,
    )

    return {
        "date": today,
        "user_message": message_to_dict(user_message),
        "assistant_message": message_to_dict(assistant_message),
    }


@app.get("/v1/diaries/calendar")
def diary_calendar(
    month: str = Query(pattern=r"^\d{4}-\d{2}$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    prefix = f"{month}-"
    diaries = list(
        db.scalars(
            select(Diary).where(
                Diary.user_id == user.id,
                Diary.logical_date.like(f"{prefix}%"),
            )
        ).all()
    )
    message_counts = dict(
        db.execute(
            select(ChatMessage.logical_date, func.count(ChatMessage.id))
            .where(
                ChatMessage.user_id == user.id,
                ChatMessage.logical_date.like(f"{prefix}%"),
            )
            .group_by(ChatMessage.logical_date)
        ).all()
    )

    events = []
    for diary in diaries:
        events.append(
            {
                "date": diary.logical_date,
                "has_diary": True,
                "title": diary.title,
                "mood": diary.mood,
                "source": diary.source,
                "has_chat": int(message_counts.get(diary.logical_date) or 0) > 0,
                "message_count": int(message_counts.get(diary.logical_date) or 0),
            }
        )

    diary_dates = {item.logical_date for item in diaries}
    for day, count in message_counts.items():
        if day in diary_dates:
            continue
        events.append(
            {
                "date": day,
                "has_diary": False,
                "title": None,
                "mood": None,
                "source": None,
                "has_chat": int(count) > 0,
                "message_count": int(count),
            }
        )

    events.sort(key=lambda item: item["date"])
    return {"month": month, "events": events}


def _search_excerpt(content: str, needle: str) -> str:
    text = " ".join((content or "").split())
    index = text.casefold().find(needle.casefold())
    if index < 0:
        return text[:120] + ("…" if len(text) > 120 else "")
    start = max(0, index - 36)
    end = min(len(text), index + len(needle) + 84)
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(text) else ""
    return f"{prefix}{text[start:end]}{suffix}"


@app.get("/v1/diaries/search")
def search_diaries(
    q: str = Query(min_length=1, max_length=60),
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    needle = q.strip()
    if not needle:
        raise HTTPException(status_code=422, detail="请输入要搜索的内容")

    diaries = list(
        db.scalars(
            select(Diary)
            .where(
                Diary.user_id == user.id,
                or_(
                    Diary.title.contains(needle, autoescape=True),
                    Diary.content.contains(needle, autoescape=True),
                    Diary.summary.contains(needle, autoescape=True),
                    Diary.tags_json.contains(needle, autoescape=True),
                    Diary.mood.contains(needle, autoescape=True),
                ),
            )
            .order_by(Diary.logical_date.desc())
            .limit(limit)
        ).all()
    )
    return {
        "query": needle,
        "items": [
            {
                "date": item.logical_date,
                "title": item.title,
                "mood": item.mood,
                "source": item.source,
                "summary": item.summary,
                "snippet": _search_excerpt(item.content, needle),
            }
            for item in diaries
        ],
    }


def _get_diary_or_404(db: Session, user_id: int, logical_date: str) -> Diary:
    diary = db.scalar(
        select(Diary).where(
            Diary.user_id == user_id,
            Diary.logical_date == logical_date,
        )
    )
    if diary is None:
        raise HTTPException(status_code=404, detail="这一天还没有日记")
    return diary


@app.get("/v1/diaries/{logical_date}")
def get_diary(
    logical_date: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        parse_iso_date(logical_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="日期格式应为 YYYY-MM-DD") from exc
    diary = _get_diary_or_404(db, user.id, logical_date)
    return {
        "diary": diary_to_dict(
            diary,
            count_messages_for_day(db, user.id, logical_date),
        )
    }


@app.put("/v1/diaries/{logical_date}")
def put_diary(
    logical_date: str,
    payload: DiaryPutIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        target_day = parse_iso_date(logical_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="日期格式应为 YYYY-MM-DD") from exc
    if target_day > current_logical_date():
        raise HTTPException(status_code=400, detail="还不能写给未来的日记")

    diary = db.scalar(
        select(Diary).where(
            Diary.user_id == user.id,
            Diary.logical_date == logical_date,
        )
    )
    summary = " ".join(payload.content.split())[:110]
    tags_json = json.dumps(payload.tags, ensure_ascii=False)

    if diary is None:
        diary = Diary(
            user_id=user.id,
            logical_date=logical_date,
            title=payload.title,
            content=payload.content,
            summary=summary,
            memory_summary="",
            mood=payload.mood or "平静",
            tags_json=tags_json,
            source="manual",
        )
        db.add(diary)
    else:
        content_changed = diary.title != payload.title or diary.content != payload.content
        diary.title = payload.title
        diary.content = payload.content
        diary.summary = summary
        if content_changed:
            diary.memory_summary = ""
        diary.mood = payload.mood or "平静"
        diary.tags_json = tags_json
        diary.source = "manual"
        diary.updated_at = datetime.utcnow()

    db.commit()
    db.refresh(diary)
    return {
        "diary": diary_to_dict(
            diary,
            count_messages_for_day(db, user.id, logical_date),
        )
    }


@app.delete("/v1/diaries/{logical_date}")
def delete_diary(
    logical_date: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    diary = _get_diary_or_404(db, user.id, logical_date)
    db.delete(diary)
    db.commit()
    return {"deleted": True, "date": logical_date}


@app.post("/v1/diaries/{logical_date}/generate")
async def generate_diary_route(
    logical_date: str,
    force: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        target_day = parse_iso_date(logical_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="日期格式应为 YYYY-MM-DD") from exc
    if target_day > current_logical_date():
        raise HTTPException(status_code=400, detail="这一天还没有到来")

    try:
        diary = await generate_diary_for_day(db, user, logical_date, force=force)
    except NoChatMessagesError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ManualDiaryConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except AIServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    return {
        "diary": diary_to_dict(
            diary,
            count_messages_for_day(db, user.id, logical_date),
        )
    }


@app.get("/v1/profile")
def profile(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return get_profile(db, user)


@app.put("/v1/profile/persona")
def update_persona(
    payload: PersonaIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    normalised = normalise_persona(payload.model_dump())
    user.persona_json = json.dumps(
        persona_storage_dict(normalised),
        ensure_ascii=False,
    )
    db.commit()
    db.refresh(user)
    return {"persona": normalise_persona(user.persona_json)}


admin_dir = Path(__file__).resolve().parent.parent / "admin-web"
if admin_dir.exists():
    app.mount("/admin-ui", StaticFiles(directory=admin_dir, html=True), name="admin-ui")
