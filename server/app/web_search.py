from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from urllib.parse import urlsplit

import httpx

from .time_utils import ZONE


WEATHER = re.compile(
    r"天气|气温|下雨|降雨|下雪|降雪|\b(?:weather|temperature|raining|snowing)\b",
    re.IGNORECASE,
)
GENERAL_WEATHER = re.compile(
    r"原理|规律|影响|原因|定义|机制|现象|如何形成|怎么形成|为什么|气候|"
    r"什么是|什么叫|体温|水温|温度计|"
    r"\b(?:climate|definition|average|trends|why|body temperature|room temperature)\b",
    re.IGNORECASE,
)
OTHER_DATES = re.compile(
    r"昨天|昨日|前天|前几天|过去|明天|明日|后天|往年|历史|未来|接下来|[上下]周|[上下]个?月|"
    r"[去明]年|[一二三四五六七八九十\d]+月|\d{1,2}[日号]|\d{4}[-/]\d|"
    r"\b(?:yesterday|tomorrow|historical|last|next|before:|after:|"
    r"monday|tuesday|wednesday|thursday|friday|saturday|sunday|"
    r"january|february|march|april|in may|may\s+\d|june|july|august|"
    r"september|october|november|december)\b",
    re.IGNORECASE,
)


class WebSearchError(RuntimeError):
    pass


@dataclass(frozen=True)
class SearchResult:
    title: str
    url: str
    snippet: str
    published_at: str | None = None


def asks_for_current_weather(query: str) -> bool:
    return bool(
        WEATHER.search(query)
        and not OTHER_DATES.search(query)
        and not GENERAL_WEATHER.search(query)
    )


def parse_publication_date(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        published = datetime.fromisoformat(value)
    except ValueError:
        return None
    return published.astimezone(ZONE) if published.tzinfo is not None else None


async def search_web(
    query: str, *, api_key: str, weather_date: date | None = None
) -> list[SearchResult]:
    search_query = query[:400]
    if weather_date is not None:
        freshness = f" {weather_date.isoformat()} after:{weather_date - timedelta(days=1)}"
        terms = " 实时天气 气温" if re.search(r"[\u4e00-\u9fff]", query) else " current weather"
        suffix = terms + freshness
        search_query = query[: 400 - len(suffix)] + suffix

    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.post(
                "https://api.deepseek.com/v1/tools/search",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "query": search_query,
                    "count": 5,
                },
            )
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise WebSearchError("联网搜索暂时不可用，请稍后重试") from exc

    entries = payload.get("results") if isinstance(payload, dict) else None
    if not isinstance(entries, list):
        raise WebSearchError("联网搜索暂时不可用，请稍后重试")

    results = []
    for item in entries[:5]:
        if not isinstance(item, dict):
            continue
        url = item.get("url")
        snippet = item.get("summary") or item.get("snippet")
        if (
            not isinstance(url, str)
            or not url.startswith(("https://", "http://"))
            or len(url) > 2000
            or any(char.isspace() or ord(char) < 32 for char in url)
            or "\\" in url
            or not isinstance(snippet, str)
            or not snippet.strip()
        ):
            continue
        try:
            parsed = urlsplit(url)
            if not parsed.hostname or parsed.username is not None:
                continue
        except ValueError:
            continue
        raw_title = item.get("title")
        title = raw_title.strip()[:160] if isinstance(raw_title, str) else ""
        published = parse_publication_date(item.get("date"))
        if weather_date is not None and (published is None or published.date() != weather_date):
            continue
        results.append(
            SearchResult(
                title or parsed.hostname,
                url,
                snippet.strip()[:700],
                published.isoformat() if published else None,
            )
        )
    return results
