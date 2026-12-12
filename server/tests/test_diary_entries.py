from __future__ import annotations

import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import database
from app.ai_client import AIResult, NoDiaryMaterialError, _normalise_diary
from app.main import app
from app.models import ChatMessage, Diary, User
from app.security import create_user_token


class DiaryEntryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
        )
        self.addCleanup(self.engine.dispose)
        database.Base.metadata.create_all(self.engine)
        with Session(self.engine) as db:
            db.add_all([
                User(id=11, email="first@example.com", nickname="测试", password_hash="unused"),
                User(id=22, email="second@example.com", nickname="测试", password_hash="unused"),
            ])
            db.commit()

        def test_db():
            with Session(self.engine, expire_on_commit=False) as db:
                yield db

        self.enterContext(patch.dict(app.dependency_overrides, {database.get_db: test_db}))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.first = {"Authorization": f"Bearer {create_user_token(11)}"}
        self.second = {"Authorization": f"Bearer {create_user_token(22)}"}
        self.day = "2026-01-18"
        self.day_url = f"/v1/diaries/{self.day}/entries"

    def test_two_manual_entries_do_not_overwrite_and_are_scoped_by_owner(self) -> None:
        payload = {"title": "上午", "content": "去图书馆借书", "mood": "开心"}
        first = self.client.post(self.day_url, json=payload, headers=self.first)
        second = self.client.post(
            self.day_url, json={**payload, "title": "晚上", "mood": "平静"}, headers=self.first
        )
        self.assertEqual((first.status_code, second.status_code), (201, 201))
        first_id = first.json()["diary"]["id"]
        second_id = second.json()["diary"]["id"]
        self.assertNotEqual(first_id, second_id)
        day = self.client.get(self.day_url, headers=self.first).json()
        self.assertEqual([entry["title"] for entry in day["entries"]], ["晚上", "上午"])
        self.assertEqual(
            self.client.get(self.day_url, headers=self.second).json()["entries"], []
        )
        events = self.client.get("/v1/diaries/calendar?month=2026-01", headers=self.first).json()["events"]
        self.assertEqual(len(events), 1)
        self.assertEqual((events[0]["diary_count"], events[0]["moods"]), (2, ["平静", "开心"]))
        legacy = self.client.delete(f"/v1/diaries/{self.day}", headers=self.first)
        self.assertEqual(legacy.status_code, 409)
        individual = f"/v1/diaries/entries/{first_id}"
        self.assertEqual(self.client.get(individual, headers=self.second).status_code, 404)
        update = self.client.put(individual, json={**payload, "title": "晨间"}, headers=self.first)
        self.assertEqual(update.json()["diary"]["title"], "晨间")
        self.assertEqual(self.client.delete(individual, headers=self.first).status_code, 200)
        day = self.client.get(self.day_url, headers=self.first).json()
        self.assertEqual([entry["id"] for entry in day["entries"]], [second_id])

    def test_ai_entries_only_use_new_user_records_and_coexist_with_manual(self) -> None:
        manual = {"title": "手写", "content": "一小段", "mood": "平静"}
        self.client.post(self.day_url, json=manual, headers=self.first)
        with Session(self.engine) as db:
            db.add_all([
                ChatMessage(user_id=11, logical_date=self.day, role="user", content="午后雨停了"),
                ChatMessage(user_id=11, logical_date=self.day, role="assistant", content="助手回复不应发送"),
            ])
            db.commit()
        draft = {
            "title": "雨停", "content": "午后雨停了。", "summary": "雨停了。", "memory": "",
            "mood": "平静", "tags": [],
        }
        mock_model = AsyncMock(return_value=(draft, AIResult("", "test-model", {})))
        with patch("app.services.generate_diary", mock_model):
            self.assertEqual(self.client.post(self.day_url + "/generate", headers=self.first).status_code, 201)
            self.assertEqual(mock_model.await_args.args[2], "午后雨停了")
            self.assertEqual(self.client.post(self.day_url + "/generate", headers=self.first).status_code, 400)
            with Session(self.engine) as db:
                db.add(ChatMessage(user_id=11, logical_date=self.day, role="user", content="傍晚去了书店"))
                db.commit()
            self.assertEqual(self.client.post(self.day_url + "/generate", headers=self.first).status_code, 201)
            self.assertEqual(mock_model.await_args.args[2], "傍晚去了书店")
        day = self.client.get(self.day_url, headers=self.first).json()
        self.assertEqual([entry["source"] for entry in day["entries"]], ["ai", "ai", "manual"])
        with self.assertRaises(NoDiaryMaterialError):
            _normalise_diary({"has_record": False}, self.day)

    def test_legacy_copy_preserves_ids_and_does_not_resurrect_deleted_entries(self) -> None:
        with self.engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE TABLE diaries AS SELECT id, user_id, logical_date, title, content, summary, "
                "mood, tags_json, source, ai_model, created_at, updated_at FROM diary_entries"
            )
            connection.exec_driver_sql(
                "INSERT INTO diaries VALUES (45, 11, '2026-01-18', '旧日记', '原文', '', "
                "'平静', '[]', 'manual', NULL, '2026-01-18 10:00:00', '2026-01-18 10:00:00')"
            )
        with patch.object(database, "engine", self.engine):
            database.run_schema_migrations()
            with Session(self.engine) as db:
                diary = db.scalar(select(Diary).where(Diary.id == 45))
                self.assertEqual((diary.content, diary.memory_summary), ("原文", ""))
                db.delete(diary)
                db.commit()
            database.run_schema_migrations()
        with Session(self.engine) as db:
            self.assertIsNone(db.get(Diary, 45))
