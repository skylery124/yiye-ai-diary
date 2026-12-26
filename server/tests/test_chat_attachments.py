from __future__ import annotations

import asyncio
import base64
import io
import json
import unittest
import wave
from datetime import datetime, timedelta
from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import database
from app.ai_client import AIResult
from app.main import app
from app.models import ChatMessage, Diary, MemoryBook, User
from app.schemas import MAX_PREVIEW_DATA_CHARS, MAX_TEXT_EXCERPT_CHARS
from app.security import create_user_token
from app.services import (
    generate_diary_for_day,
    message_to_dict,
    prune_expired_attachment_previews,
)
from app.time_utils import current_logical_date, local_now


TINY_JPEG_BYTES = b"\xff\xd8\xff\xe0" + b"yiye-test-preview"
TINY_JPEG_DATA_URL = (
    "data:image/jpeg;base64,"
    + base64.b64encode(TINY_JPEG_BYTES).decode("ascii")
)


class ChatAttachmentApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(self.engine.dispose)
        database.Base.metadata.create_all(self.engine)
        with Session(self.engine) as db:
            db.add(
                User(
                    id=41,
                    email="attachments@example.com",
                    nickname="小树",
                    password_hash="unused",
                    ai_quota_tokens=100_000,
                )
            )
            db.commit()

        def test_db():
            with Session(self.engine, expire_on_commit=False) as db:
                yield db

        self.enterContext(
            patch.dict(app.dependency_overrides, {database.get_db: test_db})
        )
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.headers = {
            "Authorization": f"Bearer {create_user_token(41)}"
        }
        self.mock_converse = self.enterContext(
            patch(
                "app.main.converse",
                AsyncMock(
                    return_value=AIResult(
                        "收到。",
                        "mock-model",
                        {
                            "prompt_tokens": 10,
                            "completion_tokens": 5,
                            "total_tokens": 15,
                        },
                    )
                ),
            )
        )

    def _post_chat(self, payload: dict):
        return self.client.post("/v1/chat", json=payload, headers=self.headers)

    def test_search_requires_opt_in_and_persists_only_public_sources(self) -> None:
        search_requests = []

        def provider(request: httpx.Request) -> httpx.Response:
            search_requests.append(request)
            return httpx.Response(200, json={"results": [
                {"title": "资料", "url": "https://example.org/", "summary": "参考摘录"},
                {"title": "无效", "url": "javascript:alert(1)", "snippet": "无效"},
            ]})

        with (
            patch("app.main.settings.ai_api_key", "mock-search-key"),
            patch("app.main.settings.ai_base_url", "https://api.deepseek.com/v1"),
            patch(
                "app.web_search.httpx.AsyncClient",
                return_value=httpx.AsyncClient(transport=httpx.MockTransport(provider)),
            ),
        ):
            ordinary = self._post_chat({"text": "这是一条私人聊天"})
            self.assertEqual(ordinary.status_code, 200, ordinary.text)
            self.assertEqual(search_requests, [])
            response = self._post_chat({
                "text": "今天有什么公开活动",
                "web_search": True,
                "attachments": [{
                    "kind": "file",
                    "name": "notes.txt",
                    "mime_type": "text/plain",
                    "size_bytes": 42,
                    "text_excerpt": "私人文件内容",
                }],
            })

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(search_requests), 1)
        request = search_requests[0]
        self.assertEqual(str(request.url), "https://api.deepseek.com/v1/tools/search")
        self.assertEqual(request.headers["authorization"], "Bearer mock-search-key")
        self.assertEqual(json.loads(request.content)["query"], "今天有什么公开活动")
        results = self.mock_converse.await_args.kwargs["web_results"]
        self.assertEqual([item.snippet for item in results], ["参考摘录"])
        sources = [{"title": "资料", "url": "https://example.org/"}]
        self.assertEqual(response.json()["assistant_message"]["web_sources"], sources)
        history = self.client.get("/v1/chat", headers=self.headers)
        self.assertEqual(history.json()["messages"][-1]["web_sources"], sources)

    def test_unavailable_search_leaves_chat_unchanged(self) -> None:
        with patch("app.main.settings.ai_base_url", "https://custom.example.com/v1"):
            response = self._post_chat({"text": "查天气", "web_search": True})
        self.assertEqual(response.status_code, 503, response.text)
        self.mock_converse.assert_not_awaited()
        history = self.client.get("/v1/chat", headers=self.headers)
        self.assertEqual(history.json()["messages"], [])

    def test_current_weather_filters_out_older_and_undated_results(self) -> None:
        today = local_now().date()
        yesterday = today - timedelta(days=1)

        def provider(request: httpx.Request) -> httpx.Response:
            query = json.loads(request.content)["query"]
            if query.startswith("昨天"):
                self.assertEqual(query, "昨天上海天气怎么样")
            else:
                self.assertIn(today.isoformat(), query)
                self.assertIn(f"after:{yesterday}", query)
            return httpx.Response(200, json={"results": [
                {"title": "当天", "url": "https://example.org/today", "summary": "当天预报",
                 "date": f"{today}T12:00:00+08:00"},
                {"title": "旧闻", "url": "https://example.org/old", "summary": "旧预报",
                 "date": f"{yesterday}T12:00:00+08:00"},
                {"title": "无日期", "url": "https://example.org/undated", "summary": "未标日期"},
            ]})

        current_client = httpx.AsyncClient(transport=httpx.MockTransport(provider))
        historical_client = httpx.AsyncClient(transport=httpx.MockTransport(provider))
        with (
            patch("app.main.settings.ai_api_key", "mock-search-key"),
            patch("app.main.settings.ai_base_url", "https://api.deepseek.com/v1"),
            patch(
                "app.web_search.httpx.AsyncClient",
                side_effect=[current_client, historical_client],
            ),
        ):
            current = self._post_chat({"text": "现在上海天气怎么样", "web_search": True})
            self.assertEqual(current.status_code, 200, current.text)
            self.assertEqual(self.mock_converse.await_args.kwargs["weather_at"].date(), today)
            self.assertEqual(
                [source["title"] for source in current.json()["assistant_message"]["web_sources"]],
                ["当天"],
            )
            historical = self._post_chat({"text": "昨天上海天气怎么样", "web_search": True})
            self.assertEqual(historical.status_code, 200, historical.text)
            self.assertIsNone(self.mock_converse.await_args.kwargs["weather_at"])
            self.assertEqual(len(historical.json()["assistant_message"]["web_sources"]), 3)

    def test_transcribing_valid_audio_does_not_send_a_chat_message(self) -> None:
        audio = io.BytesIO()
        with wave.open(audio, "wb") as wav:
            wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
            wav.writeframes(b"\0\0" * 320)

        def provider(request: httpx.Request) -> httpx.Response:
            self.assertEqual(str(request.url), "https://api.deepseek.com/v1/tools/asr")
            self.assertEqual(request.headers["authorization"], "Bearer mock-voice-key")
            self.assertIn(b'name="file"; filename="voice.wav"', request.content)
            self.assertIn(audio.getvalue(), request.content)
            return httpx.Response(200, json={"text": "准备好了。"})

        headers = {**self.headers, "Content-Type": "audio/wav"}
        transport = httpx.MockTransport(provider)
        with (
            patch("app.main.settings.ai_api_key", "mock-voice-key"),
            patch("app.main.settings.ai_base_url", "https://api.deepseek.com/v1"),
            patch("app.speech.httpx.AsyncClient", return_value=httpx.AsyncClient(transport=transport))
            as upstream,
        ):
            self.assertEqual(self.client.post("/v1/chat/transcribe").status_code, 401)
            invalid = self.client.post("/v1/chat/transcribe", content=b"invalid", headers=headers)
            self.assertEqual(invalid.status_code, 400)
            upstream.assert_not_called()
            response = self.client.post(
                "/v1/chat/transcribe", content=audio.getvalue(), headers=headers
            )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), {"text": "准备好了。"})
        upstream.assert_called_once()
        self.mock_converse.assert_not_awaited()
        self.assertEqual(self.client.get("/v1/chat", headers=self.headers).json()["messages"], [])
    def test_attachment_only_message_is_saved_and_returns_safe_metadata(self) -> None:
        response = self._post_chat(
            {
                "text": "",
                "attachments": [
                    {
                        "kind": "image",
                        "name": "sunset.jpg",
                        "mime_type": "image/jpeg",
                        "size_bytes": len(TINY_JPEG_BYTES),
                        "preview_data": TINY_JPEG_DATA_URL,
                        "text_excerpt": None,
                    },
                    {
                        "kind": "file",
                        "name": "notes.txt",
                        "mime_type": "text/plain",
                        "size_bytes": 42,
                        "preview_data": None,
                        "text_excerpt": "今天读了《小王子》第三章。",
                    },
                ],
            }
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["user_message"]["content"], "")
        attachments = body["user_message"]["attachments"]
        self.assertEqual(len(attachments), 2)
        self.assertEqual(
            set(attachments[0]),
            {"kind", "name", "mime_type", "size_bytes", "preview_data"},
        )
        self.assertEqual(attachments[0]["preview_data"], TINY_JPEG_DATA_URL)
        self.assertIsNone(attachments[1]["preview_data"])
        self.assertNotIn("text_excerpt", attachments[1])

        with Session(self.engine) as db:
            stored = db.scalar(
                select(ChatMessage).where(ChatMessage.role == "user")
            )
            self.assertIsNotNone(stored)
            self.assertEqual(stored.content, "")
            raw = json.loads(stored.attachments_json)
            self.assertEqual(raw[1]["text_excerpt"], "今天读了《小王子》第三章。")
            safe = message_to_dict(stored)
            self.assertEqual(
                set(safe["attachments"][1]),
                {"kind", "name", "mime_type", "size_bytes", "preview_data"},
            )
            self.assertNotIn("text_excerpt", safe["attachments"][1])
            self.assertEqual(
                message_to_dict(stored, include_attachments=False)["attachments"],
                [],
            )

        self.mock_converse.assert_awaited_once()
        context = self.mock_converse.await_args.args[1]
        last_user = context[-1]
        self.assertEqual(last_user["role"], "user")
        self.assertIn("用户附了照片", last_user["content"])
        self.assertIn("sunset.jpg", last_user["content"])
        self.assertIn("你看不到画面", last_user["content"])
        self.assertIn("不能假装看过", last_user["content"])
        self.assertIn("今天读了《小王子》第三章。", last_user["content"])
        self.assertNotIn(TINY_JPEG_DATA_URL, last_user["content"])
        self.assertNotIn("data:image", last_user["content"])

        history = self.client.get("/v1/chat", headers=self.headers)
        self.assertEqual(history.status_code, 200)
        user_message = next(
            item for item in history.json()["messages"] if item["role"] == "user"
        )
        self.assertEqual(len(user_message["attachments"]), 2)
        self.assertNotIn("text_excerpt", user_message["attachments"][1])

    def test_script_and_invalid_data_urls_are_rejected(self) -> None:
        cases = [
            (
                "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
                "只支持 JPEG、PNG 或 WebP",
            ),
            (
                "data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+",
                "只支持 JPEG、PNG 或 WebP",
            ),
            ("javascript:alert(1)", "data:image/jpeg"),
            (
                "data:image/png;base64,"
                + base64.b64encode(b"<script>alert(1)</script>").decode("ascii"),
                "不允许的脚本内容",
            ),
            ("data:image/png;base64,not-base64!!", "有效的 base64"),
        ]
        for preview_data, expected in cases:
            with self.subTest(preview_data=preview_data[:40]):
                response = self._post_chat(
                    {
                        "text": "",
                        "attachments": [
                            {
                                "kind": "image",
                                "name": "attack.png",
                                "mime_type": "image/png",
                                "size_bytes": 12,
                                "preview_data": preview_data,
                            }
                        ],
                    }
                )
                self.assertEqual(response.status_code, 422, response.text)
                payload_text = json.dumps(response.json(), ensure_ascii=False)
                self.assertIn(expected, payload_text)

        self.mock_converse.assert_not_awaited()
        with Session(self.engine) as db:
            self.assertEqual(
                len(db.scalars(select(ChatMessage)).all()),
                0,
            )

    def test_preview_and_excerpt_limits_are_enforced(self) -> None:
        response = self._post_chat(
            {
                "text": "",
                "attachments": [
                    {
                        "kind": "image",
                        "name": "huge.png",
                        "mime_type": "image/png",
                        "size_bytes": 12,
                        "preview_data": "data:image/png;base64,"
                        + "A" * MAX_PREVIEW_DATA_CHARS,
                    }
                ],
            }
        )
        self.assertEqual(response.status_code, 422)
        self.assertIn(
            "图片预览数据过长",
            json.dumps(response.json(), ensure_ascii=False),
        )

        response = self._post_chat(
            {
                "text": "",
                "attachments": [
                    {
                        "kind": "file",
                        "name": "huge.txt",
                        "mime_type": "text/plain",
                        "size_bytes": 12,
                        "text_excerpt": "x" * (MAX_TEXT_EXCERPT_CHARS + 1),
                    }
                ],
            }
        )
        self.assertEqual(response.status_code, 422)
        self.assertIn(
            "文本摘录不能超过 20000 个字符",
            json.dumps(response.json(), ensure_ascii=False),
        )

    def test_text_and_attachments_cannot_both_be_empty_and_max_three(self) -> None:
        empty = self._post_chat({"text": "   ", "attachments": []})
        self.assertEqual(empty.status_code, 422)
        self.assertIn(
            "请输入文字或添加附件",
            json.dumps(empty.json(), ensure_ascii=False),
        )

        attachment = {
            "kind": "file",
            "name": "note.txt",
            "mime_type": "text/plain",
            "size_bytes": 4,
            "text_excerpt": "内容",
        }
        too_many = self._post_chat(
            {"text": "", "attachments": [attachment] * 4}
        )
        self.assertEqual(too_many.status_code, 422)
        self.assertIn(
            "最多只能添加 3 个附件",
            json.dumps(too_many.json(), ensure_ascii=False),
        )

    def test_chat_uses_memory_book_and_yesterday_diary_content(self) -> None:
        today = current_logical_date()
        yesterday = (today - timedelta(days=1)).isoformat()
        with Session(self.engine) as db:
            db.add_all(
                [
                    MemoryBook(
                        user_id=41,
                        content_json=json.dumps(
                            {
                                "summary": "用户正在做 AI 日记应用。",
                                "facts": ["在做 AI 日记应用"],
                                "habits": ["傍晚散步"],
                                "preferences": [],
                                "people": [],
                                "projects": ["AI 日记应用"],
                                "emotional": [],
                                "boundaries": [],
                                "recent": [],
                            },
                            ensure_ascii=False,
                        ),
                        source_days=1,
                    ),
                    Diary(
                        user_id=41,
                        logical_date=yesterday,
                        title="傍晚的河边",
                        content="昨天傍晚沿着河边走了很久，风很凉。",
                        summary="沿河散步",
                        memory_summary="傍晚沿河散步，风很凉。",
                        mood="松弛",
                        tags_json='["散步"]',
                        source="ai",
                    ),
                    Diary(
                        user_id=41,
                        logical_date=today.isoformat(),
                        title="今天还没整理的记录",
                        content="今天的内容不应提前进入昨天的上下文。",
                        summary="今天",
                        memory_summary="今天不应出现。",
                        mood="平静",
                        tags_json="[]",
                        source="ai",
                    ),
                ]
            )
            db.commit()

        response = self._post_chat(
            {"text": "今天想接着说说 AI 日记应用", "attachments": []}
        )
        self.assertEqual(response.status_code, 200, response.text)
        memory_context = self.mock_converse.await_args.kwargs["memory_context"]
        self.assertIn("【记忆本】", memory_context)
        self.assertIn("在做 AI 日记应用", memory_context)
        self.assertIn("【最近日记】", memory_context)
        self.assertIn("傍晚沿着河边走了很久", memory_context)
        self.assertNotIn("今天不应出现", memory_context)

    def test_user_attachment_quota_rejects_oversized_accumulation(self) -> None:
        payload = {
            "text": "",
            "attachments": [
                {
                    "kind": "image",
                    "name": "sunset.jpg",
                    "mime_type": "image/jpeg",
                    "size_bytes": len(TINY_JPEG_BYTES),
                    "preview_data": TINY_JPEG_DATA_URL,
                }
            ],
        }
        with patch("app.main.MAX_USER_ATTACHMENT_CHARS", 100):
            response = self._post_chat(payload)
        self.assertEqual(response.status_code, 413, response.text)
        self.assertIn(
            "附件空间已满",
            json.dumps(response.json(), ensure_ascii=False),
        )
        self.mock_converse.assert_not_awaited()
        with Session(self.engine) as db:
            self.assertEqual(
                len(db.scalars(select(ChatMessage)).all()),
                0,
            )

    def test_expired_image_previews_are_pruned_but_metadata_remains(self) -> None:
        day = current_logical_date().isoformat()
        with Session(self.engine) as db:
            message = ChatMessage(
                user_id=41,
                logical_date=day,
                role="user",
                content="一张旧照片",
                attachments_json=json.dumps(
                    [
                        {
                            "kind": "image",
                            "name": "old.jpg",
                            "mime_type": "image/jpeg",
                            "size_bytes": len(TINY_JPEG_BYTES),
                            "preview_data": TINY_JPEG_DATA_URL,
                        },
                        {
                            "kind": "file",
                            "name": "old.txt",
                            "mime_type": "text/plain",
                            "size_bytes": 10,
                            "text_excerpt": "保留这段文字",
                        },
                    ],
                    ensure_ascii=False,
                ),
                created_at=datetime.utcnow() - timedelta(days=31),
            )
            db.add(message)
            db.commit()

            changed = prune_expired_attachment_previews(
                db,
                user_id=41,
                retention_days=30,
            )
            self.assertEqual(changed, 1)
            db.refresh(message)
            stored = json.loads(message.attachments_json)
            self.assertNotIn("preview_data", stored[0])
            self.assertEqual(stored[0]["name"], "old.jpg")
            self.assertEqual(stored[1]["text_excerpt"], "保留这段文字")

    def test_chat_history_preview_response_has_a_hard_budget(self) -> None:
        response = self._post_chat(
            {
                "text": "",
                "attachments": [
                    {
                        "kind": "image",
                        "name": "budget.jpg",
                        "mime_type": "image/jpeg",
                        "size_bytes": len(TINY_JPEG_BYTES),
                        "preview_data": TINY_JPEG_DATA_URL,
                    }
                ],
            }
        )
        self.assertEqual(response.status_code, 200, response.text)

        with patch("app.main.MAX_CHAT_PREVIEW_RESPONSE_CHARS", 1):
            history = self.client.get("/v1/chat", headers=self.headers)
        self.assertEqual(history.status_code, 200)
        body = history.json()
        self.assertTrue(body["previews_truncated"])
        user_message = next(
            item for item in body["messages"] if item["role"] == "user"
        )
        attachment = user_message["attachments"][0]
        self.assertIsNone(attachment["preview_data"])
        self.assertTrue(attachment["preview_omitted"])
        self.assertEqual(attachment["name"], "budget.jpg")

    def test_ai_context_ignores_assistant_attachments_and_preview_bytes(self) -> None:
        day = current_logical_date().isoformat()
        assistant_preview = TINY_JPEG_DATA_URL
        with Session(self.engine) as db:
            db.add(
                ChatMessage(
                    user_id=41,
                    logical_date=day,
                    role="assistant",
                    content="我好像看到了照片。",
                    attachments_json=json.dumps(
                        [
                            {
                                "kind": "image",
                                "name": "assistant.jpg",
                                "mime_type": "image/jpeg",
                                "size_bytes": 12,
                                "preview_data": assistant_preview,
                                "text_excerpt": "助手附件的秘密",
                            }
                        ],
                        ensure_ascii=False,
                    ),
                )
            )
            db.commit()

        response = self._post_chat(
            {
                "text": "把文件发你。",
                "attachments": [
                    {
                        "kind": "file",
                        "name": "user.txt",
                        "mime_type": "text/plain",
                        "size_bytes": 12,
                        "text_excerpt": "这是用户文件里的内容",
                    }
                ],
            }
        )
        self.assertEqual(response.status_code, 200, response.text)
        context = self.mock_converse.await_args.args[1]
        flattened = json.dumps(context, ensure_ascii=False)
        self.assertIn("这是用户文件里的内容", flattened)
        self.assertNotIn("助手附件的秘密", flattened)
        self.assertNotIn(assistant_preview, flattened)


class ChatMessageMigrationTests(unittest.TestCase):
    def test_legacy_chat_table_gains_attachments_column_without_data_loss(self) -> None:
        engine = create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE TABLE chat_messages ("
                "id INTEGER PRIMARY KEY, "
                "user_id INTEGER NOT NULL, "
                "logical_date VARCHAR(10) NOT NULL, "
                "role VARCHAR(16) NOT NULL, "
                "content TEXT NOT NULL, "
                "created_at DATETIME NOT NULL"
                ")"
            )
            connection.exec_driver_sql(
                "INSERT INTO chat_messages "
                "(id, user_id, logical_date, role, content, created_at) "
                "VALUES (7, 1, '2026-01-18', 'user', '旧消息', "
                "'2026-01-18 10:00:00')"
            )

        with patch.object(database, "engine", engine):
            database.run_schema_migrations()
            database.run_schema_migrations()

        with engine.connect() as connection:
            columns = {
                row[1]: row
                for row in connection.exec_driver_sql(
                    "PRAGMA table_info(chat_messages)"
                )
            }
            self.assertIn("attachments_json", columns)
            column = columns["attachments_json"]
            self.assertEqual(column[2], "TEXT")
            self.assertEqual(column[3], 1)
            self.assertEqual(column[4], "'[]'")
            row = connection.exec_driver_sql(
                "SELECT content, attachments_json FROM chat_messages WHERE id = 7"
            ).one()
            self.assertEqual((row[0], row[1]), ("旧消息", "[]"))

        with Session(engine) as db:
            legacy = db.scalar(select(ChatMessage).where(ChatMessage.id == 7))
            self.assertIsNotNone(legacy)
            self.assertEqual(legacy.content, "旧消息")
            self.assertEqual(legacy.attachments_json, "[]")
            self.assertEqual(legacy.web_sources, [])


class DiaryAttachmentMaterialTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(self.engine.dispose)
        database.Base.metadata.create_all(self.engine)
        with Session(self.engine) as db:
            db.add(
                User(
                    id=51,
                    email="diary-attachments@example.com",
                    nickname="小树",
                    password_hash="unused",
                    ai_quota_tokens=100_000,
                )
            )
            db.commit()

    def test_diary_uses_user_attachments_only_and_never_pretends_to_see_images(
        self,
    ) -> None:
        day = "2026-01-18"
        user_attachments = json.dumps(
            [
                {
                    "kind": "image",
                    "name": "photo.jpg",
                    "mime_type": "image/jpeg",
                    "size_bytes": 123,
                    "preview_data": TINY_JPEG_DATA_URL,
                },
                {
                    "kind": "file",
                    "name": "notes.txt",
                    "mime_type": "text/plain",
                    "size_bytes": 30,
                    "text_excerpt": "傍晚在河边走了很久。",
                },
            ],
            ensure_ascii=False,
        )
        assistant_attachments = json.dumps(
            [
                {
                    "kind": "file",
                    "name": "assistant.txt",
                    "mime_type": "text/plain",
                    "size_bytes": 12,
                    "text_excerpt": "助手附件不应进入日记素材",
                }
            ],
            ensure_ascii=False,
        )
        with Session(self.engine) as db:
            db.add_all(
                [
                    ChatMessage(
                        user_id=51,
                        logical_date=day,
                        role="user",
                        content="",
                        attachments_json=user_attachments,
                    ),
                    ChatMessage(
                        user_id=51,
                        logical_date=day,
                        role="assistant",
                        content="助手回复不应进入日记素材",
                        attachments_json=assistant_attachments,
                    ),
                    ChatMessage(
                        user_id=51,
                        logical_date=day,
                        role="user",
                        content="   ",
                        attachments_json="[]",
                    ),
                ]
            )
            db.commit()

        draft = {
            "title": "河边",
            "content": "傍晚在河边走了很久。",
            "summary": "傍晚散步。",
            "memory": "喜欢傍晚散步。",
            "memo": "下次带瓶水。",
            "emotion_keywords": ["松弛", "小确幸"],
            "mood": "平静",
            "tags": ["散步"],
        }
        mock_generate = self.enterContext(
            patch(
                "app.services.generate_diary",
                AsyncMock(
                    return_value=(
                        draft,
                        AIResult(
                            "",
                            "mock-model",
                            {"total_tokens": 12},
                        ),
                    )
                ),
            )
        )
        with Session(self.engine, expire_on_commit=False) as db:
            user = db.get(User, 51)
            diary = asyncio.run(
                generate_diary_for_day(db, user, day, append=True)
            )
            self.assertEqual(diary.title, "河边")
            self.assertEqual(diary.memo, "下次带瓶水。")
            self.assertEqual(diary.emotion_keywords_json, '["松弛", "小确幸"]')

        mock_generate.assert_awaited_once()
        transcript = mock_generate.await_args.args[2]
        self.assertIn("用户附了一张照片（文件名：photo.jpg）", transcript)
        self.assertIn("无法识别画面", transcript)
        self.assertIn("不能编造照片内容", transcript)
        self.assertIn("用户附了一个文本文件（文件名：notes.txt）", transcript)
        self.assertIn("傍晚在河边走了很久。", transcript)
        self.assertNotIn("助手回复不应进入日记素材", transcript)
        self.assertNotIn("助手附件不应进入日记素材", transcript)
        self.assertNotIn(TINY_JPEG_DATA_URL, transcript)


if __name__ == "__main__":
    unittest.main()
