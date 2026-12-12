from __future__ import annotations

import argparse
import os
import secrets
from datetime import date

import httpx


def check(condition: bool, label: str) -> None:
    if not condition:
        raise AssertionError(label)
    print(f"PASS  {label}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the Yiye API smoke test.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    base_url = args.base_url.rstrip("/")

    with httpx.Client(base_url=base_url, timeout=180.0) as client:
        health = client.get("/healthz")
        check(health.status_code == 200 and health.json()["ok"], "healthz")

        server_time = client.get("/v1/time")
        check(server_time.status_code == 200, "server time")
        logical_date = server_time.json()["logical_date"]
        check(server_time.json()["boundary_hour"] == 4, "04:00 day boundary")

        suffix = secrets.token_hex(6)
        email = f"smoke-{suffix}@example.com"
        password = f"Smoke-{secrets.token_urlsafe(12)}"
        nickname = "冒烟测试"

        registered = client.post(
            "/v1/auth/register",
            json={"email": email, "password": password, "nickname": nickname},
        )
        check(registered.status_code == 200, "register")
        token = registered.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        me = client.get("/v1/me", headers=headers)
        check(me.status_code == 200 and me.json()["user"]["email"] == email, "profile")
        check(
            me.json()["persona"]["name"] == "一页"
            and me.json()["persona"]["preset"] == "warm",
            "default persona",
        )

        persona_update = client.put(
            "/v1/profile/persona",
            headers=headers,
            json={
                "name": "小屿",
                "preset": "clear",
                "note": "清醒、坦诚，会记住我反复提到的习惯",
                "directness": 65,
            },
        )
        check(
            persona_update.status_code == 200
            and persona_update.json()["persona"]["name"] == "小屿"
            and persona_update.json()["persona"]["preset_label"] == "清醒知心",
            "persona update",
        )
        persona_me = client.get("/v1/me", headers=headers)
        check(
            persona_me.json()["persona"]["name"] == "小屿"
            and persona_me.json()["persona"]["directness"] == 65,
            "persona persisted",
        )

        logged_in = client.post(
            "/v1/auth/login",
            json={"email": email, "password": password},
        )
        check(logged_in.status_code == 200 and logged_in.json()["token"], "login")

        first_chat = client.post(
            "/v1/chat",
            headers=headers,
            json={
                "text": (
                    "今天下午完成了一个 AI 日记应用的页面设计。"
                    "虽然连续改了很多细节有点累，但看到整体效果挺开心。"
                )
            },
        )
        check(first_chat.status_code == 200, "AI chat reply")
        check(
            first_chat.json()["assistant_message"]["content"].strip() != "",
            "AI reply is non-empty",
        )

        second_chat = client.post(
            "/v1/chat",
            headers=headers,
            json={"text": "傍晚出去走了二十分钟，风有点凉，脑子清醒了不少。"},
        )
        check(second_chat.status_code == 200, "second AI chat reply")

        chat_history = client.get("/v1/chat", headers=headers)
        check(
            chat_history.status_code == 200
            and len(chat_history.json()["messages"]) >= 4,
            "chat history",
        )

        generated = client.post(
            f"/v1/diaries/{logical_date}/generate",
            headers=headers,
        )
        check(generated.status_code == 200, "generate AI diary")
        diary = generated.json()["diary"]
        check(diary["source"] == "ai" and diary["content"], "AI diary content")
        check(
            isinstance(diary.get("memory_summary"), str)
            and isinstance(diary.get("emotion_keywords"), list)
            and isinstance(diary.get("memo"), str),
            "AI diary memory and emotion fields",
        )

        month = logical_date[:7]
        calendar = client.get(
            "/v1/diaries/calendar",
            headers=headers,
            params={"month": month},
        )
        check(
            calendar.status_code == 200
            and any(item["date"] == logical_date for item in calendar.json()["events"]),
            "diary calendar",
        )
        calendar_event = next(
            item
            for item in calendar.json()["events"]
            if item["date"] == logical_date
        )
        check(
            calendar_event["mood"] == diary["mood"],
            "calendar emotion marker",
        )

        fetched = client.get(f"/v1/diaries/{logical_date}", headers=headers)
        check(
            fetched.status_code == 200
            and fetched.json()["diary"]["title"] == diary["title"],
            "diary detail",
        )

        updated = client.put(
            f"/v1/diaries/{logical_date}",
            headers=headers,
            json={
                "title": "手动修改后的日记",
                "content": "这是一篇用于验证修改和删除流程的手写日记正文。",
                "mood": "平静",
                "tags": ["测试", "夜风"],
            },
        )
        check(
            updated.status_code == 200
            and updated.json()["diary"]["source"] == "manual",
            "manual diary update",
        )

        invalid_mood = client.put(
            f"/v1/diaries/{logical_date}",
            headers=headers,
            json={
                "title": "非法心情",
                "content": "这条请求应该被拒绝。",
                "mood": "未知情绪",
                "tags": [],
            },
        )
        check(invalid_mood.status_code == 422, "invalid mood rejected")

        search = client.get(
            "/v1/diaries/search",
            headers=headers,
            params={"q": "手动修改"},
        )
        check(
            search.status_code == 200
            and any(item["date"] == logical_date for item in search.json()["items"]),
            "diary search",
        )

        tag_search = client.get(
            "/v1/diaries/search",
            headers=headers,
            params={"q": "夜风"},
        )
        check(
            tag_search.status_code == 200
            and any(item["date"] == logical_date for item in tag_search.json()["items"]),
            "diary tag search",
        )

        other_email = f"smoke-other-{suffix}@example.com"
        other_registered = client.post(
            "/v1/auth/register",
            json={
                "email": other_email,
                "password": password,
                "nickname": "另一个用户",
            },
        )
        other_headers = {
            "Authorization": f"Bearer {other_registered.json()['token']}"
        }
        isolated_search = client.get(
            "/v1/diaries/search",
            headers=other_headers,
            params={"q": "手动修改"},
        )
        check(
            isolated_search.status_code == 200
            and isolated_search.json()["items"] == [],
            "search user isolation",
        )

        conflict = client.post(
            f"/v1/diaries/{logical_date}/generate",
            headers=headers,
        )
        check(conflict.status_code == 409, "manual diary protected from AI overwrite")

        profile = client.get("/v1/profile", headers=headers)
        check(
            profile.status_code == 200
            and profile.json()["stats"]["diary_count"] == 1,
            "profile statistics",
        )
        check(
            profile.json()["persona"]["name"] == "小屿"
            and profile.json()["memory"]["days"] >= 1,
            "profile persona and memory",
        )
        memory_book = client.get("/v1/memory", headers=headers)
        check(
            memory_book.status_code == 200
            and "memory" in memory_book.json()
            and "has_content" in memory_book.json()["memory"],
            "memory book",
        )
        cleared_memory = client.delete("/v1/memory", headers=headers)
        check(
            cleared_memory.status_code == 200
            and cleared_memory.json()["cleared"]
            and cleared_memory.json()["memory"]["has_content"] is False,
            "memory clear",
        )

        deleted = client.delete(f"/v1/diaries/{logical_date}", headers=headers)
        check(deleted.status_code == 200 and deleted.json()["deleted"], "diary delete")
        missing = client.get(f"/v1/diaries/{logical_date}", headers=headers)
        check(missing.status_code == 404, "deleted diary is absent")

        admin_username = os.environ.get("ADMIN_USERNAME")
        admin_password = os.environ.get("ADMIN_PASSWORD")
        if admin_username and admin_password:
            admin_login = client.post(
                "/admin-api/auth/login",
                json={"username": admin_username, "password": admin_password},
            )
            check(admin_login.status_code == 200, "admin login")
            admin_headers = {
                "Authorization": f"Bearer {admin_login.json()['token']}"
            }

            stats = client.get("/admin-api/stats", headers=admin_headers)
            check(stats.status_code == 200, "admin stats")

            users = client.get(
                "/admin-api/users",
                headers=admin_headers,
                params={"q": email},
            )
            check(
                users.status_code == 200 and users.json()["total"] == 1,
                "admin user search",
            )
            user_id = users.json()["items"][0]["id"]

            diaries = client.get("/admin-api/diaries", headers=admin_headers)
            check(diaries.status_code == 200, "admin diary metadata")

            system = client.get("/admin-api/system", headers=admin_headers)
            check(
                system.status_code == 200
                and system.json()["ai"]["configured"] is True,
                "admin system status",
            )

            disabled = client.patch(
                f"/admin-api/users/{user_id}/status",
                headers=admin_headers,
                json={"is_active": False},
            )
            check(disabled.status_code == 200, "admin user disable")
            blocked = client.get("/v1/me", headers=headers)
            check(blocked.status_code == 403, "disabled user is blocked")

            enabled = client.patch(
                f"/admin-api/users/{user_id}/status",
                headers=admin_headers,
                json={"is_active": True},
            )
            check(enabled.status_code == 200, "admin user restore")
        else:
            print("SKIP  admin API (ADMIN_USERNAME/ADMIN_PASSWORD not set)")

    print(f"\nSmoke test complete for logical date {date.fromisoformat(logical_date)}.")


if __name__ == "__main__":
    main()
