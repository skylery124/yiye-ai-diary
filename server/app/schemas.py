from __future__ import annotations

import base64
import binascii
import re

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

from .ai_config import (
    AI_PROVIDER_PRESETS,
    normalise_model_name,
    normalise_provider_id,
)
from .persona_cards import PERSONA_NOTE_MAX_CHARS, PERSONA_PRESET_LABELS


MAX_ATTACHMENTS = 3
MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024
MAX_PREVIEW_DATA_CHARS = 260_000
MAX_TEXT_EXCERPT_CHARS = 20_000
MAX_USER_ATTACHMENT_CHARS = 8 * 1024 * 1024
MAX_CHAT_PREVIEW_RESPONSE_CHARS = 1_500_000

_IMAGE_DATA_URL_PATTERN = re.compile(
    r"^data:image/(jpeg|png|webp);base64,",
    re.IGNORECASE,
)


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


class AttachmentIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    kind: str
    name: str
    mime_type: str
    size_bytes: int
    preview_data: str | None = None
    text_excerpt: str | None = None

    @field_validator("kind")
    @classmethod
    def validate_kind(cls, value: str) -> str:
        value = value.strip().lower()
        if value not in {"image", "file"}:
            raise ValueError("附件类型只支持 image 或 file")
        return value

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("附件名称不能为空")
        if len(value) > 80:
            raise ValueError("附件名称不能超过 80 个字符")
        return value

    @field_validator("mime_type")
    @classmethod
    def validate_mime_type(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("附件 MIME 类型不能为空")
        if len(value) > 100:
            raise ValueError("附件 MIME 类型不能超过 100 个字符")
        return value

    @field_validator("size_bytes", mode="before")
    @classmethod
    def validate_size_bytes(cls, value: object) -> int:
        if isinstance(value, bool):
            raise ValueError("附件大小必须是 0 到 10MB 之间的整数")
        try:
            size = int(value)  # type: ignore[arg-type]
        except (TypeError, ValueError) as exc:
            raise ValueError("附件大小必须是 0 到 10MB 之间的整数") from exc
        if size < 0 or size > MAX_ATTACHMENT_SIZE_BYTES:
            raise ValueError("附件大小必须在 0 到 10MB 之间")
        return size

    @field_validator("preview_data", mode="before")
    @classmethod
    def validate_preview_data(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("图片预览数据必须是字符串")
        value = value.strip()
        if not value:
            return None
        if len(value) > MAX_PREVIEW_DATA_CHARS:
            raise ValueError("图片预览数据过长，最多允许约 260000 个字符")

        match = _IMAGE_DATA_URL_PATTERN.match(value)
        if match is None:
            if value[:5].lower() == "data:":
                raise ValueError("图片预览只支持 JPEG、PNG 或 WebP 的 data URL")
            raise ValueError(
                "图片预览必须使用 data:image/jpeg、data:image/png "
                "或 data:image/webp 的 base64 格式"
            )

        payload = value[match.end() :]
        if not payload:
            raise ValueError("图片预览缺少 base64 内容")
        try:
            decoded = base64.b64decode(payload, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("图片预览不是有效的 base64 数据") from exc
        if not decoded:
            raise ValueError("图片预览缺少有效的图片数据")

        decoded_lower = decoded.lower()
        script_markers = (
            b"<script",
            b"<html",
            b"<iframe",
            b"<svg",
            b"javascript:",
        )
        if any(marker in decoded_lower for marker in script_markers):
            raise ValueError("图片预览包含不允许的脚本内容")
        return value

    @field_validator("text_excerpt", mode="before")
    @classmethod
    def validate_text_excerpt(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("文本摘录必须是字符串")
        value = value.strip()
        if not value:
            return None
        if len(value) > MAX_TEXT_EXCERPT_CHARS:
            raise ValueError("文本摘录不能超过 20000 个字符")
        return value

    @model_validator(mode="after")
    def validate_attachment_shape(self) -> AttachmentIn:
        if self.kind == "image":
            if self.text_excerpt:
                raise ValueError("图片附件不能包含 text_excerpt")
        elif self.preview_data:
            raise ValueError("只有图片附件可以包含 preview_data")
        return self


class ChatIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    text: str = ""
    web_search: bool = Field(default=False, strict=True)
    attachments: list[AttachmentIn] = Field(default_factory=list)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        value = value.strip()
        if len(value) > 2000:
            raise ValueError("文字消息不能超过 2000 个字符")
        return value

    @field_validator("attachments", mode="before")
    @classmethod
    def validate_attachment_count(cls, value: object) -> object:
        if value is None:
            return []
        if not isinstance(value, list):
            raise ValueError("attachments 必须是数组")
        if len(value) > MAX_ATTACHMENTS:
            raise ValueError("最多只能添加 3 个附件")
        return value

    @model_validator(mode="after")
    def validate_has_content(self) -> ChatIn:
        if self.web_search and not self.text:
            raise ValueError("联网搜索需要输入文字")
        if not self.text.strip() and not self.attachments:
            raise ValueError("消息不能为空，请输入文字或添加附件")
        return self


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
    note: str = Field(default="", max_length=PERSONA_NOTE_MAX_CHARS)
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
        allowed = set(PERSONA_PRESET_LABELS)
        value = value.strip().lower()
        if value not in allowed:
            raise ValueError("未知的人格预设")
        return value


class AIConfigIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    provider: str = Field(default="deepseek", max_length=32)
    api_key: str = Field(default="", max_length=512)
    base_url: str = Field(default="", max_length=500)
    chat_model: str = Field(default="", max_length=120)
    summary_model: str = Field(default="", max_length=120)

    @field_validator("provider")
    @classmethod
    def validate_provider(cls, value: str) -> str:
        return normalise_provider_id(value)

    @field_validator("api_key")
    @classmethod
    def validate_api_key(cls, value: str) -> str:
        value = value.strip()
        if not value:
            return ""
        if len(value) < 8 or len(value) > 512:
            raise ValueError("API Key 长度应在 8 到 512 个字符之间")
        if any(char.isspace() for char in value):
            raise ValueError("API Key 不能包含空白字符")
        return value

    @field_validator("base_url")
    @classmethod
    def validate_base_url_shape(cls, value: str) -> str:
        value = value.strip()
        if value and not value.lower().startswith("https://"):
            raise ValueError("Base URL 必须使用 HTTPS")
        return value

    @field_validator("chat_model")
    @classmethod
    def validate_chat_model(cls, value: str) -> str:
        value = value.strip()
        return normalise_model_name(value, field_label="聊天模型") if value else ""

    @field_validator("summary_model")
    @classmethod
    def validate_summary_model(cls, value: str) -> str:
        value = value.strip()
        return normalise_model_name(value, field_label="总结模型") if value else ""

    @model_validator(mode="after")
    def apply_provider_defaults(self) -> AIConfigIn:
        preset = AI_PROVIDER_PRESETS[self.provider]
        if not self.base_url and preset["base_url"]:
            self.base_url = str(preset["base_url"])
        if not self.chat_model and preset["chat_model"]:
            self.chat_model = str(preset["chat_model"])
        if not self.summary_model:
            self.summary_model = self.chat_model
        if not self.base_url:
            raise ValueError("请填写自定义接口的 Base URL")
        if not self.chat_model:
            raise ValueError("请填写聊天模型名称")
        if not self.summary_model:
            raise ValueError("请填写总结模型名称")
        return self


class AIConfigTestIn(AIConfigIn):
    pass


class RefreshProfileIn(BaseModel):
    nickname: str = Field(min_length=1, max_length=40)


class AdminLoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)


class UserStatusIn(BaseModel):
    is_active: bool


class UserQuotaIn(BaseModel):
    quota_tokens: int = Field(ge=0, le=100_000_000)
