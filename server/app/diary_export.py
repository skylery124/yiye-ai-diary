import csv
import json
import re
from collections.abc import Iterable, Iterator

from .models import Diary
from .services import diary_to_dict

EXPORT_TYPES = {
    "md": "text/markdown",
    "json": "application/json",
    "csv": "text/csv",
}

FIELDS = {
    "id": "日记编号",
    "date": "日期",
    "source": "来源",
    "title": "标题",
    "content": "正文",
    "mood": "心情",
    "tags": "标签",
    "summary": "摘要",
    "memo": "备忘",
    "emotion_keywords": "情绪关键词",
    "created_at": "创建时间",
    "updated_at": "修改时间",
}
SOURCES = {"manual": "手写日记", "ai": "AI 日记"}


class CsvBuffer:
    def write(self, value: str) -> str:
        return value


def _csv_value(value: object) -> object:
    if isinstance(value, list):
        value = "、".join(map(str, value))
    if isinstance(value, str) and (
        value.startswith(("\t", "\r", "\n"))
        or value.lstrip().startswith(("=", "+", "-", "@", "＝", "＋", "－", "＠"))
    ):
        return "'" + value
    return value


def _markdown_line(value: str) -> str:
    return re.sub(r"([\\`*_\[\]<>#|~&])", r"\\\1", " ".join(value.splitlines()))


def render_export(diaries: Iterable[Diary], file_format: str) -> Iterator[str]:
    if file_format == "csv":
        writer = csv.writer(CsvBuffer(), quoting=csv.QUOTE_ALL)
        yield "\ufeff" + writer.writerow(FIELDS.values())
    elif file_format == "json":
        yield '{"schema_version":1,"entries":['
    else:
        yield "# 一页 · 日记导出\n"

    for index, diary in enumerate(diaries):
        data = diary_to_dict(diary)
        entry = {key: data[key] for key in FIELDS}
        source = SOURCES.get(entry["source"], entry["source"])
        if file_format == "json":
            yield (",\n" if index else "\n") + json.dumps(entry, ensure_ascii=False)
        elif file_format == "csv":
            entry["source"] = source
            yield writer.writerow(_csv_value(value) for value in entry.values())
        else:
            tags = "、".join(map(str, entry["tags"]))
            sections = [
                f'## {entry["date"]} · {_markdown_line(entry["title"])}',
                f'{source} · {_markdown_line(entry["mood"])}',
                f"标签：{_markdown_line(tags)}" if tags else "",
                entry["content"],
                f'### 摘要\n\n{entry["summary"]}' if entry["summary"] else "",
                f'### 备忘\n\n{entry["memo"]}' if entry["memo"] else "",
            ]
            yield "\n" + "\n\n".join(filter(None, sections)) + "\n"

    if file_format == "json":
        yield "\n]}\n"
