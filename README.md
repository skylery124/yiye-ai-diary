# 一页 · AI 日记

一款以对话为入口的 AI 日记 Android 应用。用户与 AI 聊天，系统按逻辑日沉淀对话，并可将当天内容整理成日记；也支持手写、修改和删除日记。

App 开发版本：`1.4.1`；后端：`1.5.2`；运营后台：`1.2.1`。已发布版本见 GitHub Releases。

- App API：`https://47.118.55.141/ai-diary/api/v1`
- 运营后台：`https://47.118.55.141/ai-diary/admin/`
- Android 包名：`cn.skylery.yiye`
- 签名 APK 和 SHA-256：[GitHub Releases](https://github.com/skylery124/yiye-ai-diary/releases)

> 当前公网地址使用服务器 IP 的短期 HTTPS 证书，因为 `skylery.cn` 尚未完成阿里云 ICP 备案。备案完成后可切换为域名入口。

## 功能

- 邮箱注册、登录、JWT 登录态持久化。
- 「对话 / 日记 / 我的」三栏底部导航。
- 聊天输入框空时显示语音和更多操作；输入文字或添加附件后切换为发送按钮。
- 支持在输入框下方直接展开「相册 / 文件」，图片压缩后加入对话，文本文件读取摘要供 AI 理解。
- 每个账号最多保存约 `8 MiB` 的附件数据；聊天历史单次最多返回约 `1.5M` 字符图片预览，超过 30 天的图片预览会被清理但保留附件名称等元数据。
- 每次登录进入 App 或从后台回到前台时自动检查新版；发现更新后下载、校验，并直接打开 Android 系统安装界面。
- AI 对话由服务端代理 DeepSeek，API Key 不进入手机端。
- 以凌晨 `04:00` 为逻辑日边界，聊天、日记和日历统一按该规则归档。
- 完整月历、日期选择、聊天与日记标记。
- 点击日历日期进入独立页面，按 AI、手写分组查看当日多篇日记，可单独写作、编辑、删除。
- AI 日记仅用用户本人留下的记录，略去寒暄和应答。同日有新的用户记录时，可以再生成一篇。
- 在「我的」中设置 AI 名称、性格与表达方式；对话使用最近日记的精简记忆。
- AI 日记包含用户阅读的正文、情绪和精简记忆摘要；测试阶段展示记忆摘要，可在 `app/config.js` 中关闭。
- 日历以颜色标记日记心情，支持搜索标题、正文、标签和心情，并在独立页面阅读日记。
- 输入时隐藏底部导航，键盘关闭后恢复；写日记和整理日记均为独立全屏页面。
- 个人主页展示连续记录、日记数量、对话天数、近 7 天活动和模型连接状态。
- 每个用户默认获得 `100,000` Token 的 AI 使用额度；额度耗尽后停止新的 AI 对话与日记生成，管理员可随时调整。
- 管理员登录后进入独立控制台页面，可检索用户、停用/恢复账号、调整额度，并查看用户聊天、日记正文、用户摘要、记忆库摘要、AI 调用流水和系统状态。
- 每日自动补生成上一个逻辑日的日记，最多补齐 7 天。

## 技术架构

```text
Android WebView / Capacitor
            |
            | HTTPS + JWT
            v
        Nginx (443)
            |
            +-- /ai-diary/api/ ----> FastAPI 127.0.0.1:18080
            |                              |
            |                              +-- SQLite /data/yiye.db
            |                              +-- DeepSeek API
            |
            +-- /ai-diary/admin/ --> 管理静态站 127.0.0.1:18081
```

- 前端：原生 HTML/CSS/JavaScript，Capacitor 9 封装为 Android App。
- 后端：FastAPI、SQLAlchemy、SQLite、PyJWT。
- AI：DeepSeek OpenAI 兼容接口，密钥只保存在服务端环境变量。
- 部署：Docker Compose、Nginx 反向代理、Let’s Encrypt、防火墙与限流。
- 数据：SQLite 单文件数据库，挂载在服务器 `/opt/ai-diary/data/`。

## 目录

| 路径 | 用途 |
|---|---|
| `app/` | App 与移动网页共用的前端源码 |
| `android/` | Capacitor Android 工程 |
| `server/app/` | FastAPI 应用、模型、鉴权、AI 服务与管理 API |
| `server/admin-web/` | 运营后台静态页面 |
| `server/tests/smoke_api.py` | 自动化 API 冒烟测试 |
| `deploy/` | 管理端镜像、Nginx 和证书续期脚本 |
| `docker-compose.yml` | API 与管理站容器编排 |
| `dist/` | 可安装的签名 APK |
| `assets/` | 图标、启动图和 Android 资源源文件 |
| `.project-os/` | 项目生命周期记录和验收截图 |

## 本地运行

### 1. 后端

需要 Python 3.12 左右版本。

```powershell
cd server
Copy-Item .env.example .env
python -m venv ..\.venv
..\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

在 `server/.env` 中配置：

- 本地开发将 `DATABASE_URL` 改为 `sqlite:///./data/yiye.db`；Docker 部署保持 `sqlite:////data/yiye.db`。
- `JWT_SECRET`：至少 32 字节的随机值。
- `ADMIN_USERNAME`、`ADMIN_PASSWORD`：后台管理员凭据。
- `AI_API_KEY`：DeepSeek API Key。
- `AI_BASE_URL`、`AI_CHAT_MODEL`、`AI_SUMMARY_MODEL`：模型配置。
- `ALLOWED_ORIGINS`：本地调试来源和正式 App 来源。

不要提交 `.env`、密钥、管理员密码或 Android 签名文件。

### 2. 网页与 App 前端

本地静态预览：

```powershell
python -m http.server 4173 --bind 127.0.0.1 --directory app
```

打开 `http://127.0.0.1:4173/`。`app/config.js` 会在本地端口自动使用 `http://127.0.0.1:8000/v1`，其他环境默认使用生产 API。

本地运营后台由 FastAPI 挂载在 `http://127.0.0.1:8000/admin-ui/`；正式环境由独立 Nginx 容器提供。

### 3. API 冒烟测试

先启动本地后端，再执行：

```powershell
$env:BASE_URL = "http://127.0.0.1:8000"
$env:ADMIN_USERNAME = "<本地管理员用户名>"
$env:ADMIN_PASSWORD = "<本地管理员密码>"
.\.venv\Scripts\python.exe server\tests\smoke_api.py
```

测试覆盖健康检查、注册登录、聊天、日记生成/编辑/删除、日历、个人统计和管理员接口。测试会产生临时用户，测试后应按环境策略清理。

## Android 构建

### 环境

- JDK 21
- Android SDK Platform 37 / Build Tools
- Node.js 22+

### 同步前端

```powershell
npx cap sync android
```

### 构建签名 Release APK

签名信息不得写入仓库。可在构建环境中设置以下变量：

- `YIYE_RELEASE_STORE_FILE`
- `YIYE_RELEASE_STORE_PASSWORD`
- `YIYE_RELEASE_KEY_ALIAS`
- `YIYE_RELEASE_KEY_PASSWORD`

```powershell
$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot"
$env:ANDROID_SDK_ROOT = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_HOME = $env:ANDROID_SDK_ROOT
npx cap sync android
Push-Location android
.\gradlew.bat assembleRelease
Pop-Location
Copy-Item android\app\build\outputs\apk\release\app-release.apk dist\yiye-1.4.0-release.apk -Force
```

验证签名：

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\build-tools\<版本>\apksigner.bat" verify --verbose --print-certs dist\yiye-1.4.0-release.apk
```

当前 APK 使用 APK Signature Scheme v2 签名。

## Android 自动发布

已安装旧版的手机登录并打开 App 后，会在每次进入或回到前台时自动检查、下载并校验新版，随后直接打开 Android 系统安装界面；也可以在「我的 → 检查应用更新」手动检查。安装更新时仍需要按 Android 系统提示确认，普通应用不能绕过这一步。首次更新需要允许「一页」安装未知来源应用，授权返回后会自动继续。

1. 更新 `android/app/build.gradle` 的 `versionName` 和 `versionCode`。同步更新 `package.json`、锁文件与 Web 版本标记。每次发布都要提高 `versionCode`。
2. 将代码推送至 GitHub，再推送对应标签，例如 `git tag v1.2.1` 和 `git push origin v1.2.1`。
3. [Android Release 工作流](https://github.com/skylery124/yiye-ai-diary/actions/workflows/android-release.yml) 自动构建、核验签名、保存私有 Release 并更新 App 的下载入口。后端代码升级仍走服务器部署流程。

发布新版前先升级后端并备份 SQLite。v1.4.0 对应后端 `1.5.2`，聊天消息新增附件元数据，旧消息自动迁移为无附件；App 端按日记编号编辑或删除单篇。图片会压缩到最长边 960 像素后保存预览，不把图片内容发送给模型；PDF、Word 等二进制文件目前只显示文件卡片，不提取正文。

`v1.4.0` 已由 GitHub Actions `48965539345` 成功构建并发布。GitHub Release 资产与 App 更新源均指向 `versionCode=5`、`versionName=1.4.0`，SHA-256 为 `a1cc5f644f1099deed53fa6209fa5d55e953bfaac9517a9b29d539d783d70c26`，APK v2 签名证书 SHA-256 为 `46dc2e168b7c7a9e7c3a88357b5f645d633cff5a38583921029b63e6c817a783`。

`v1.4.1` 已由 GitHub Actions `48968973645` 成功构建并发布：首页顶部收敛为日期与三个小图标（整理日记、写日记、历史对话），并接入 Android 原生返回事件，侧滑或系统返回会先关闭弹层、退出子页面和日记详情，再回到对话页，最后才退出 App。该版本 `versionCode=6`、`versionName=1.4.1`，SHA-256 为 `0358b4f8f7ce4e6b8275c64728e90b5e6fa2d8caeb9a4b51e127b102f393f3c0`，APK v2 签名证书 SHA-256 仍为 `46dc2e168b7c7a9e7c3a88357b5f645d633cff5a38583921029b63e6c817a783`。

签名材料与发布凭证分别通过仓库的 Actions Secrets 注入。服务端设置 `ANDROID_RELEASE_PUBLISH_TOKEN`，并由现有 HTTPS 反向代理接收发布包。手机使用 App 登录态下载文件，校验 SHA-256、包名、版本号和签名。

## 服务器部署

当前服务器目录为 `/opt/ai-diary`。

```bash
cd /opt/ai-diary
docker compose up -d --build
docker compose ps
docker compose logs -f api
```

服务约束：

- API 容器以 `10001:10001` 非 root 用户运行。
- 两个容器均为只读根文件系统，使用 tmpfs 和健康检查。
- API 仅监听 `127.0.0.1:18080`，管理站仅监听 `127.0.0.1:18081`。
- 数据持久化在 `/opt/ai-diary/data/`。
- Nginx 对外提供 `/ai-diary/api/` 与 `/ai-diary/admin/`，不直接暴露内部端口。
- Nginx 对登录/注册和普通 API 分别限流。

更新前端静态资源时，执行：

```bash
cd /opt/ai-diary
docker compose up -d --build admin
```

更新后端时，执行：

```bash
cd /opt/ai-diary
docker compose up -d --build api
```

修改 Nginx 后先检查再重载：

```bash
nginx -t
nginx -s reload
```

## HTTPS 与 ICP

`skylery.cn` 未完成 ICP 备案时，阿里云会拦截该域名的 80/443 访问。目前的可用入口使用服务器公网 IP 的短期 Let’s Encrypt 证书：

- 证书目录：`/opt/ai-diary/certbot/conf/live/yiye-ip/`
- 续期脚本：`/opt/ai-diary/renew-cert.sh`
- Cron：`/etc/cron.d/ai-diary-certbot`，每天 `03:17`
- 当前证书到期时间：`2026-12-18T08:55:35Z`（北京时间 16:55:35）

脚本在证书更新后执行 `nginx -t` 并重载 Nginx。可手动演练：

```bash
/opt/ai-diary/renew-cert.sh
tail -n 50 /var/log/ai-diary-certbot.log
```

备案完成后：

1. 配置 `skylery.cn` DNS。
2. 将 `deploy/nginx/ai-diary.conf` 挂载到域名 server 块。
3. 将 `app/config.js` 的生产 API 改为域名地址。
4. 同步更新 `ALLOWED_ORIGINS`。
5. 重新构建并发布 APK。

## 安全说明

- DeepSeek API Key 只存在服务端，不写入 APK、前端源码或 Git。
- 管理员密码只存在私有环境变量文件中，不写入 README、项目记录或聊天。
- Android 签名文件与密码位于仓库外的私有配置目录。
- App 禁止明文 HTTP，`allowBackup=false`。
- API 使用 JWT，用户停用后已有令牌失效。
- 管理后台的用户聊天与日记正文仅对管理员开放，用于运营排查；管理员应遵守隐私边界，不导出或外传用户内容。
- SQLite 备份、迁移和维护操作应针对实际数据文件进行，并保留可恢复副本。

## 已完成验收

- v1.1 的公网接口使用真实 DeepSeek 通过冒烟测试，覆盖人格、记忆摘要、日记搜索及后台管理。
- v1.1 的模拟器 Debug WebView 验证注册、人格设置和输入时隐藏底栏。签名 Release 在模拟器安装并冷启动至登录页，仍需真机完整验收。
- 签名 Release APK 在 Android 模拟器安装并启动。
- App 内完成注册、退出、重新登录和登录态恢复。
- App 内完成 DeepSeek 对话，收到符合上下文的中文回复。
- 将当天聊天生成日记，日历和日记详情正确更新。
- 编辑日记后成功保存，AI 来源正确切换为用户手写。
- 删除日记后当天聊天保留，可重新整理。
- 完整月历、日期标记、个人主页和近 7 天统计正常显示。
- 公网 App API、管理后台和健康检查返回 `200`。
- 管理员账号可登录并访问统计与系统状态接口。
- 语音入口已接原生语音识别插件；当前模拟器没有系统语音识别服务，会显示可读的错误提示，不阻塞文字输入。

验收截图位于 `.project-os/work/`。

## 已知限制

- 目前是单机 SQLite 部署，适合小规模验证，不适合多实例水平扩展。
- 尚未实现找回密码、邮箱验证、账号注销和数据导出。
- 自动日记由服务端定时任务处理；服务停机期间最多补 7 天。
- IP 地址 HTTPS 依赖短期证书自动续期，建议备案完成后切换到域名证书。
- 语音识别依赖手机系统是否提供语音识别服务。

## 发布前检查

```powershell
node --check app\app.js
node --check server\admin-web\admin.js
.\.venv\Scripts\python.exe -m compileall server\app
```

发布时同时确认：

- 生产 API 健康检查正常。
- 管理后台可登录。
- APK 签名、版本号和 SHA-256 已记录。
- 生产测试账号已清理或停用，测试日记已清理。
- 证书续期任务正常。
