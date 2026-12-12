#!/usr/bin/env bash
set -euo pipefail

LOCK_FILE=/var/lock/ai-diary-certbot.lock
LOG_FILE=/var/log/ai-diary-certbot.log
CERT_FILE=/opt/ai-diary/certbot/conf/live/yiye-ip/fullchain.pem

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
    exit 0
fi

exec >>"$LOG_FILE" 2>&1
echo "[$(date -Iseconds)] certificate renewal started"

before_mtime=0
if [[ -f "$CERT_FILE" ]]; then
    before_mtime=$(stat -c %Y "$CERT_FILE")
fi

docker run --rm \
    -v /opt/ai-diary/certbot/conf:/etc/letsencrypt \
    -v /www/server/nginx/html:/var/www/html \
    certbot/certbot:latest renew --quiet --webroot -w /var/www/html

after_mtime=0
if [[ -f "$CERT_FILE" ]]; then
    after_mtime=$(stat -c %Y "$CERT_FILE")
fi

if [[ "$after_mtime" != "$before_mtime" ]]; then
    nginx -t
    nginx -s reload
    echo "[$(date -Iseconds)] certificate renewed and nginx reloaded"
else
    echo "[$(date -Iseconds)] certificate unchanged"
fi
