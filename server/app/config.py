from __future__ import annotations

from functools import lru_cache

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


APP_VERSION = "1.7.1"
SUPPORTED_ENVIRONMENTS = {"development", "test", "production"}


def _looks_like_placeholder(value: str) -> bool:
    lowered = value.strip().lower()
    return not lowered or lowered.startswith(
        (
            "replace-",
            "replace_",
            "change-me",
            "change_me",
            "your-",
            "your_",
            "example-",
            "example_",
            "placeholder",
            "test-key",
            "test_key",
            "dummy-",
            "dummy_",
        )
    )


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Yiye AI Diary"
    app_env: str = "development"
    api_title: str = "Yiye AI Diary API"
    database_url: str = "sqlite:////data/yiye.db"

    jwt_secret: str = "change-me-before-production"
    jwt_algorithm: str = "HS256"
    access_token_days: int = 30
    admin_token_hours: int = 12

    admin_username: str = "admin"
    admin_password: str = "change-me"

    ai_api_key: str = ""
    ai_base_url: str = "https://api.deepseek.com/v1"
    ai_chat_model: str = "deepseek-flash"
    ai_summary_model: str = "deepseek-flash"
    ai_timeout_seconds: int = 90

    timezone: str = "Asia/Shanghai"
    day_boundary_hour: int = 4
    auto_generate_diaries: bool = True
    diary_catchup_days: int = 7
    memory_enabled: bool = True

    allowed_origins: str = "*"
    android_release_dir: str = "/data/android-releases"
    android_release_publish_token: str = ""

    @field_validator("app_env", mode="before")
    @classmethod
    def normalise_app_env(cls, value: object) -> str:
        if not isinstance(value, str):
            raise ValueError("APP_ENV 必须是 development、test 或 production")
        normalised = value.strip().lower()
        if normalised not in SUPPORTED_ENVIRONMENTS:
            raise ValueError("APP_ENV 必须是 development、test 或 production")
        return normalised

    @property
    def cors_origins(self) -> list[str]:
        origins = [item.strip() for item in self.allowed_origins.split(",")]
        return [item for item in origins if item] or ["*"]

    @property
    def ai_key_configured(self) -> bool:
        return bool(self.ai_api_key.strip())

    @property
    def deepseek_tools_available(self) -> bool:
        return self.ai_key_configured and self.ai_base_url.strip().rstrip("/") in {
            "https://api.deepseek.com",
            "https://api.deepseek.com/v1",
        }

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @model_validator(mode="after")
    def validate_production_secrets(self) -> Settings:
        if not self.is_production:
            return self

        jwt = self.jwt_secret.strip()
        if (
            self.jwt_algorithm != "HS256"
            or len(jwt) < 32
            or len(set(jwt)) < 10
            or _looks_like_placeholder(jwt)
        ):
            raise ValueError("生产环境必须配置至少 32 字节的 HS256 JWT_SECRET")

        if (
            len(self.admin_password) < 12
            or self.admin_username.strip().lower() in {"", "admin"}
            or _looks_like_placeholder(self.admin_password)
        ):
            raise ValueError("生产环境必须配置非默认的管理员账号和至少 12 位密码")

        ai_key = self.ai_api_key.strip()
        if len(ai_key) < 20 or _looks_like_placeholder(ai_key):
            raise ValueError("生产环境必须配置有效的 AI_API_KEY")
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
