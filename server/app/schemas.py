from __future__ import annotations

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class RegisterIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    nickname: str = Field(min_length=1, max_length=40)

    @field_validator("nickname")
    @classmethod
    def validate_nickname(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("昵称不能为空")
        return value


class LoginIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class ChatIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("消息不能为空")
        return value


class DiaryPutIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=20000)
    mood: str = Field(default="平静", max_length=20)
    tags: list[str] = Field(default_factory=list, max_length=8)

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value:
            item = item.strip()[:20]
            if item and item not in cleaned:
                cleaned.append(item)
        return cleaned[:6]

    @field_validator("mood")
    @classmethod
    def validate_mood(cls, value: str) -> str:
        allowed = {"平静", "温暖", "开心", "疲惫", "专注", "低落", "松弛"}
        value = value.strip()
        if value not in allowed:
            raise ValueError("心情不在支持范围内")
        return value


class PersonaIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(default="一页", min_length=1, max_length=12)
    preset: str = Field(default="warm", max_length=20)
    note: str = Field(default="", max_length=200)
    humor: int = Field(default=30, ge=0, le=100)
    curiosity: int = Field(default=70, ge=0, le=100)
    directness: int = Field(default=50, ge=0, le=100)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("人格名字不能为空")
        return value

    @field_validator("preset")
    @classmethod
    def validate_preset(cls, value: str) -> str:
        allowed = {"warm", "clear", "light", "quiet", "custom"}
        value = value.strip().lower()
        if value not in allowed:
            raise ValueError("未知的人格预设")
        return value


class RefreshProfileIn(BaseModel):
    nickname: str = Field(min_length=1, max_length=40)


class AdminLoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)


class UserStatusIn(BaseModel):
    is_active: bool
