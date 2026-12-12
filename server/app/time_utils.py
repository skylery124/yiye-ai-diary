from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from .config import settings


ZONE = ZoneInfo(settings.timezone)


def local_now() -> datetime:
    return datetime.now(tz=ZONE)


def logical_date_for(moment: datetime) -> date:
    moment_local = moment.astimezone(ZONE)
    shifted = moment_local - timedelta(hours=settings.day_boundary_hour)
    return shifted.date()


def current_logical_date() -> date:
    return logical_date_for(local_now())


def parse_iso_date(value: str) -> date:
    return date.fromisoformat(value)


def next_rollover() -> datetime:
    now = local_now()
    boundary = now.replace(
        hour=settings.day_boundary_hour,
        minute=0,
        second=0,
        microsecond=0,
    )
    if now >= boundary:
        boundary += timedelta(days=1)
    return boundary


def at_local_boundary(day: date) -> datetime:
    return datetime.combine(
        day,
        time(hour=settings.day_boundary_hour),
        tzinfo=ZONE,
    )


def as_utc_naive(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value
    return value.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
