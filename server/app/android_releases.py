from __future__ import annotations

import hashlib
import hmac
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse

from .config import settings
from .security import get_current_user

router = APIRouter(prefix="/v1/android-releases", tags=["android-releases"])
max_apk_bytes = 20 * 1024 * 1024
download_type = "application/vnd.android.package-archive"
private_headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}


def read_latest(directory: Path) -> dict | None:
    try:
        return json.loads((directory / "latest.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None


@router.get("/latest", dependencies=[Depends(get_current_user)])
def latest_release() -> dict:
    return {"release": read_latest(Path(settings.android_release_dir))}


@router.get("/apk/{version_code}", dependencies=[Depends(get_current_user)])
def download_release(version_code: int) -> FileResponse:
    directory = Path(settings.android_release_dir)
    latest = read_latest(directory)
    archive = directory / f"{version_code}.apk"
    if not latest or latest["version_code"] != version_code or not archive.is_file():
        raise HTTPException(404, "更新包已变更，请重新检查更新")
    return FileResponse(
        archive, media_type=download_type,
        filename=f"yiye-{latest['version_name']}.apk", headers=private_headers,
    )


@router.put("/publish")
async def publish_release(
    request: Request,
    version_code: Annotated[int, Query(ge=3, le=2_100_000_000)],
    version_name: Annotated[str, Query(pattern=r"^[0-9]+\.[0-9]+\.[0-9]+$", max_length=24)],
    x_apk_sha256: Annotated[str, Header(pattern=r"^[0-9a-f]{64}$")],
    content_length: Annotated[int, Header(ge=1, le=max_apk_bytes)],
) -> dict:
    expected_token = settings.android_release_publish_token
    supplied = request.headers.get("authorization", "").encode("utf-8")
    if not expected_token or not hmac.compare_digest(supplied, f"Bearer {expected_token}".encode("utf-8")):
        raise HTTPException(401, "发布凭证无效")
    if request.headers.get("content-type") != download_type:
        raise HTTPException(415, "需要 Android APK")

    directory = Path(settings.android_release_dir)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    release = {
        "version_code": version_code,
        "version_name": version_name,
        "sha256": x_apk_sha256,
        "size_bytes": content_length,
    }
    with TemporaryDirectory(dir=directory) as staging:
        staged_apk = Path(staging) / "release.apk"
        digest = hashlib.sha256()
        written = 0
        with staged_apk.open("wb") as output:
            async for chunk in request.stream():
                written += len(chunk)
                if written > content_length:
                    raise HTTPException(413, "APK 大小超出限制")
                digest.update(chunk)
                output.write(chunk)
        if written != content_length or digest.hexdigest() != x_apk_sha256:
            raise HTTPException(400, "APK 校验失败")
        with staged_apk.open("rb") as archive:
            if archive.read(4) != b"PK\x03\x04":
                raise HTTPException(400, "APK 格式无效")

        latest = read_latest(directory)
        if latest and latest["version_code"] >= version_code:
            if latest == release:
                return {"release": latest}
            raise HTTPException(409, "发布版本号必须递增")

        staged_manifest = Path(staging) / "latest.json"
        staged_manifest.write_text(json.dumps(release), encoding="utf-8")
        os.replace(staged_apk, directory / f"{version_code}.apk")
        os.replace(staged_manifest, directory / "latest.json")
    return {"release": release}
