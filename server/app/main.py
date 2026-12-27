from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .admin_api import router as admin_router
from .ai_config import (
    AIConfig,
    AIConfigError,
    ai_config_summary,
    decrypt_api_key,
    encrypt_api_key,
    provider_label,
    provider_presets,
    resolve_ai_config,
    validate_ai_base_url,
)
from .ai_client import (
    AIResult,
    AIServiceError,
    NoDiaryMaterialError,
    converse,
    parse_diary_week,
    summarize_diary_week,
    test_ai_connection,
)
from .android_releases import router as android_release_router
from .config import APP_VERSION, settings
from .diary_export import EXPORT_TYPES, render_export
from .database import (
    Base,
    SessionLocal,
    engine,
    get_db,
    run_schema_migrations,
)
from .memory import (
    MemoryMaterialError,
    MemoryQuotaExceededError,
    auto_maintain_memory_books,
    build_chat_memory_context,
    clear_memory_book,
    get_memory_book,
    memory_book_api_dict,
    memory_stats_for_user,
    refresh_memory_after_chat_job,
    refresh_memory_book,
)
from .models import ChatMessage, Diary, User, utcnow
from .schemas import (
    AIConfigIn,
    AIConfigTestIn,
    ChatIn,
    DiaryPutIn,
    LoginIn,
    MAX_CHAT_PREVIEW_RESPONSE_CHARS,
    MAX_USER_ATTACHMENT_CHARS,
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
    AIQuotaExceededError,
    ManualDiaryConflictError,
    NoChatMessagesError,
    attachment_storage_chars,
    auto_generate_missing_diaries,
    build_ai_user_content,
    count_messages_for_day,
    diary_stats_for_user,
    diary_to_dict,
    generate_diary_for_day,
    get_profile,
    iso_utc,
    message_to_dict,
    normalise_persona,
    persona_for_user,
    persona_storage_dict,
    prune_expired_attachment_previews,
    quota_snapshot,
    record_usage,
    user_to_dict,
)
from .speech import read_recording, transcribe_recording
from .time_utils import (
    current_logical_date,
    local_now,
    next_rollover,
    parse_iso_date,
)
from .web_search import SearchResult, WebSearchError, asks_for_current_weather, search_web


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("yiye")


def _messages_with_preview_budget(messages: list[ChatMessage]) -> tuple[list[dict], bool]:
    remaining = MAX_CHAT_PREVIEW_RESPONSE_CHARS
    serialised: list[dict] = []
    previews_truncated = False
    for item in reversed(messages):
        payload = message_to_dict(item)
        for attachment in payload["attachments"]:
            preview = attachment.get("preview_data")
            if not preview:
                continue
            if len(preview) > remaining:
                attachment["preview_data"] = None
                attachment["preview_omitted"] = True
                previews_truncated = True
                continue
            remaining -= len(preview)
        serialised.append(payload)
    serialised.reverse()
    return serialised, previews_truncated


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
                memory_count = await auto_maintain_memory_books(db)
                if memory_count:
                    logger.info("auto refreshed %s memory books", memory_count)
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
    if settings.auto_generate_diaries:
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
    version=APP_VERSION,
    lifespan=lifespan,
    docs_url="/docs" if not settings.is_production else None,
    redoc_url=None,
    openapi_url="/openapi.json" if not settings.is_production else None,
)


@app.exception_handler(RequestValidationError)
async def safe_validation_error_handler(
    _request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    safe_errors = []
    for error in exc.errors():
        safe_errors.append(
            {
                key: value
                for key, value in error.items()
                if key not in {"input", "ctx"}
            }
        )
    return JSONResponse(status_code=422, content={"detail": safe_errors})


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
    return {"ok": True, "service": settings.app_name, "version": APP_VERSION}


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

    message_rows = list(
        db.scalars(
            select(ChatMessage)
            .where(
                ChatMessage.user_id == user.id,
                ChatMessage.logical_date == logical_date,
            )
            .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
            .limit(121)
        ).all()
    )
    history_truncated = len(message_rows) > 120
    messages = list(reversed(message_rows[:120]))
    diary = db.scalar(
        select(Diary).where(
            Diary.user_id == user.id,
            Diary.logical_date == logical_date,
        ).order_by(Diary.id.desc()).limit(1)
    )
    serialised_messages, previews_truncated = _messages_with_preview_budget(messages)
    return {
        "date": logical_date,
        "is_today": logical_date == today.isoformat(),
        "boundary_hour": settings.day_boundary_hour,
        "web_search_available": settings.deepseek_tools_available,
        "voice_input_available": settings.deepseek_tools_available,
        "messages": serialised_messages,
        "history_truncated": history_truncated,
        "previews_truncated": previews_truncated,
        "has_diary": diary is not None,
        "diary": (
            {
                "id": diary.id,
                "date": diary.logical_date,
                "title": diary.title,
                "summary": diary.summary,
                "mood": diary.mood,
                "emotion_keywords": diary_to_dict(diary).get(
                    "emotion_keywords", []
                ),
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


@app.post("/v1/chat/transcribe")
async def transcribe_chat(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if not settings.deepseek_tools_available:
        raise HTTPException(status_code=503, detail="当前服务暂未开通语音转写")
    if quota_snapshot(db, user)["remaining_tokens"] <= 0:
        raise HTTPException(status_code=402, detail="AI 额度已用完，请联系管理员调整额度")
    audio = await read_recording(request)
    text = await transcribe_recording(audio, api_key=settings.ai_api_key.strip())
    return {"text": text}


@app.post("/v1/chat")
async def send_chat(
    payload: ChatIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    today = current_logical_date().isoformat()
    try:
        ai_config = resolve_ai_config(user)
    except AIConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if (
        (ai_config is None or ai_config.source == "server")
        and quota_snapshot(db, user)["remaining_tokens"] <= 0
    ):
        raise HTTPException(
            status_code=402,
            detail="AI 额度已用完，请联系管理员调整额度",
        )
    existing_count = count_messages_for_day(db, user.id, today)
    if existing_count >= 240:
        raise HTTPException(status_code=429, detail="今天的对话已经很多了，明天再继续吧")

    attachments_json = json.dumps(
        [item.model_dump(exclude_none=True) for item in payload.attachments],
        ensure_ascii=False,
        separators=(",", ":"),
    )
    if payload.attachments:
        projected_chars = attachment_storage_chars(db, user.id) + len(attachments_json)
        if projected_chars > MAX_USER_ATTACHMENT_CHARS:
            prune_expired_attachment_previews(db, user.id)
            projected_chars = attachment_storage_chars(db, user.id) + len(
                attachments_json
            )
        if projected_chars > MAX_USER_ATTACHMENT_CHARS:
            raise HTTPException(
                status_code=413,
                detail="附件空间已满，请先清理旧对话后再试",
            )

    web_results: list[SearchResult] | None = None
    weather_at = None
    if payload.web_search:
        if not settings.deepseek_tools_available:
            raise HTTPException(status_code=503, detail="服务端尚未配置联网搜索")
        if asks_for_current_weather(payload.text):
            weather_at = local_now()
        try:
            web_results = await search_web(
                payload.text,
                api_key=settings.ai_api_key.strip(),
                weather_date=weather_at.date() if weather_at else None,
            )
        except WebSearchError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    user_message = ChatMessage(
        user_id=user.id,
        logical_date=today,
        role="user",
        content=payload.text.strip(),
        attachments_json=attachments_json,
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
    recent_user_text = " ".join(
        item.content.strip()
        for item in history[-6:]
        if item.role == "user" and item.content.strip()
    )
    memory_query = " ".join(
        part
        for part in (
            recent_user_text,
            payload.text.strip(),
            " ".join(item.name for item in payload.attachments),
        )
        if part
    )
    memory_context = build_chat_memory_context(
        db,
        user.id,
        query_text=memory_query,
        exclude_date=today,
    )
    context_messages = [
        {"role": item.role, "content": item.content} for item in history
    ]
    current_index = next(
        (
            index
            for index, item in enumerate(history)
            if item.id == user_message.id
        ),
        None,
    )
    if current_index is None:
        context_messages.append(
            {"role": "user", "content": build_ai_user_content(user_message)}
        )
    else:
        context_messages[current_index]["content"] = build_ai_user_content(
            user_message
        )

    try:
        ai_result = await converse(
            user.nickname,
            context_messages,
            persona=persona,
            memory_context=memory_context,
            ai_config=ai_config,
            web_results=web_results,
            weather_at=weather_at,
        )
    except AIServiceError as exc:
        record_usage(
            db,
            user_id=user.id,
            operation="chat",
            model=(
                ai_config.chat_model
                if ai_config is not None
                else settings.ai_chat_model
            ),
            error=str(exc),
            billing_source=(
                ai_config.source if ai_config is not None else "server"
            ),
        )
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    assistant_message = ChatMessage(
        user_id=user.id,
        logical_date=today,
        role="assistant",
        content=ai_result.text,
        web_sources=[
            {
                "title": item.title,
                "url": item.url,
                **({"published_at": item.published_at} if item.published_at else {}),
            }
            for item in web_results or []
        ],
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
        billing_source=(ai_config.source if ai_config is not None else "server"),
    )
    background_tasks.add_task(
        refresh_memory_after_chat_job,
        db.get_bind(),
        user.id,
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
            ).order_by(Diary.id.desc())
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

    events = {}
    for diary in diaries:
        event = events.setdefault(
            diary.logical_date,
            {
                "date": diary.logical_date,
                "has_diary": True,
                "title": diary.title,
                "mood": diary.mood,
                "source": diary.source,
                "has_chat": int(message_counts.get(diary.logical_date) or 0) > 0,
                "message_count": int(message_counts.get(diary.logical_date) or 0),
                "diary_count": 0,
                "moods": [],
            }
        )
        event["diary_count"] += 1
        if diary.mood not in event["moods"]:
            event["moods"].append(diary.mood)

    for day, count in message_counts.items():
        if day in events:
            continue
        events[day] = {
                "date": day,
                "has_diary": False,
                "title": None,
                "mood": None,
                "source": None,
                "has_chat": int(count) > 0,
                "message_count": int(count),
                "diary_count": 0,
                "moods": [],
        }

    return {"month": month, "events": [events[day] for day in sorted(events)]}


@app.get("/v1/diaries/stats")
def diary_stats(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return diary_stats_for_user(db, user.id)


@app.get("/v1/diaries/export")
def export_diaries(
    format: str = Query(pattern="^(md|json|csv)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    user_id = user.id
    bind = db.get_bind()
    query = (
        select(Diary)
        .where(Diary.user_id == user_id)
        .order_by(Diary.logical_date, Diary.id)
        .execution_options(yield_per=100)
    )

    def generate():
        with Session(bind) as export_db:
            yield from render_export(export_db.scalars(query), format)

    filename = f"yiye-diaries-{current_logical_date()}.{format}"
    return StreamingResponse(
        generate(),
        media_type=EXPORT_TYPES[format],
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


def _search_excerpt(content: str, needle: str) -> str:
    text = " ".join((content or "").split())
    index = text.casefold().find(needle.casefold()) if needle else -1
    if index < 0:
        return text[:120] + ("…" if len(text) > 120 else "")
    start = max(0, index - 36)
    end = min(len(text), index + len(needle) + 84)
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(text) else ""
    return f"{prefix}{text[start:end]}{suffix}"


def _search_result(item: Diary, needle: str) -> dict:
    details = diary_to_dict(item)
    return {
        "id": item.id,
        "date": item.logical_date,
        "title": item.title,
        "mood": item.mood,
        "source": item.source,
        "summary": item.summary,
        "snippet": _search_excerpt(
            " ".join(part for part in (item.content, item.memo) if part), needle
        ),
        "emotion_keywords": details["emotion_keywords"],
        "tags": details["tags"],
    }


@app.get("/v1/diaries/search")
def search_diaries(
    q: str = Query(default="", max_length=60),
    limit: int = Query(default=20, ge=1, le=50),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    offset: int = Query(default=0, ge=0, le=2**63 - 1),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    needle = q.strip()
    filters = [Diary.user_id == user.id]
    if start_date is not None:
        _validate_diary_day(start_date)
        filters.append(Diary.logical_date >= start_date)
    if end_date is not None:
        _validate_diary_day(end_date)
        filters.append(Diary.logical_date <= end_date)
    if start_date and end_date and start_date > end_date:
        raise HTTPException(422, "开始日期不能晚于结束日期")
    if not (needle or start_date or end_date):
        raise HTTPException(422, "请输入关键词或选择日期")
    if needle:
        filters.append(
            or_(
                Diary.title.contains(needle, autoescape=True),
                Diary.content.contains(needle, autoescape=True),
                Diary.summary.contains(needle, autoescape=True),
                Diary.tags_json.contains(needle, autoescape=True),
                Diary.emotion_keywords_json.contains(needle, autoescape=True),
                Diary.memo.contains(needle, autoescape=True),
                Diary.mood.contains(needle, autoescape=True),
            )
        )

    diaries = db.scalars(
        select(Diary)
        .where(*filters)
        .order_by(Diary.logical_date.desc(), Diary.id.desc())
        .offset(offset)
        .limit(limit + 1)
    ).all()
    return {
        "query": needle,
        "next_offset": offset + limit if len(diaries) > limit else None,
        "items": [_search_result(item, needle) for item in diaries[:limit]],
    }


@app.post("/v1/diaries/weekly-review")
async def weekly_review(
    week_start: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    _validate_diary_day(week_start)
    monday = parse_iso_date(week_start)
    today = current_logical_date()
    if monday.weekday() != 0 or monday > today:
        raise HTTPException(422, "请选择本周或过去某一周的周一")
    sunday = monday + timedelta(days=6)
    result = {
        "start_date": week_start,
        "end_date": sunday.isoformat(),
        "highlights": [],
        "themes": [],
        "entry_count": 0,
        "truncated": False,
    }
    entries = db.scalars(
        select(Diary)
        .where(Diary.user_id == user.id, Diary.logical_date.between(week_start, min(today, sunday).isoformat()))
        .order_by(Diary.logical_date.desc(), Diary.id.desc())
        .limit(61)
    ).all()
    if not entries:
        return result
    try:
        ai_config = resolve_ai_config(user)
    except AIConfigError as exc:
        raise HTTPException(400, str(exc)) from exc
    billing_source = ai_config.source if ai_config is not None else "server"
    if billing_source == "server" and quota_snapshot(db, user)["remaining_tokens"] <= 0:
        raise HTTPException(402, "AI 额度已用完，请联系管理员调整额度")

    result["truncated"] = len(entries) > 60
    sources = {
        item.id: {"id": item.id, "date": item.logical_date, "title": item.title, "source": item.source}
        for item in entries[:60]
    }
    result["entry_count"] = len(sources)
    material = [
        {**sources[item.id], "content": item.content[:900], "memo": item.memo[:200]}
        for item in entries[:60]
    ]
    ai_result = None
    try:
        ai_result = await summarize_diary_week(material, ai_config=ai_config)
        review = parse_diary_week(ai_result.text, sources)
    except AIServiceError as exc:
        record_usage(
            db, user_id=user.id, operation="weekly_review",
            model=ai_config.summary_model if ai_config is not None else settings.ai_summary_model,
            result=ai_result, error=str(exc), billing_source=billing_source,
        )
        raise HTTPException(502, "暂时无法生成每周回顾，请稍后重试") from exc
    record_usage(
        db, user_id=user.id, operation="weekly_review", model=ai_result.model,
        result=ai_result, billing_source=billing_source,
    )
    return {**result, **review}


def _day_entries(db: Session, user_id: int, logical_date: str):
    return db.scalars(
        select(Diary).where(
            Diary.user_id == user_id,
            Diary.logical_date == logical_date,
        ).order_by(Diary.id.desc())
    )


def _get_diary_or_404(db: Session, user_id: int, logical_date: str, *, writing: bool = False) -> Diary:
    entries = _day_entries(db, user_id, logical_date).fetchmany(2)
    diary = entries[0] if entries else None
    if diary is None:
        raise HTTPException(status_code=404, detail="这一天还没有日记")
    if writing and len(entries) > 1:
        raise HTTPException(409, "这一天有多篇日记，请升级应用后再修改")
    return diary


def _get_owned_entry(db: Session, user_id: int, entry_id: int) -> Diary:
    diary = db.scalar(select(Diary).where(Diary.id == entry_id, Diary.user_id == user_id))
    if diary is None:
        raise HTTPException(404, "找不到这篇日记")
    return diary


def _validate_diary_day(logical_date: str, *, writing: bool = False) -> None:
    try:
        target_day = parse_iso_date(logical_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="日期格式应为 YYYY-MM-DD") from exc
    if target_day.isoformat() != logical_date:
        raise HTTPException(422, "日期格式应为 YYYY-MM-DD")
    if writing and target_day > current_logical_date():
        raise HTTPException(400, "还不能写给未来的日记")


def _save_entry(db: Session, diary: Diary, payload: DiaryPutIn) -> dict:
    if diary.title != payload.title or diary.content != payload.content:
        diary.memory_summary = ""
    diary.title = payload.title
    diary.content = payload.content
    diary.summary = " ".join(payload.content.split())[:110]
    diary.mood = payload.mood
    diary.tags_json = json.dumps(payload.tags, ensure_ascii=False)
    db.add(diary)
    db.commit()
    db.refresh(diary)
    return {"diary": diary_to_dict(diary, count_messages_for_day(db, diary.user_id, diary.logical_date))}


@app.get("/v1/diaries/{logical_date}/entries")
def list_diary_entries(
    logical_date: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    _validate_diary_day(logical_date)
    entries = _day_entries(db, user.id, logical_date).all()
    has_user_records = db.scalar(
        select(ChatMessage.id).where(
            ChatMessage.user_id == user.id,
            ChatMessage.logical_date == logical_date,
            ChatMessage.role == "user",
            ChatMessage.id > max((item.last_message_id or 0 for item in entries if item.source == "ai"), default=0),
        ).limit(1)
    ) is not None
    return {
        "date": logical_date,
        "entries": [
            {
                "id": diary.id,
                "title": diary.title,
                "content": diary.content[:141],
                "source": diary.source,
                "mood": diary.mood,
                "created_at": iso_utc(diary.created_at),
            }
            for diary in entries
        ],
        "can_generate": has_user_records,
    }


@app.post("/v1/diaries/{logical_date}/entries", status_code=201)
def create_diary_entry(
    logical_date: str,
    payload: DiaryPutIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    _validate_diary_day(logical_date, writing=True)
    return _save_entry(db, Diary(user_id=user.id, logical_date=logical_date, source="manual"), payload)


@app.get("/v1/diaries/entries/{entry_id}")
def get_diary_entry(
    entry_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    diary = _get_owned_entry(db, user.id, entry_id)
    return {"diary": diary_to_dict(diary, count_messages_for_day(db, user.id, diary.logical_date))}


@app.put("/v1/diaries/entries/{entry_id}")
def update_diary_entry(
    entry_id: int,
    payload: DiaryPutIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return _save_entry(db, _get_owned_entry(db, user.id, entry_id), payload)


@app.delete("/v1/diaries/entries/{entry_id}")
def delete_diary_entry(
    entry_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    diary = _get_owned_entry(db, user.id, entry_id)
    db.delete(diary)
    db.commit()
    return {"deleted": True, "id": entry_id}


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
    _validate_diary_day(logical_date, writing=True)
    try:
        diary = _get_diary_or_404(db, user.id, logical_date, writing=True)
    except HTTPException as exc:
        if exc.status_code != 404:
            raise
        diary = Diary(user_id=user.id, logical_date=logical_date)
    diary.source = "manual"
    return _save_entry(db, diary, payload)


@app.delete("/v1/diaries/{logical_date}")
def delete_diary(
    logical_date: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    diary = _get_diary_or_404(db, user.id, logical_date, writing=True)
    db.delete(diary)
    db.commit()
    return {"deleted": True, "date": logical_date}


@app.post("/v1/diaries/{logical_date}/generate")
async def generate_diary_route(
    logical_date: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return await _generate_entry(db, user, logical_date, append=False)


@app.post("/v1/diaries/{logical_date}/entries/generate", status_code=201)
async def generate_diary_entry(
    logical_date: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return await _generate_entry(db, user, logical_date, append=True)


async def _generate_entry(db: Session, user: User, logical_date: str, *, append: bool) -> dict:
    _validate_diary_day(logical_date, writing=True)
    try:
        diary = await generate_diary_for_day(db, user, logical_date, append=append)
    except AIConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except AIQuotaExceededError as exc:
        raise HTTPException(status_code=402, detail=str(exc)) from exc
    except (NoChatMessagesError, NoDiaryMaterialError) as exc:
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


@app.get("/v1/memory")
def get_memory(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    stats = memory_stats_for_user(db, user.id)
    row = get_memory_book(db, user.id, create=True)
    return {
        "memory": memory_book_api_dict(
            row,
            diary_days=int(stats["days"]),
        )
    }


@app.post("/v1/memory/refresh")
async def refresh_memory(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        _book, updated = await refresh_memory_book(
            db,
            user,
            include_chat=True,
            force=True,
            raise_errors=True,
        )
    except AIConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except MemoryQuotaExceededError as exc:
        raise HTTPException(status_code=402, detail=str(exc)) from exc
    except MemoryMaterialError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except AIServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    stats = memory_stats_for_user(db, user.id)
    row = get_memory_book(db, user.id)
    return {
        "updated": updated,
        "memory": memory_book_api_dict(
            row,
            diary_days=int(stats["days"]),
        ),
    }


@app.delete("/v1/memory")
def delete_memory(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    row = clear_memory_book(db, user.id)
    stats = memory_stats_for_user(db, user.id)
    return {
        "cleared": True,
        "memory": memory_book_api_dict(
            row,
            diary_days=int(stats["days"]),
        ),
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


def _ai_config_from_payload(payload: AIConfigIn, user: User) -> AIConfig:
    api_key = payload.api_key.strip()
    base_url = validate_ai_base_url(payload.base_url, resolve_dns=True)
    if not api_key:
        encrypted = str(user.ai_api_key_encrypted or "").strip()
        if not encrypted:
            raise AIConfigError("请填写 API Key")
        saved_base_url = str(user.ai_base_url or "").rstrip("/")
        saved_provider = str(user.ai_provider or "").strip()
        if (
            (saved_base_url and base_url != saved_base_url)
            or (saved_provider and payload.provider != saved_provider)
        ):
            raise AIConfigError(
                "更换 AI 服务商或 Base URL 后，请重新填写 API Key"
            )
        api_key = decrypt_api_key(encrypted)
    return AIConfig(
        api_key=api_key,
        base_url=base_url,
        chat_model=payload.chat_model,
        summary_model=payload.summary_model or payload.chat_model,
        provider_id=payload.provider,
        provider_label=provider_label(payload.provider),
        source="user",
    )


@app.get("/v1/profile/ai")
def get_ai_config(
    user: User = Depends(get_current_user),
) -> dict:
    return {
        "ai": ai_config_summary(user),
        "providers": provider_presets(),
    }


@app.put("/v1/profile/ai")
def update_ai_config(
    payload: AIConfigIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        config = _ai_config_from_payload(payload, user)
        encrypted = encrypt_api_key(config.api_key)
    except AIConfigError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    user.ai_provider = config.provider_id
    user.ai_base_url = config.base_url
    user.ai_api_key_encrypted = encrypted
    user.ai_chat_model = config.chat_model
    user.ai_summary_model = config.summary_model
    user.ai_last_test_at = None
    user.ai_last_test_ok = None
    user.ai_last_test_message = ""
    user.ai_config_updated_at = utcnow()
    db.commit()
    db.refresh(user)
    return {"ai": ai_config_summary(user)}


@app.delete("/v1/profile/ai")
def delete_ai_config(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    user.ai_provider = ""
    user.ai_base_url = ""
    user.ai_api_key_encrypted = ""
    user.ai_chat_model = ""
    user.ai_summary_model = ""
    user.ai_last_test_at = None
    user.ai_last_test_ok = None
    user.ai_last_test_message = ""
    user.ai_config_updated_at = utcnow()
    db.commit()
    db.refresh(user)
    return {"ai": ai_config_summary(user)}


def _payload_matches_saved_ai_config(
    payload: AIConfigTestIn,
    user: User,
    config: AIConfig,
) -> bool:
    if not str(user.ai_api_key_encrypted or "").strip():
        return False
    if payload.api_key.strip():
        return False
    return bool(
        str(user.ai_provider or "") == config.provider_id
        and str(user.ai_base_url or "").rstrip("/") == config.base_url
        and str(user.ai_chat_model or "") == config.chat_model
        and str(user.ai_summary_model or "") == config.summary_model
    )


@app.post("/v1/profile/ai/test")
async def test_ai_config(
    payload: AIConfigTestIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    try:
        config = _ai_config_from_payload(payload, user)
    except AIConfigError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    persist_result = _payload_matches_saved_ai_config(payload, user, config)
    try:
        result: AIResult = await test_ai_connection(config)
    except AIServiceError as exc:
        message = str(exc)[:300]
        if persist_result:
            user.ai_last_test_at = utcnow()
            user.ai_last_test_ok = False
            user.ai_last_test_message = message
            db.commit()
        record_usage(
            db,
            user_id=user.id,
            operation="ai_test",
            model=config.chat_model,
            error=message,
            billing_source="user",
        )
        raise HTTPException(status_code=502, detail=message) from exc

    message = f"连接成功 · {result.model}"
    if persist_result:
        user.ai_last_test_at = utcnow()
        user.ai_last_test_ok = True
        user.ai_last_test_message = message[:300]
        db.commit()
        db.refresh(user)
    record_usage(
        db,
        user_id=user.id,
        operation="ai_test",
        model=result.model,
        result=result,
        billing_source="user",
    )
    return {
        "ok": True,
        "model": result.model,
        "message": message,
        "ai": ai_config_summary(user),
    }


admin_dir = Path(__file__).resolve().parent.parent / "admin-web"
if not settings.is_production and admin_dir.exists():
    app.mount("/admin-ui", StaticFiles(directory=admin_dir, html=True), name="admin-ui")
