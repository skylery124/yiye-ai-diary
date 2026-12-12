from __future__ import annotations

import unittest
from datetime import timedelta
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import database
from app.ai_client import AIResult, AIServiceError
from app.ai_config import (
    AIConfigError,
    decrypt_api_key,
    resolve_ai_config,
    validate_ai_base_url,
)
from app.config import settings
from app.main import app
from app.models import AiUsage, ChatMessage, Diary, User
from app.security import create_admin_token, create_user_token
from app.services import quota_snapshot, used_tokens_for_user
from app.time_utils import current_logical_date


def _fake_validate_base_url(value: str, *, resolve_dns: bool = True) -> str:
    del resolve_dns
    return value.rstrip("/")


class AIConfigApiTests(unittest.TestCase):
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
                        id=61,
                        email="ai-owner@example.com",
                        nickname="自带钥匙",
                        password_hash="unused",
                        ai_quota_tokens=0,
                    ),
                    User(
                        id=62,
                        email="ai-other@example.com",
                        nickname="另一个人",
                        password_hash="unused",
                        ai_quota_tokens=10_000,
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
        self.headers = {"Authorization": f"Bearer {create_user_token(61)}"}
        self.other_headers = {"Authorization": f"Bearer {create_user_token(62)}"}

    def _save_config(
        self,
        *,
        api_key: str = "sk-personal-secret-628bd",
        chat_model: str = "deepseek-chat",
        summary_model: str = "deepseek-chat",
    ):
        payload = {
            "provider": "deepseek",
            "api_key": api_key,
            "base_url": "https://api.deepseek.com/v1",
            "chat_model": chat_model,
            "summary_model": summary_model,
        }
        with patch(
            "app.main.validate_ai_base_url",
            side_effect=_fake_validate_base_url,
        ):
            return self.client.put(
                "/v1/profile/ai",
                json=payload,
                headers=self.headers,
            )

    def test_key_is_encrypted_and_never_returned_by_api(self) -> None:
        secret = "sk-personal-secret-628bd"
        saved = self._save_config(api_key=secret)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertNotIn(secret, saved.text)
        summary = saved.json()["ai"]
        self.assertEqual(
            (summary["source"], summary["provider_id"], summary["key_hint"]),
            ("user", "deepseek", "••••28bd"),
        )

        profile = self.client.get("/v1/profile", headers=self.headers)
        self.assertEqual(profile.status_code, 200)
        self.assertNotIn(secret, profile.text)
        self.assertEqual(profile.json()["ai"]["source"], "user")

        with Session(self.engine) as db:
            user = db.get(User, 61)
            self.assertNotEqual(user.ai_api_key_encrypted, secret)
            self.assertNotIn(secret, user.ai_api_key_encrypted)
            self.assertEqual(decrypt_api_key(user.ai_api_key_encrypted), secret)

        listing = self.client.get("/v1/profile/ai", headers=self.headers)
        self.assertEqual(listing.status_code, 200)
        self.assertNotIn(secret, listing.text)
        self.assertTrue(listing.json()["providers"])

    def test_blank_key_on_update_keeps_existing_secret(self) -> None:
        secret = "sk-keep-existing-9384"
        self.assertEqual(self._save_config(api_key=secret).status_code, 200)
        updated = self._save_config(
            api_key="",
            chat_model="deepseek-reasoner",
            summary_model="deepseek-chat",
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        with Session(self.engine) as db:
            user = db.get(User, 61)
            self.assertEqual(decrypt_api_key(user.ai_api_key_encrypted), secret)
            self.assertEqual(user.ai_chat_model, "deepseek-reasoner")

        rejected = self.client.put(
            "/v1/profile/ai",
            json={
                "provider": "deepseek",
                "api_key": "",
                "base_url": "https://api.deepseek.com/v1",
                "chat_model": "deepseek-chat",
                "summary_model": "deepseek-chat",
            },
            headers=self.other_headers,
        )
        self.assertEqual(rejected.status_code, 422)

    def test_blank_key_cannot_follow_a_changed_endpoint(self) -> None:
        self.assertEqual(self._save_config().status_code, 200)
        changed = {
            "provider": "openai",
            "api_key": "",
            "base_url": "https://api.openai.com/v1",
            "chat_model": "gpt-4.1-mini",
            "summary_model": "gpt-4.1-mini",
        }
        with patch(
            "app.main.validate_ai_base_url",
            side_effect=_fake_validate_base_url,
        ):
            response = self.client.put(
                "/v1/profile/ai",
                json=changed,
                headers=self.headers,
            )
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIn("重新填写 API Key", response.text)
        with Session(self.engine) as db:
            user = db.get(User, 61)
            self.assertEqual(user.ai_provider, "deepseek")
            self.assertEqual(user.ai_base_url, "https://api.deepseek.com/v1")

    def test_validation_error_does_not_echo_api_key(self) -> None:
        secret = "sk-sensitive value 7712"
        response = self.client.post(
            "/v1/profile/ai/test",
            json={
                "provider": "deepseek",
                "api_key": secret,
                "base_url": "https://api.deepseek.com/v1",
                "chat_model": "deepseek-chat",
                "summary_model": "deepseek-chat",
            },
            headers=self.headers,
        )
        self.assertEqual(response.status_code, 422, response.text)
        self.assertNotIn("sk-sensitive", response.text)
        self.assertNotIn("value 7712", response.text)

    def test_delete_restores_server_ai_without_exposing_server_key(self) -> None:
        self.assertEqual(self._save_config().status_code, 200)
        with patch.object(settings, "ai_api_key", "sk-server-private-7721"), patch.object(
            settings, "ai_base_url", "https://api.deepseek.com/v1"
        ), patch.object(settings, "ai_chat_model", "server-chat"), patch.object(
            settings, "ai_summary_model", "server-summary"
        ):
            deleted = self.client.delete("/v1/profile/ai", headers=self.headers)
            self.assertEqual(deleted.status_code, 200, deleted.text)
            self.assertNotIn("sk-server-private-7721", deleted.text)
            summary = deleted.json()["ai"]
            self.assertEqual(
                (summary["source"], summary["provider_id"], summary["model"]),
                ("server", "deepseek", "server-chat"),
            )
        with Session(self.engine) as db:
            user = db.get(User, 61)
            self.assertEqual(user.ai_api_key_encrypted, "")
            self.assertIsNone(user.ai_last_test_at)

    def test_personal_key_skips_server_quota_and_records_user_billing(self) -> None:
        self.assertEqual(self._save_config(chat_model="personal-model").status_code, 200)
        result = AIResult(
            "好，我在。",
            "personal-model",
            {"prompt_tokens": 7, "completion_tokens": 3, "total_tokens": 10},
        )
        with Session(self.engine) as db:
            self.assertEqual(quota_snapshot(db, db.get(User, 61))["remaining_tokens"], 0)

        with patch("app.main.converse", AsyncMock(return_value=result)) as mocked:
            replied = self.client.post(
                "/v1/chat",
                json={"text": "额度为零还能聊吗"},
                headers=self.headers,
            )
        self.assertEqual(replied.status_code, 200, replied.text)
        ai_config = mocked.await_args.kwargs["ai_config"]
        self.assertEqual(
            (ai_config.source, ai_config.chat_model), ("user", "personal-model")
        )
        with Session(self.engine) as db:
            usage = db.scalar(
                select(AiUsage).where(
                    AiUsage.user_id == 61,
                    AiUsage.operation == "chat",
                )
            )
            self.assertEqual((usage.billing_source, usage.total_tokens), ("user", 10))
            self.assertEqual(used_tokens_for_user(db, 61), 0)
            self.assertEqual(
                quota_snapshot(db, db.get(User, 61))["remaining_tokens"], 0
            )

    def test_user_config_takes_priority_over_server_config(self) -> None:
        self.assertEqual(
            self._save_config(chat_model="personal-chat").status_code,
            200,
        )
        with patch.object(settings, "ai_api_key", "sk-server-priority-4444"), patch.object(
            settings, "ai_chat_model", "server-chat"
        ), patch.object(settings, "ai_summary_model", "server-summary"):
            with Session(self.engine) as db:
                config = resolve_ai_config(db.get(User, 61))
                self.assertIsNotNone(config)
                self.assertEqual(
                    (
                        config.source,
                        config.chat_model,
                        config.summary_model,
                        config.api_key,
                    ),
                    (
                        "user",
                        "personal-chat",
                        "deepseek-chat",
                        "sk-personal-secret-628bd",
                    ),
                )

    def test_personal_key_allows_diary_generation_when_server_quota_is_zero(self) -> None:
        self.assertEqual(self._save_config().status_code, 200)
        today = current_logical_date().isoformat()
        with Session(self.engine) as db:
            db.add(
                ChatMessage(
                    user_id=61,
                    logical_date=today,
                    role="user",
                    content="今天在楼下吃了一碗牛肉面。",
                )
            )
            db.commit()
        draft = {
            "title": "一碗牛肉面",
            "content": "今天在楼下吃了一碗牛肉面。",
            "summary": "吃了一碗牛肉面。",
            "memory": "",
            "memo": "",
            "emotion_keywords": ["松弛"],
            "mood": "平静",
            "tags": ["牛肉面"],
        }
        result = AIResult(
            "",
            "deepseek-chat",
            {"prompt_tokens": 8, "completion_tokens": 4, "total_tokens": 12},
        )
        with patch(
            "app.services.generate_diary",
            AsyncMock(return_value=(draft, result)),
        ) as mocked:
            response = self.client.post(
                f"/v1/diaries/{today}/entries/generate",
                headers=self.headers,
            )
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(
            mocked.await_args.kwargs["ai_config"].source,
            "user",
        )
        with Session(self.engine) as db:
            usage = db.scalar(
                select(AiUsage).where(
                    AiUsage.user_id == 61,
                    AiUsage.operation == "diary_generate",
                )
            )
            self.assertEqual(usage.billing_source, "user")
            self.assertEqual(quota_snapshot(db, db.get(User, 61))["used_tokens"], 0)

    def test_test_connection_uses_saved_key_and_persists_status(self) -> None:
        self.assertEqual(self._save_config().status_code, 200)
        result = AIResult("OK", "deepseek-chat", {"total_tokens": 2})
        payload = {
            "provider": "deepseek",
            "api_key": "",
            "base_url": "https://api.deepseek.com/v1",
            "chat_model": "deepseek-chat",
            "summary_model": "deepseek-chat",
        }
        with patch(
            "app.main.validate_ai_base_url",
            side_effect=_fake_validate_base_url,
        ), patch(
            "app.main.test_ai_connection",
            AsyncMock(return_value=result),
        ) as tested:
            response = self.client.post(
                "/v1/profile/ai/test",
                json=payload,
                headers=self.headers,
            )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn("sk-personal-secret-628bd", response.text)
        self.assertEqual(tested.await_args.args[0].api_key, "sk-personal-secret-628bd")
        with Session(self.engine) as db:
            user = db.get(User, 61)
            self.assertTrue(user.ai_last_test_ok)
            self.assertIn("连接成功", user.ai_last_test_message)

        payload["chat_model"] = "deepseek-reasoner"
        with patch(
            "app.main.validate_ai_base_url",
            side_effect=_fake_validate_base_url,
        ), patch(
            "app.main.test_ai_connection",
            AsyncMock(side_effect=AIServiceError("AI 服务认证失败，请检查 API Key")),
        ):
            failed = self.client.post(
                "/v1/profile/ai/test",
                json=payload,
                headers=self.headers,
            )
        self.assertEqual(failed.status_code, 502)
        with Session(self.engine) as db:
            user = db.get(User, 61)
            self.assertTrue(user.ai_last_test_ok)

    def test_admin_sees_user_ai_source_and_billing_without_key(self) -> None:
        secret = "sk-admin-hidden-7812"
        self.assertEqual(self._save_config(api_key=secret).status_code, 200)
        with Session(self.engine) as db:
            db.add_all(
                [
                    AiUsage(
                        user_id=61,
                        operation="chat",
                        model="deepseek-chat",
                        billing_source="user",
                        total_tokens=30,
                        success=True,
                    ),
                    AiUsage(
                        user_id=61,
                        operation="chat",
                        model="server-model",
                        billing_source="server",
                        total_tokens=12,
                        success=True,
                    ),
                ]
            )
            db.commit()
        admin = {"Authorization": f"Bearer {create_admin_token()}"}
        listing = self.client.get("/admin-api/users?q=ai-owner", headers=admin)
        self.assertEqual(listing.status_code, 200)
        self.assertNotIn(secret, listing.text)
        item = listing.json()["items"][0]
        self.assertEqual(item["ai_access"]["source"], "user")
        self.assertEqual(item["user_key_ai_call_count"], 1)
        self.assertEqual(item["quota"]["used_tokens"], 12)

        detail = self.client.get("/admin-api/users/61", headers=admin)
        self.assertEqual(detail.status_code, 200)
        self.assertNotIn(secret, detail.text)
        payload = detail.json()
        self.assertEqual(payload["user"]["ai_access"]["provider_id"], "deepseek")
        self.assertEqual(payload["quota"]["used_tokens"], 12)
        self.assertEqual(payload["stats"]["user_key_total_tokens"], 30)
        self.assertTrue(
            any(
                item["billing_source"] == "user" and item["total_tokens"] == 30
                for item in payload["usage_by_billing_source"]
            )
        )

        usage = self.client.get("/admin-api/users/61/usage", headers=admin)
        self.assertEqual(usage.status_code, 200)
        self.assertTrue(
            any(item["billing_source"] == "user" for item in usage.json()["items"])
        )


class AIBaseUrlValidationTests(unittest.TestCase):
    def test_private_and_unsafe_urls_are_rejected(self) -> None:
        values = [
            "http://api.deepseek.com/v1",
            "https://localhost/v1",
            "https://127.0.0.1/v1",
            "https://10.0.0.8/v1",
            "https://169.254.10.2/v1",
            "https://[::1]/v1",
            "https://user:pass@api.deepseek.com/v1",
            "https://api.deepseek.com/v1?target=x",
            "https://api.deepseek.com/v1#fragment",
            "https://api.deepseek.com:8443/v1",
            "https://api.deepseek.com/v1/../admin",
        ]
        for value in values:
            with self.subTest(value=value):
                with self.assertRaises(AIConfigError):
                    validate_ai_base_url(value)

    def test_public_dns_is_required_and_accepted(self) -> None:
        public = [(2, 1, 6, "", ("93.184.216.34", 443))]
        with patch("app.ai_config.socket.getaddrinfo", return_value=public):
            self.assertEqual(
                validate_ai_base_url("https://api.deepseek.com/v1/"),
                "https://api.deepseek.com/v1",
            )

        private = [(2, 1, 6, "", ("10.0.0.7", 443))]
        with patch("app.ai_config.socket.getaddrinfo", return_value=private):
            with self.assertRaises(AIConfigError):
                validate_ai_base_url("https://api.deepseek.com/v1")


class DiaryStatsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(self.engine.dispose)
        database.Base.metadata.create_all(self.engine)
        self.today = current_logical_date()
        with Session(self.engine) as db:
            db.add_all(
                [
                    User(
                        id=71,
                        email="stats@example.com",
                        nickname="统计",
                        password_hash="unused",
                    ),
                    User(
                        id=72,
                        email="stats-other@example.com",
                        nickname="干扰",
                        password_hash="unused",
                    ),
                ]
            )
            db.add_all(
                [
                    Diary(
                        user_id=71,
                        logical_date=self.today.isoformat(),
                        title="今天",
                        content="今天去河边走了走。",
                        mood="平静",
                        emotion_keywords_json='["松弛","小确幸"]',
                        tags_json='["河边","散步"]',
                        source="ai",
                    ),
                    Diary(
                        user_id=71,
                        logical_date=(self.today - timedelta(days=1)).isoformat(),
                        title="昨天",
                        content="昨天加班，有点累。",
                        mood="疲惫",
                        emotion_keywords_json='["微累"]',
                        tags_json='["加班","同事"]',
                        source="manual",
                    ),
                    Diary(
                        user_id=71,
                        logical_date=(self.today - timedelta(days=2)).isoformat(),
                        title="前天",
                        content="前天把书读完了。",
                        mood="开心",
                        emotion_keywords_json='["轻松"]',
                        tags_json='["阅读"]',
                        source="ai",
                    ),
                    Diary(
                        user_id=71,
                        logical_date=(self.today - timedelta(days=40)).isoformat(),
                        title="更早的一页",
                        content="上个月去了趟超市。",
                        mood="平静",
                        source="manual",
                    ),
                    Diary(
                        user_id=72,
                        logical_date=self.today.isoformat(),
                        title="别人的",
                        content="不应该被统计进来。",
                        mood="低落",
                        source="manual",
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
        self.headers = {"Authorization": f"Bearer {create_user_token(71)}"}

    def test_diary_stats_are_scoped_and_include_streak_emotions_and_months(self) -> None:
        response = self.client.get("/v1/diaries/stats", headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        same_month_count = sum(
            1
            for day in (self.today, self.today - timedelta(days=1), self.today - timedelta(days=2))
            if day.strftime("%Y-%m") == self.today.strftime("%Y-%m")
        )
        self.assertEqual(
            (
                payload["total"],
                payload["this_month"],
                payload["ai_count"],
                payload["manual_count"],
                payload["active_days"],
                payload["current_streak"],
                payload["longest_streak"],
            ),
            (4, same_month_count, 2, 2, 4, 3, 3),
        )
        self.assertEqual(
            payload["total_chars"],
            len("今天去河边走了走。")
            + len("昨天加班，有点累。")
            + len("前天把书读完了。")
            + len("上个月去了趟超市。"),
        )
        self.assertEqual(len(payload["recent_months"]), 6)
        self.assertEqual(payload["recent_months"][-1]["month"], self.today.strftime("%Y-%m"))
        self.assertEqual(payload["recent_months"][-1]["count"], same_month_count)
        self.assertTrue(
            any(item["word"] == "松弛" and item["count"] == 1 for item in payload["top_emotions"])
        )
        self.assertTrue(
            any(item["tag"] == "加班" and item["count"] == 1 for item in payload["top_tags"])
        )
        self.assertEqual(
            sum(item["count"] for item in payload["month_moods"]),
            same_month_count,
        )


if __name__ == "__main__":
    unittest.main()
