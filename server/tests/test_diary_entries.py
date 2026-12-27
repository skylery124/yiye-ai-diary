from __future__ import annotations

import csv
import io
import json
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import database
from app.ai_client import (
    AIResult,
    DIARY_SYSTEM_PROMPT,
    NoDiaryMaterialError,
    _normalise_diary,
)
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

    def test_export_includes_both_sources_and_only_the_signed_in_accounts_diaries(self) -> None:
        content = '第一行, "引号"\n第二行'
        with Session(self.engine) as db:
            db.add_all([
                Diary(id=1, user_id=11, logical_date=self.day, title="=1+1", content=content, source="manual"),
                Diary(id=2, user_id=11, logical_date=self.day, title="AI 整理", content="第二篇", source="ai"),
                Diary(id=3, user_id=22, logical_date=self.day, title="其他账号", content="私密正文", source="manual"),
            ])
            db.commit()

        route = "/v1/diaries/export"
        self.assertEqual(self.client.get(route, params={"format": "json"}).status_code, 401)
        self.assertEqual(self.client.get(route, params={"format": "txt"}, headers=self.first).status_code, 422)
        responses = {}
        for file_format, media_type in {"md": "text/markdown", "json": "application/json", "csv": "text/csv"}.items():
            response = self.client.get(route, params={"format": file_format}, headers=self.first)
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.headers["content-type"].startswith(media_type))
            self.assertTrue(response.headers["content-disposition"].endswith(f'.{file_format}"'))
            self.assertEqual(response.headers["cache-control"], "private, no-store")
            self.assertNotIn("私密正文", response.text)
            responses[file_format] = response

        exported = responses["json"].json()
        self.assertEqual(exported["schema_version"], 1)
        self.assertEqual([(item["id"], item["source"]) for item in exported["entries"]], [(1, "manual"), (2, "ai")])
        self.assertEqual(exported["entries"][0]["content"], content)
        markdown = responses["md"].text
        for text in ("手写日记", "AI 日记", content):
            self.assertIn(text, markdown)
        csv_file = responses["csv"].content
        self.assertTrue(csv_file.startswith(b"\xef\xbb\xbf"))
        rows = list(csv.DictReader(io.StringIO(csv_file.decode("utf-8-sig"))))
        self.assertEqual([row["来源"] for row in rows], ["手写日记", "AI 日记"])
        self.assertEqual(rows[0]["标题"], "'=1+1")
        self.assertEqual(rows[0]["正文"], content)

    def test_search_combines_dates_and_keyword_and_opens_exact_owned_entry(self) -> None:
        with Session(self.engine) as db:
            db.add_all([
                Diary(id=1, user_id=11, logical_date="2026-01-17", title="去图书馆", content="借书", source="manual"),
                Diary(id=2, user_id=11, logical_date=self.day, title="手写", content="去图书馆", source="manual"),
                Diary(id=3, user_id=11, logical_date=self.day, title="AI 整理", content="午后", memo="预约图书馆", source="ai"),
                Diary(id=4, user_id=11, logical_date="2026-01-19", title="去图书馆", content="还书", source="ai"),
                Diary(id=5, user_id=22, logical_date=self.day, title="去图书馆", content="读书", source="manual"),
                Diary(id=6, user_id=11, logical_date=self.day, title="散步", content="晴天", source="manual"),
            ])
            db.commit()

        endpoint = "/v1/diaries/search"
        params = {"q": "图书馆", "start_date": self.day, "end_date": self.day, "limit": 1}
        first = self.client.get(endpoint, headers=self.first, params=params)
        self.assertEqual(first.status_code, 200)
        self.assertEqual([(item["id"], item["source"]) for item in first.json()["items"]], [(3, "ai")])
        second = self.client.get(endpoint, headers=self.first, params={**params, "offset": first.json()["next_offset"]})
        self.assertEqual([(item["id"], item["source"]) for item in second.json()["items"]], [(2, "manual")])
        self.assertIsNone(second.json()["next_offset"])
        for page in (first, second):
            result = page.json()["items"][0]
            detail = self.client.get(f"/v1/diaries/entries/{result['id']}", headers=self.first).json()["diary"]
            self.assertEqual((detail["id"], detail["title"]), (result["id"], result["title"]))

        cases = [
            ({"start_date": self.day, "end_date": self.day}, [6, 3, 2]),
            ({"start_date": self.day}, [4, 6, 3, 2]),
            ({"end_date": self.day}, [6, 3, 2, 1]),
            ({"q": "图书馆"}, [4, 3, 2, 1]),
            ({"q": "%"}, []),
        ]
        for filters, ids in cases:
            with self.subTest(filters=filters):
                response = self.client.get(endpoint, headers=self.first, params=filters)
                self.assertEqual(response.status_code, 200)
                self.assertEqual([item["id"] for item in response.json()["items"]], ids)

    def test_search_rejects_invalid_dates_and_empty_filters(self) -> None:
        for filters in ({}, {"q": "  "}, {"start_date": "2026-02-30"}, {"end_date": "20260118"},
                        {"start_date": "2026-01-19", "end_date": self.day}, {"q": "a", "offset": -1}):
            with self.subTest(filters=filters):
                response = self.client.get("/v1/diaries/search", headers=self.first, params=filters)
                self.assertEqual(response.status_code, 422)
        self.assertEqual(self.client.get("/v1/diaries/search", params={"q": "手写"}).status_code, 401)

    def test_weekly_review_only_sends_the_selected_weeks_owned_entries_and_checks_references(self) -> None:
        with Session(self.engine) as db:
            db.add_all([
                Diary(id=1, user_id=11, logical_date="2026-01-12", title="去图书馆", content="借书", source="manual"),
                Diary(id=2, user_id=11, logical_date=self.day, title="再次看书", content="读完一本书", source="ai"),
                Diary(id=3, user_id=11, logical_date=self.day, title="晚上", content="散步", source="manual"),
                Diary(id=4, user_id=11, logical_date="2026-01-19", title="下周", content="还书", source="ai"),
                Diary(id=5, user_id=22, logical_date=self.day, title="他人的日记", content="读书", source="manual"),
            ])
            db.commit()
        response_text = json.dumps({
            "highlights": [
                {"text": "借了本书", "entry_ids": [5, 1, 1, 4]},
                {"text": "无来源", "entry_ids": [5]},
            ],
            "themes": [
                {"text": "同一天", "entry_ids": [2, 3]},
                {"text": "阅读", "entry_ids": [1, 2]},
            ],
        })
        model = AsyncMock(return_value=AIResult(response_text, "test-model", {}))
        with patch("app.main.summarize_diary_week", model):
            response = self.client.post("/v1/diaries/weekly-review?week_start=2026-01-12", headers=self.first)

        self.assertEqual(response.status_code, 200)
        model.assert_awaited_once()
        material = model.await_args.args[0]
        self.assertEqual([(entry["id"], entry["source"]) for entry in material], [(3, "manual"), (2, "ai"), (1, "manual")])
        review = response.json()
        self.assertEqual((review["end_date"], review["entry_count"], review["truncated"]), (self.day, 3, False))
        self.assertEqual([item["text"] for item in review["highlights"]], ["借了本书"])
        self.assertEqual([entry["id"] for entry in review["highlights"][0]["entries"]], [1])
        self.assertEqual([item["text"] for item in review["themes"]], ["阅读"])
        for ref in review["themes"][0]["entries"]:
            detail = self.client.get(f"/v1/diaries/entries/{ref['id']}", headers=self.first).json()["diary"]
            self.assertEqual((detail["title"], detail["source"]), (ref["title"], ref["source"]))

    def test_weekly_review_requires_login_and_skips_the_model_for_empty_or_invalid_weeks(self) -> None:
        endpoint = "/v1/diaries/weekly-review"
        with patch("app.main.summarize_diary_week", new_callable=AsyncMock) as model:
            self.assertEqual(self.client.post(endpoint + "?week_start=2026-01-12").status_code, 401)
            for start in ("2026-01-13", "2026-02-30", "9999-12-27"):
                self.assertEqual(self.client.post(f"{endpoint}?week_start={start}", headers=self.first).status_code, 422)
            response = self.client.post(endpoint + "?week_start=2026-01-12", headers=self.first)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["entry_count"], 0)
            self.assertEqual(response.json()["highlights"], [])
            self.assertEqual(response.json()["themes"], [])
            model.assert_not_awaited()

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
            "memo": "明天把伞晾干。", "emotion_keywords": ["安静", "松弛"],
            "mood": "平静", "tags": ["图书馆", "雨"],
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
        detail = self.client.get(
            f"/v1/diaries/entries/{day['entries'][0]['id']}", headers=self.first
        ).json()["diary"]
        self.assertEqual(detail["emotion_keywords"], ["安静", "松弛"])
        self.assertEqual(detail["memo"], "明天把伞晾干。")
        self.assertEqual(detail["tags"], ["图书馆", "雨"])
        with self.assertRaises(NoDiaryMaterialError):
            _normalise_diary({"has_record": False}, self.day)

    def test_diary_prompt_and_normaliser_keep_personal_voice(self) -> None:
        self.assertIn("第一人称", DIARY_SYSTEM_PROMPT)
        self.assertIn("事件", DIARY_SYSTEM_PROMPT)
        self.assertIn("情绪", DIARY_SYSTEM_PROMPT)
        self.assertIn("念头", DIARY_SYSTEM_PROMPT)
        self.assertIn("强行升华", DIARY_SYSTEM_PROMPT)
        self.assertIn("生活颗粒度", DIARY_SYSTEM_PROMPT)
        self.assertIn("emotion_keywords", DIARY_SYSTEM_PROMPT)
        self.assertIn("memo", DIARY_SYSTEM_PROMPT)

        result = _normalise_diary(
            {
                "title": "被同事抢功后的一碗牛肉面",
                "content": (
                    "今天开会，我做的方案被同事说成是他做的。"
                    "当时气得没吃午饭，晚上还是去楼下吃了那家加双倍香菜的牛肉面。"
                ),
                "summary": "",
                "memory": "",
                "memo": "备忘：明天把汇报的截图存好。",
                "emotion_keywords": ["微累", "有点烦", "微累"],
                "mood": "微累",
                "tags": ["日常", "同事", "牛肉面", "加班", "同事"],
            },
            self.day,
        )
        self.assertEqual(result["emotion_keywords"], ["微累", "有点烦"])
        self.assertEqual(result["memo"], "明天把汇报的截图存好。")
        self.assertEqual(result["tags"], ["同事", "牛肉面", "加班"])
        self.assertEqual(result["mood"], "疲惫")
        self.assertEqual(result["memory"], "")
        self.assertIn("双倍香菜", result["content"])
        self.assertTrue(result["summary"])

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
                self.assertEqual((diary.memo, diary.emotion_keywords_json), ("", "[]"))
                db.delete(diary)
                db.commit()
            database.run_schema_migrations()
        with Session(self.engine) as db:
            self.assertIsNone(db.get(Diary, 45))
