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
            app_env="  Production  ",
            jwt_secret="yiye-jwt-7fM3qP9vK2sL8xR4nT6wB1cD5hJ0aZ",
            jwt_algorithm="HS256",
            admin_username="yiye_operator",
            admin_password="Strong-Pass-9427!",
            ai_api_key="sk-test-9f4c2e8b1a7d6035",
        )
        self.assertEqual(settings.app_env, "production")
        self.assertTrue(settings.is_production)
        self.assertTrue(settings.ai_key_configured)

    def test_unknown_environment_is_rejected(self) -> None:
        for value in ("prod", "staging", ""):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    Settings(app_env=value)

    def test_production_rejects_placeholder_ai_key_and_repeated_secrets(self) -> None:
        with self.assertRaises(ValueError):
            Settings(
                app_env="production",
                jwt_secret="yiye-jwt-7fM3qP9vK2sL8xR4nT6wB1cD5hJ0aZ",
                admin_username="yiye_operator",
                admin_password="Strong-Pass-9427!",
                ai_api_key="replace-with-deepseek-api-key",
            )
        with self.assertRaises(ValueError):
            Settings(
                app_env="production",
                jwt_secret="x" * 48,
                admin_username="yiye_operator",
                admin_password="Strong-Pass-9427!",
                ai_api_key="sk-test-9f4c2e8b1a7d6035",
            )
