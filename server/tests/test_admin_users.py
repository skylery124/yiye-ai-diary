from __future__ import annotations

import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import database
from app.ai_client import AIResult
from app.main import app
from app.models import AiUsage, ChatMessage, Diary, MemoryBook, User
from app.security import create_admin_token, create_user_token


class AdminUserTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(self.engine.dispose)
        database.Base.metadata.create_all(self.engine)
        with Session(self.engine) as db:
            db.add_all(
                [
                    User(
                        id=31,
                        email="admin-view@example.com",
                        nickname="小树",
                        password_hash="unused",
                        persona_json='{"name":"小屿","preset":"clear","note":"记得我的习惯","directness":70}',
                        ai_quota_tokens=100_000,
                    ),
                    User(
                        id=32,
                        email="other@example.com",
                        nickname="另一位",
                        password_hash="unused",
                    ),
                ]
            )
            db.add_all(
                [
                    ChatMessage(
                        user_id=31,
                        logical_date="2026-01-18",
                        role="user",
                        content="今天去图书馆借了两本书",
                    ),
                    ChatMessage(
                        user_id=31,
                        logical_date="2026-01-18",
                        role="assistant",
                        content="听起来是很安静的一天。",
                    ),
                    Diary(
                        user_id=31,
                        logical_date="2026-01-18",
                        title="借书",
                        content="午后去了图书馆，借了两本书。",
                        summary="安静地借书。",
                        memory_summary="喜欢去图书馆。",
                        mood="平静",
                        tags_json='["阅读"]',
                        source="ai",
                    ),
                    Diary(
                        user_id=31,
                        logical_date="2026-01-19",
                        title="手写的一页",
                        content="晚上写了一小段。",
                        summary="",
                        mood="温暖",
                        tags_json="[]",
                        source="manual",
                    ),
                    AiUsage(
                        user_id=31,
                        operation="chat",
                        model="test-model",
                        prompt_tokens=800,
                        completion_tokens=400,
                        total_tokens=1200,
                        success=True,
                    ),
                    AiUsage(
                        user_id=31,
                        operation="chat",
                        model="test-model",
                        total_tokens=0,
                        success=False,
                        error="upstream timeout",
                    ),
                ]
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
        self.admin = {"Authorization": f"Bearer {create_admin_token()}"}
        self.user = {"Authorization": f"Bearer {create_user_token(31)}"}

    def test_admin_user_detail_exposes_quota_chats_and_memory_summaries(self) -> None:
        users = self.client.get("/admin-api/users?q=admin-view", headers=self.admin)
        self.assertEqual(users.status_code, 200)
        item = users.json()["items"][0]
        self.assertEqual(
            (
                item["quota"]["quota_tokens"],
                item["quota"]["used_tokens"],
                item["quota"]["remaining_tokens"],
            ),
            (100_000, 1200, 98_800),
        )
        self.assertEqual(
            (item["ai_diary_count"], item["manual_diary_count"]), (1, 1)
        )
        self.assertEqual(
            (item["user_message_count"], item["assistant_message_count"]), (1, 1)
        )

        detail = self.client.get("/admin-api/users/31", headers=self.admin)
        self.assertEqual(detail.status_code, 200)
        payload = detail.json()
        self.assertEqual(payload["user"]["persona"]["name"], "小屿")
        self.assertEqual(payload["stats"]["ai_error_count"], 1)
        self.assertEqual(payload["stats"]["chat_day_count"], 1)
        self.assertEqual(payload["quota"]["used_tokens"], 1200)
        self.assertEqual(payload["usage_by_operation"][0]["total_tokens"], 1200)

        chats = self.client.get(
            "/admin-api/users/31/chats?q=图书馆", headers=self.admin
        )
        self.assertEqual(chats.status_code, 200)
        self.assertEqual(chats.json()["total"], 1)
        self.assertEqual(
            chats.json()["items"][0]["content"], "今天去图书馆借了两本书"
        )

        diaries = self.client.get("/admin-api/users/31/diaries", headers=self.admin)
        self.assertEqual(diaries.status_code, 200)
        self.assertEqual(diaries.json()["total"], 2)
        memories = [item["memory_summary"] for item in diaries.json()["items"]]
        self.assertIn("喜欢去图书馆。", memories)

        usage = self.client.get("/admin-api/users/31/usage", headers=self.admin)
        self.assertEqual(usage.status_code, 200)
        self.assertEqual(usage.json()["total"], 2)

    def test_memory_book_api_profile_stats_and_admin_detail(self) -> None:
        with Session(self.engine) as db:
            db.add(
                MemoryBook(
                    user_id=31,
                    content_json=(
                        '{"summary":"用户在做 AI 日记应用。",'
                        '"facts":["在做 AI 日记应用"],'
                        '"habits":["傍晚散步"],'
                        '"preferences":[],"people":[],"projects":[],'
                        '"emotional":[],"boundaries":[],"recent":[]}'
                    ),
                    char_count=42,
                    source_days=1,
                    version=1,
                    last_diary_date="2026-01-18",
                )
            )
            db.commit()

        memory = self.client.get("/v1/memory", headers=self.user)
        self.assertEqual(memory.status_code, 200, memory.text)
        payload = memory.json()["memory"]
        self.assertTrue(payload["has_content"])
        self.assertIn("在做 AI 日记应用", payload["facts"])

        profile = self.client.get("/v1/profile", headers=self.user)
        self.assertEqual(profile.status_code, 200)
        memory_stats = profile.json()["memory"]
        self.assertTrue(memory_stats["has_book"])
        self.assertGreater(memory_stats["book_chars"], 0)

        admin_detail = self.client.get("/admin-api/users/31", headers=self.admin)
        self.assertEqual(admin_detail.status_code, 200, admin_detail.text)
        book = admin_detail.json()["memory_book"]
        self.assertTrue(book["has_content"])
        self.assertIn("在做 AI 日记应用", book["facts"])

    def test_memory_refresh_endpoint_curates_and_records_usage(self) -> None:
        curated = {
            "summary": "用户喜欢图书馆和安静的阅读时间。",
            "facts": ["常去图书馆"],
            "habits": ["午后阅读"],
            "preferences": ["安静的地方"],
            "people": [],
            "projects": [],
            "emotional": [],
            "boundaries": [],
            "recent": [{"date": "2026-01-19", "note": "写了一段日记"}],
        }
        result = AIResult(
            "",
            "memory-model",
            {"prompt_tokens": 80, "completion_tokens": 40, "total_tokens": 120},
        )
        with patch(
            "app.memory.curate_memory_book",
            AsyncMock(return_value=(curated, result)),
        ):
            refreshed = self.client.post(
                "/v1/memory/refresh",
                headers=self.user,
            )
        self.assertEqual(refreshed.status_code, 200, refreshed.text)
        payload = refreshed.json()
        self.assertTrue(payload["updated"])
        self.assertEqual(payload["memory"]["summary"], curated["summary"])
        self.assertIn("常去图书馆", payload["memory"]["facts"])
        self.assertEqual(payload["memory"]["version"], 1)

        with Session(self.engine) as db:
            usage = db.scalar(
                select(AiUsage).where(
                    AiUsage.user_id == 31,
                    AiUsage.operation == "memory_update",
                )
            )
            self.assertIsNotNone(usage)
            self.assertEqual(usage.total_tokens, 120)

    def test_admin_can_adjust_quota_and_quota_gate_stops_new_chat(self) -> None:
        changed = self.client.patch(
            "/admin-api/users/31/quota",
            json={"quota_tokens": 1200},
            headers=self.admin,
        )
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(changed.json()["quota"]["remaining_tokens"], 0)

        blocked = self.client.post(
            "/v1/chat", json={"text": "还能继续聊吗"}, headers=self.user
        )
        self.assertEqual(blocked.status_code, 402)
        self.assertIn("额度已用完", blocked.json()["detail"])

        with Session(self.engine) as db:
            self.assertEqual(
                len(
                    db.scalars(
                        select(ChatMessage).where(ChatMessage.user_id == 31)
                    ).all()
                ),
                2,
            )

        self.client.patch(
            "/admin-api/users/31/quota",
            json={"quota_tokens": 101_200},
            headers=self.admin,
        )
        result = AIResult(
            "额度恢复后可以继续。",
            "test-model",
            {"prompt_tokens": 6, "completion_tokens": 4, "total_tokens": 10},
        )
        with patch("app.main.converse", AsyncMock(return_value=result)):
            replied = self.client.post(
                "/v1/chat", json={"text": "还能继续聊吗"}, headers=self.user
            )
        self.assertEqual(replied.status_code, 200)
        self.assertEqual(replied.json()["assistant_message"]["content"], result.text)

    def test_registration_receives_default_quota(self) -> None:
        registered = self.client.post(
            "/v1/auth/register",
            json={
                "email": "new-quota@example.com",
                "password": "password-123",
                "nickname": "新用户",
            },
        )
        self.assertEqual(registered.status_code, 200)
        token = registered.json()["token"]

        profile = self.client.get(
            "/v1/profile",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(profile.status_code, 200)
        self.assertEqual(
            profile.json()["quota"],
            {
                "quota_tokens": 100_000,
                "used_tokens": 0,
                "remaining_tokens": 100_000,
                "over_quota_tokens": 0,
                "usage_percent": 0.0,
            },
        )

    def test_diary_generation_returns_402_when_quota_is_exhausted(self) -> None:
        with Session(self.engine) as db:
            db.add(
                ChatMessage(
                    user_id=31,
                    logical_date="2026-01-19",
                    role="user",
                    content="晚上写了一小段，准备早点睡。",
                )
            )
            db.commit()

        self.client.patch(
            "/admin-api/users/31/quota",
            json={"quota_tokens": 1200},
            headers=self.admin,
        )

        generated = self.client.post(
            "/v1/diaries/2026-01-19/entries/generate",
            headers=self.user,
        )
        self.assertEqual(generated.status_code, 402)
        self.assertIn("额度已用完", generated.json()["detail"])

        with Session(self.engine) as db:
            diaries = db.scalars(
                select(Diary).where(
                    Diary.user_id == 31,
                    Diary.logical_date == "2026-01-19",
                )
            ).all()
        self.assertEqual([item.source for item in diaries], ["manual"])


class UserQuotaMigrationTests(unittest.TestCase):
    def test_legacy_users_receive_default_quota(self) -> None:
        engine = create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE TABLE users ("
                "id INTEGER PRIMARY KEY, "
                "email VARCHAR(320) NOT NULL, "
                "password_hash VARCHAR(512) NOT NULL, "
                "nickname VARCHAR(40) NOT NULL, "
                "persona_json TEXT NOT NULL DEFAULT '{}', "
                "is_active BOOLEAN NOT NULL DEFAULT 1, "
                "created_at DATETIME NOT NULL, "
                "last_login_at DATETIME"
                ")"
            )
            connection.exec_driver_sql(
                "INSERT INTO users "
                "(id, email, password_hash, nickname, created_at) "
                "VALUES (9, 'legacy@example.com', 'unused', '旧用户', "
                "'2026-01-01 00:00:00')"
            )

        with patch.object(database, "engine", engine):
            database.run_schema_migrations()
            database.run_schema_migrations()

        with engine.connect() as connection:
            quota = connection.exec_driver_sql(
                "SELECT ai_quota_tokens FROM users WHERE id = 9"
            ).scalar_one()
        self.assertEqual(quota, 100_000)


if __name__ == "__main__":
    unittest.main()
