# 一页 App API 与运营后台的共用 location。
# 由域名 server 块和公网 IP 的 HTTPS server 块共同 include。

location = /ai-diary {
    return 308 /ai-diary/admin/;
}

location = /ai-diary/ {
    return 308 /ai-diary/admin/;
}

location = /ai-diary/admin {
    return 308 /ai-diary/admin/;
}

location = /ai-diary/api/v1/auth/login {
    limit_req zone=yiye_auth burst=4 nodelay;
    limit_req_status 429;
    client_max_body_size 256k;
    proxy_pass http://127.0.0.1:18080/v1/auth/login;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_read_timeout 60s;
    proxy_hide_header Server;
    add_header Cache-Control "no-store" always;
}

location = /ai-diary/api/v1/auth/register {
    limit_req zone=yiye_auth burst=4 nodelay;
    limit_req_status 429;
    client_max_body_size 256k;
    proxy_pass http://127.0.0.1:18080/v1/auth/register;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_read_timeout 60s;
    proxy_hide_header Server;
    add_header Cache-Control "no-store" always;
}

location = /ai-diary/api/admin-api/auth/login {
    limit_req zone=yiye_auth burst=4 nodelay;
    limit_req_status 429;
    client_max_body_size 256k;
    proxy_pass http://127.0.0.1:18080/admin-api/auth/login;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_read_timeout 60s;
    proxy_hide_header Server;
    add_header Cache-Control "no-store" always;
}

location = /ai-diary/api/v1/android-releases/publish {
    limit_req zone=yiye_auth burst=2 nodelay;
    limit_req_status 429;
    client_max_body_size 20m;
    proxy_pass http://127.0.0.1:18080/v1/android-releases/publish;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 60s;
    proxy_hide_header Server;
    add_header Cache-Control "no-store" always;
}

location ^~ /ai-diary/api/ {
    limit_req zone=yiye_api burst=30 nodelay;
    limit_req_status 429;
    client_max_body_size 256k;
    proxy_pass http://127.0.0.1:18080/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_connect_timeout 5s;
    proxy_send_timeout 180s;
    proxy_read_timeout 180s;
    proxy_buffering off;
    proxy_hide_header Server;
    add_header Cache-Control "no-store" always;
}

location ^~ /ai-diary/admin/ {
    proxy_pass http://127.0.0.1:18081/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    proxy_hide_header Server;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header X-Frame-Options "DENY" always;
}
