from __future__ import annotations

import io
import wave

import httpx
from fastapi import HTTPException, Request


SAMPLE_RATE = 16_000
SAMPLE_WIDTH = 2
MAX_FRAMES = 60 * SAMPLE_RATE
MAX_WAV_BYTES = MAX_FRAMES * SAMPLE_WIDTH + 44


async def read_recording(request: Request) -> bytes:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "audio/wav":
        raise HTTPException(status_code=415, detail="请上传 WAV 录音")

    audio = bytearray()
    async for chunk in request.stream():
        if len(audio) + len(chunk) > MAX_WAV_BYTES:
            raise HTTPException(status_code=413, detail="录音最长 60 秒")
        audio.extend(chunk)
    try:
        with wave.open(io.BytesIO(audio)) as wav:
            frames = wav.getnframes()
            valid = (
                wav.getnchannels() == 1
                and wav.getsampwidth() == SAMPLE_WIDTH
                and wav.getframerate() == SAMPLE_RATE
                and 0 < frames <= MAX_FRAMES
                and len(wav.readframes(frames)) == frames * SAMPLE_WIDTH
            )
    except (EOFError, wave.Error):
        valid = False
    if not valid:
        raise HTTPException(status_code=400, detail="录音无效，请重新录制")
    return bytes(audio)


async def transcribe_recording(audio: bytes, *, api_key: str) -> str:
    try:
        async with httpx.AsyncClient(timeout=35) as client:
            response = await client.post(
                "https://api.deepseek.com/v1/tools/asr",
                headers={"Authorization": f"Bearer {api_key}"},
                files={"file": ("voice.wav", audio, "audio/wav")},
            )
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="语音转写暂时不可用，请重新录制") from exc
    text = payload.get("text") if isinstance(payload, dict) else None
    if not isinstance(text, str):
        raise HTTPException(status_code=502, detail="语音转写返回了无效结果，请重试")
    return text.strip()
