from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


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

    allowed_origins: str = "*"
    android_release_dir: str = "/data/android-releases"
    android_release_publish_token: str = ""

    @property
    def cors_origins(self) -> list[str]:
        origins = [item.strip() for item in self.allowed_origins.split(",")]
        return [item for item in origins if item] or ["*"]

    @property
    def ai_key_configured(self) -> bool:
        return bool(self.ai_api_key.strip())


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
