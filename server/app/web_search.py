from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx


class WebSearchError(RuntimeError):
    pass


@dataclass(frozen=True)
class SearchResult:
    title: str
    url: str
    snippet: str


async def search_web(query: str, *, api_key: str) -> list[SearchResult]:
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.post(
                "https://api.deepseek.com/v1/tools/search",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "query": query[:400],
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
        results.append(
            SearchResult(title or parsed.hostname, url, snippet.strip()[:700])
        )
    return results
