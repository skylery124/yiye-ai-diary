from __future__ import annotations

import unittest

from app.config import Settings


class ProductionSettingsTests(unittest.TestCase):
    def test_production_rejects_default_secrets(self) -> None:
        with self.assertRaises(ValueError):
            Settings(
                app_env="production",
                jwt_secret="change-me-before-production",
                admin_username="admin",
                admin_password="change-me",
                ai_api_key="",
            )

    def test_production_accepts_strong_configuration(self) -> None:
        settings = Settings(
            app_env="production",
            jwt_secret="x" * 48,
            jwt_algorithm="HS256",
            admin_username="yiye_operator",
            admin_password="strong-password-123",
            ai_api_key="test-key",
        )
        self.assertTrue(settings.ai_key_configured)
