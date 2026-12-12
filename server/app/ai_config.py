from __future__ import annotations

import base64
import hashlib
import ipaddress
import re
import socket
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, TYPE_CHECKING
from urllib.parse import urlparse, urlunparse

from cryptography.fernet import Fernet, InvalidToken

from .config import settings

if TYPE_CHECKING:
    from .models import User


class AIConfigError(ValueError):
    pass


AI_PROVIDER_PRESETS: dict[str, dict[str, Any]] = {
    "deepseek": {
        "label": "DeepSeek",
        "base_url": "https://api.deepseek.com/v1",
        "chat_model": "deepseek-chat",
        "summary_model": "deepseek-chat",
    },
    "openai": {
        "label": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "chat_model": "gpt-4.1-mini",
        "summary_model": "gpt-4.1-mini",
    },
    "qwen": {
        "label": "通义千问",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "chat_model": "qwen-plus",
        "summary_model": "qwen-plus",
    },
    "moonshot": {
        "label": "Moonshot",
        "base_url": "https://api.moonshot.cn/v1",
        "chat_model": "moonshot-v1-8k",
        "summary_model": "moonshot-v1-8k",
    },
    "custom": {
        "label": "自定义兼容接口",
        "base_url": "",
        "chat_model": "",
        "summary_model": "",
    },
}

_MODEL_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,119}$")
_BLOCKED_HOST_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".lan",
    ".home.arpa",
    ".test",
    ".invalid",
)


@dataclass(frozen=True)
class AIConfig:
    api_key: str
    base_url: str
    chat_model: str
    summary_model: str
    provider_id: str
    provider_label: str
    source: str
    key_hint: str = ""
    last_test_at: datetime | None = None
    last_test_ok: bool | None = None
    last_test_message: str = ""

    @property
    def is_user_config(self) -> bool:
        return self.source == "user"


def provider_presets() -> list[dict[str, Any]]:
    return [
        {
            "id": provider_id,
            "label": preset["label"],
            "base_url": preset["base_url"],
            "chat_model": preset["chat_model"],
            "summary_model": preset["summary_model"],
            "custom": provider_id == "custom",
        }
        for provider_id, preset in AI_PROVIDER_PRESETS.items()
    ]


def normalise_provider_id(value: Any) -> str:
    provider_id = str(value or "").strip().lower()
    if provider_id not in AI_PROVIDER_PRESETS:
        raise AIConfigError("未知的 AI 服务提供商")
    return provider_id


def infer_provider_id(base_url: str) -> str:
    host = (urlparse(str(base_url or "")).hostname or "").lower()
    if "deepseek" in host:
        return "deepseek"
    if host == "api.openai.com" or host.endswith(".openai.com"):
        return "openai"
    if "dashscope.aliyuncs.com" in host or "aliyuncs.com" in host:
        return "qwen"
    if "moonshot" in host:
        return "moonshot"
    return "custom"


def provider_label(provider_id: str) -> str:
    return str(
        AI_PROVIDER_PRESETS.get(provider_id, AI_PROVIDER_PRESETS["custom"])["label"]
    )


def normalise_model_name(value: Any, *, field_label: str = "模型") -> str:
    model = str(value or "").strip()
    if not model:
        raise AIConfigError(f"请填写{field_label}")
    if not _MODEL_PATTERN.fullmatch(model):
        raise AIConfigError(
            f"{field_label}只能包含字母、数字及 . _ : / @ + -，且不能有空格"
        )
    return model


def mask_api_key(api_key: str) -> str:
    key = str(api_key or "").strip()
    if len(key) < 4:
        return "••••"
    return f"••••{key[-4:]}"


def _fernet() -> Fernet:
    digest = hashlib.sha256(
        f"yiye-user-ai-key-v1:{settings.jwt_secret}".encode("utf-8")
    ).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_api_key(api_key: str) -> str:
    key = str(api_key or "").strip()
    if len(key) < 8 or len(key) > 512 or any(char.isspace() for char in key):
        raise AIConfigError("API Key 格式不正确")
    return _fernet().encrypt(key.encode("utf-8")).decode("ascii")


def decrypt_api_key(encrypted: str) -> str:
    value = str(encrypted or "").strip()
    if not value:
        raise AIConfigError("尚未配置 API Key")
    try:
        key = _fernet().decrypt(value.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError, UnicodeError) as exc:
        raise AIConfigError("个人 AI 配置无法解密，请重新保存 API Key") from exc
    if not key:
        raise AIConfigError("个人 AI 配置中的 API Key 为空")
    return key


def _address_is_public(value: str) -> bool:
    try:
        address = ipaddress.ip_address(value.split("%", 1)[0])
    except ValueError:
        return False
    return bool(address.is_global)


def validate_ai_base_url(value: str, *, resolve_dns: bool = True) -> str:
    raw = str(value or "").strip()
    if not raw:
        raise AIConfigError("请填写 AI 服务的 Base URL")
    if len(raw) > 500:
        raise AIConfigError("Base URL 过长")
    try:
        parsed = urlparse(raw)
    except ValueError as exc:
        raise AIConfigError("Base URL 格式不正确") from exc

    if parsed.scheme.lower() != "https":
        raise AIConfigError("Base URL 必须使用 HTTPS")
    if not parsed.hostname:
        raise AIConfigError("Base URL 缺少有效域名")
    if parsed.username or parsed.password:
        raise AIConfigError("Base URL 不能包含用户名或密码")
    if parsed.query or parsed.fragment:
        raise AIConfigError("Base URL 不能包含查询参数或片段")
    try:
        port = parsed.port
    except ValueError as exc:
        raise AIConfigError("Base URL 端口不正确") from exc
    if port not in {None, 443}:
        raise AIConfigError("自定义 AI 接口只允许使用 HTTPS 443 端口")

    host = parsed.hostname.strip().lower().rstrip(".")
    if (
        not host
        or host == "localhost"
        or host.endswith(_BLOCKED_HOST_SUFFIXES)
    ):
        raise AIConfigError("Base URL 不能指向本机或内网域名")
    if any(segment == ".." for segment in parsed.path.split("/")):
        raise AIConfigError("Base URL 路径不能包含 ..")

    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is not None and not literal.is_global:
        raise AIConfigError("Base URL 不能指向本机、内网或保留地址")

    if resolve_dns:
        try:
            infos = socket.getaddrinfo(
                host,
                443,
                type=socket.SOCK_STREAM,
            )
        except OSError as exc:
            raise AIConfigError("无法验证 AI 服务域名，请检查 Base URL") from exc
        addresses = {
            str(info[4][0]).split("%", 1)[0]
            for info in infos
            if info and len(info) >= 5 and info[4]
        }
        if not addresses or any(not _address_is_public(item) for item in addresses):
            raise AIConfigError("Base URL 解析到了本机、内网或保留地址")

    path = parsed.path.rstrip("/")
    return urlunparse(("https", parsed.netloc, path, "", "", "")).rstrip("/")


def server_ai_config() -> AIConfig | None:
    key = settings.ai_api_key.strip()
    if not key:
        return None
    base_url = settings.ai_base_url.rstrip("/")
    provider_id = infer_provider_id(base_url)
    return AIConfig(
        api_key=key,
        base_url=base_url,
        chat_model=settings.ai_chat_model,
        summary_model=settings.ai_summary_model,
        provider_id=provider_id,
        provider_label=provider_label(provider_id),
        source="server",
    )


def resolve_ai_config(
    user: User | None,
    *,
    validate_dns: bool = False,
) -> AIConfig | None:
    encrypted = str(getattr(user, "ai_api_key_encrypted", "") or "").strip()
    if not encrypted:
        return server_ai_config()

    api_key = decrypt_api_key(encrypted)
    base_url = validate_ai_base_url(
        str(getattr(user, "ai_base_url", "") or ""),
        resolve_dns=validate_dns,
    )
    try:
        provider_id = normalise_provider_id(
            getattr(user, "ai_provider", "") or infer_provider_id(base_url)
        )
    except AIConfigError:
        provider_id = infer_provider_id(base_url)
    chat_model = normalise_model_name(
        getattr(user, "ai_chat_model", ""),
        field_label="聊天模型",
    )
    summary_model = normalise_model_name(
        getattr(user, "ai_summary_model", "") or chat_model,
        field_label="总结模型",
    )
    return AIConfig(
        api_key=api_key,
        base_url=base_url,
        chat_model=chat_model,
        summary_model=summary_model,
        provider_id=provider_id,
        provider_label=provider_label(provider_id),
        source="user",
        key_hint=mask_api_key(api_key),
        last_test_at=getattr(user, "ai_last_test_at", None),
        last_test_ok=getattr(user, "ai_last_test_ok", None),
        last_test_message=str(getattr(user, "ai_last_test_message", "") or ""),
    )


def _iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    else:
        value = value.astimezone(timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


def ai_config_summary(user: User | None) -> dict[str, Any]:
    encrypted = str(getattr(user, "ai_api_key_encrypted", "") or "").strip()
    if encrypted:
        provider_id = str(getattr(user, "ai_provider", "") or "custom")
        if provider_id not in AI_PROVIDER_PRESETS:
            provider_id = "custom"
        key_hint = "••••"
        config_error = ""
        try:
            key_hint = mask_api_key(decrypt_api_key(encrypted))
        except AIConfigError as exc:
            config_error = str(exc)
        return {
            "configured": bool(key_hint != "••••"),
            "source": "user",
            "provider": provider_label(provider_id),
            "provider_id": provider_id,
            "base_url": str(getattr(user, "ai_base_url", "") or ""),
            "model": str(getattr(user, "ai_chat_model", "") or ""),
            "summary_model": str(
                getattr(user, "ai_summary_model", "")
                or getattr(user, "ai_chat_model", "")
                or ""
            ),
            "key_hint": key_hint,
            "last_test_at": _iso_utc(getattr(user, "ai_last_test_at", None)),
            "last_test_ok": getattr(user, "ai_last_test_ok", None),
            "last_test_message": str(
                getattr(user, "ai_last_test_message", "") or ""
            ),
            "updated_at": _iso_utc(getattr(user, "ai_config_updated_at", None)),
            "config_error": config_error,
        }

    if settings.ai_key_configured:
        provider_id = infer_provider_id(settings.ai_base_url)
        return {
            "configured": True,
            "source": "server",
            "provider": provider_label(provider_id),
            "provider_id": provider_id,
            "base_url": settings.ai_base_url.rstrip("/"),
            "model": settings.ai_chat_model,
            "summary_model": settings.ai_summary_model,
            "key_hint": "",
            "last_test_at": None,
            "last_test_ok": None,
            "last_test_message": "",
            "updated_at": None,
            "config_error": "",
        }

    return {
        "configured": False,
        "source": "none",
        "provider": "未配置",
        "provider_id": "none",
        "base_url": "",
        "model": "",
        "summary_model": "",
        "key_hint": "",
        "last_test_at": None,
        "last_test_ok": None,
        "last_test_message": "",
        "updated_at": None,
        "config_error": "",
    }


def user_billing_source(user: User | None) -> str:
    config = resolve_ai_config(user)
    return config.source if config is not None else "none"
