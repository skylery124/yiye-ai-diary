from __future__ import annotations

import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.ai_client import build_chat_system_prompt
from app.database import Base
from app.models import Diary, User
from app.services import build_memory_context, normalise_persona


class MemoryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.user = User(
            email="memory@example.com",
            password_hash="not-used",
            nickname="小树",
        )
        self.session.add(self.user)
        self.session.commit()
        self.session.refresh(self.user)

        for day, memory in (
            ("2026-12-10", "习惯在傍晚散步，散步后更容易放松。"),
            ("2026-12-11", "正在做 AI 日记应用，最近反复调整页面细节。"),
            ("2026-12-12", "今天的内容不应该进入前一天的记忆。"),
        ):
            self.session.add(
                Diary(
                    user_id=self.user.id,
                    logical_date=day,
                    title=f"{day} 的一页",
                    content="用于测试的日记正文。",
                    summary=memory,
                    memory_summary=memory,
                    mood="平静",
                    tags_json="[]",
                    source="ai",
                )
            )
        self.session.commit()

    def tearDown(self) -> None:
        self.session.close()
        self.engine.dispose()

    def test_memory_context_is_recent_scoped_and_budgeted(self) -> None:
        context = build_memory_context(
            self.session,
            self.user.id,
            exclude_date="2026-12-12",
            max_chars=70,
        )
        self.assertIn("2026-12-11", context)
        self.assertNotIn("2026-12-12", context)
        self.assertLessEqual(len(context), 70)

    def test_prompt_contains_persona_and_memory(self) -> None:
        persona = normalise_persona(
            {
                "name": "小屿",
                "preset": "clear",
                "note": "清醒、坦诚，会记住我反复提到的习惯",
                "humor": 35,
                "curiosity": 80,
                "directness": 65,
            }
        )
        prompt = build_chat_system_prompt(
            "小树",
            persona,
            "- 2026-12-11（平静）：正在做 AI 日记应用。",
        )
        self.assertIn("小屿", prompt)
        self.assertIn("清醒、坦诚", prompt)
        self.assertIn("正在做 AI 日记应用", prompt)
        self.assertIn("不要逐条复述", prompt)

    def test_default_persona_keeps_its_baseline_note(self) -> None:
        persona = normalise_persona("{}")
        self.assertEqual(persona["name"], "一页")
        self.assertTrue(persona["note"])


if __name__ == "__main__":
    unittest.main()
