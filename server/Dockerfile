FROM python:3.12-slim

ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DEFAULT_TIMEOUT=60

WORKDIR /app

RUN groupadd --system --gid 10001 yiye \
    && useradd --system --uid 10001 --gid yiye --no-create-home yiye

COPY requirements.txt ./
RUN pip install --no-cache-dir --retries 5 --index-url "$PIP_INDEX_URL" -r requirements.txt

COPY --chown=yiye:yiye app ./app

RUN mkdir -p /data \
    && chown yiye:yiye /data

USER yiye

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=3).read()"]

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips=*"]
