from __future__ import annotations

import hashlib
import unittest
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.android_releases import download_type, router
from app.config import settings
from app.security import get_current_user


class AndroidReleaseTests(unittest.TestCase):
    def setUp(self) -> None:
        directory = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(settings, "android_release_dir", directory))
        self.enterContext(patch.object(settings, "android_release_publish_token", "test-release-token"))
        self.app = FastAPI()
        self.app.include_router(router)
        self.client = self.enterContext(TestClient(self.app))
        self.base = "/v1/android-releases"

    def publish(self, code: int, body: bytes, token: str = "test-release-token", checksum: str | None = None):
        return self.client.put(
            self.base + "/publish",
            params={"version_code": code, "version_name": f"1.2.{code - 3}"},
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": download_type,
                "X-APK-SHA256": checksum or hashlib.sha256(body).hexdigest(),
            },
            content=body,
        )

    def test_failed_upload_does_not_replace_latest_and_versions_only_increase(self) -> None:
        first = b"PK\x03\x04first"
        second = b"PK\x03\x04second"
        self.assertEqual(self.publish(3, first, token="unauthorized").status_code, 401)
        original = self.publish(3, first)
        self.assertEqual(original.status_code, 200)
        self.assertEqual(self.publish(3, first).json(), original.json())
        self.assertEqual(self.publish(4, second, checksum="0" * 64).status_code, 400)
        self.assertEqual(self.publish(3, second).status_code, 409)

        self.assertEqual(self.client.get(self.base + "/latest").status_code, 401)
        self.assertEqual(self.client.get(self.base + "/apk/3").status_code, 401)
        self.app.dependency_overrides[get_current_user] = lambda: object()
        self.assertEqual(self.client.get(self.base + "/latest").json(), original.json())
        response = self.client.get(self.base + "/apk/3")
        self.assertEqual(response.content, first)
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        self.assertEqual(self.publish(4, second).status_code, 200)
        self.assertEqual(self.client.get(self.base + "/apk/3").status_code, 404)
        self.assertEqual(self.client.get(self.base + "/apk/4").content, second)
