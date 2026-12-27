# 一页 · AI 日记

一款以对话为入口的 AI 日记 Android 应用。用户与 AI 聊天，系统按逻辑日沉淀对话，并可将当天内容整理成日记；也支持手写、修改和删除日记。

App 版本为 `1.6.4`，后端版本为 `1.7.4`，运营后台版本为 `1.3.0`。发布记录见 GitHub Releases。

在「日记 → 导出」可保存当前账号的全部手写与 AI 日记，支持 Markdown、JSON 和 CSV。

- App API：`https://47.118.55.141/ai-diary/api/v1`
- 运营后台：`https://47.118.55.141/ai-diary/admin/`
- Android 包名：`cn.skylery.yiye`
- 签名 APK 和 SHA-256：[GitHub Releases](https://github.com/skylery124/yiye-ai-diary/releases)

> 当前公网地址使用服务器 IP 的短期 HTTPS 证书，因为 `skylery.cn` 尚未完成阿里云 ICP 备案。备案完成后可切换为域名入口。

## 功能

- 邮箱注册、登录、JWT 登录态持久化。
- 「对话 / 日记 / 我的」三栏底部导航。
- 聊天输入框内可用 DeepSeek 语音转写，识别文字追加到草稿。联网搜索默认关闭，手动开启后仅用于本条消息。
- 支持在输入框下方直接展开「相册 / 文件」，图片压缩后加入对话，文本文件读取摘要供 AI 理解。
- 每个账号最多保存约 `8 MiB` 的附件数据；聊天历史单次最多返回约 `1.5M` 字符图片预览，超过 30 天的图片预览会被清理但保留附件名称等元数据。
- 每次登录进入 App 或从后台回到前台时自动检查新版；发现更新后下载、校验，并直接打开 Android 系统安装界面。
- AI 默认由服务端代理 DeepSeek；也可在「我的 → 我的 AI」接入自己的 OpenAI 兼容 Key。个人 Key 加密保存在服务端，只在调用时解密，不下发到手机端。
- 以凌晨 `04:00` 为逻辑日边界，聊天、日记和日历统一按该规则归档。
- 完整月历、日期选择、聊天与日记标记。
- 点击日历日期进入独立页面，按 AI、手写分组查看当日多篇日记，可单独写作、编辑、删除。
- AI 日记仅用用户本人留下的记录，整理成第一人称的“事、情、念头”，保留具体细节，略去寒暄和应答。同日有新的用户记录时，可以再生成一篇。
- 在「我的」中设置 AI 名称、性格与表达方式：内置 12 种性格预设，另支持最多 `4000` 字的自定义人设；AI 回复按微信式短消息拆分。
- 默认聊天只发一到两条短消息，像朋友一样接话；不机械追问，用户短答后自然收住，也不把人物卡里的生活细节说成此刻正在发生的动作。
- 用户分享今天发生的事时，先回应最具体的情绪点，再留一个与事件有关的接话口；不会只复述事实、空泛说“我懂”或过快结束话题。
- 每个用户有一本独立的长期记忆本，从自己写的日记和本人聊天记录中提取习惯、偏好、重要的人、长期计划、情绪照顾方式和边界；AI 自己的回复不会进入记忆。
- 聊天时会组合「记忆本 + 最近一天日记正文摘录 + 与当前话题相关的旧记忆」，总记忆上下文硬上限为 `1600` 字；无关内容不会整本塞进提示词。
- 每轮聊天后按消息量在后台增量整理，不阻塞回复；每个逻辑日最多自动整理一次。每日 `04:05` 日记任务后还会补整理新日记和日记修改。
- 使用自己的 AI 配置时，聊天、日记、记忆本整理都会走对应服务商；调用记录标记为个人额度，不消耗平台赠送的 `100,000` Token。
- AI 日记包含正文、精准情绪词、可选备忘和精简记忆摘要；测试阶段展示记忆摘要，可在 `app/config.js` 中关闭。
- 日记页提供带图标的统计卡：总篇数、连续记录、累计字数、本月心情与来源分布、近半年趋势、高频情绪词和标签。
- 日记搜索是独立全屏页面，支持标题、正文、标签、情绪词、备忘和心情，搜索结果显示命中片段，点开后可直接阅读日记。
- 日记页可手动生成每周回顾，汇总手写和 AI 日记中的重要事件与反复出现的主题，每条都能打开原日记。
- Android「我的」可开启指纹锁。冷启动或退到后台满 1 分钟后，用系统指纹或设备密码解锁。
- 输入时隐藏底部导航，键盘关闭后恢复；写日记和整理日记均为独立全屏页面。
- 个人主页展示连续记录、日记数量、对话天数、近 7 天活动和模型连接状态。
- 「我的 → 我的 AI」可选择服务商、填写 API Key、Base URL、聊天模型和总结模型；支持测试连接、保存、更新和恢复服务端 AI。
- 每个用户默认获得 `100,000` Token 的 AI 使用额度；额度耗尽后停止新的 AI 对话与日记生成，管理员可随时调整。
- 管理员登录后进入独立控制台页面，可检索用户、停用/恢复账号、调整额度，并查看用户聊天、日记正文、用户摘要、记忆库摘要、AI 调用流水和系统状态。
- 管理员用户详情页可查看长期记忆本的各分区、最近 7 天记忆、整理版本和更新时间。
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
            |                              +-- DeepSeek API / 用户自带兼容 API
            |
            +-- /ai-diary/admin/ --> 管理静态站 127.0.0.1:18081
```

- 前端：原生 HTML/CSS/JavaScript，Capacitor 9 封装为 Android App。
- 后端：FastAPI、SQLAlchemy、SQLite、PyJWT。
- AI：DeepSeek OpenAI 兼容接口；平台 Key 只保存在服务端环境变量，用户 Key 使用 Fernet 加密后落库。
- 部署：Docker Compose、Nginx 反向代理、Let’s Encrypt、防火墙与限流。
- 数据：SQLite 单文件数据库，挂载在服务器 `/opt/ai-diary/data/`。

### 长期记忆

`memory_books` 每个用户一条，保存一份结构化的 JSON 记忆本。服务端会做字段限额、去重和总字数压缩，避免模型把记忆本写成流水账：

- `summary`：一句整体认识。
- `facts` / `habits` / `preferences`：稳定事实、生活节奏、喜欢与不喜欢。
- `people` / `projects`：重要的人、正在做的事和长期计划。
- `emotional` / `boundaries`：压力时的表现与有效安慰方式、明确雷点。
- `recent`：最近 7 天，每天一行短记。

整理流程只读取用户消息、AI 日记和手写日记，不读取 AI 回复。聊天后更新使用独立数据库会话并在回复返回后执行；同一用户的多个整理任务会串行化。`last_message_id` 只推进到实际参与本次整理的最后一轮消息，`last_compacted_at` 使用读取素材前的快照时间，避免整理期间新到的消息或日记被误标记为已处理。

用户可在「我的 → 记忆本」查看当前内容并手动更新。测试阶段入口默认展示；正式隐藏入口时在 `app/config.js` 设置 `showMemoryBook: false`，若要彻底停用服务端记忆则同时设置 `MEMORY_ENABLED=false`。

记忆 API：

```text
GET  /v1/memory          读取当前用户记忆本
POST /v1/memory/refresh  手动增量整理；使用平台 AI 时消耗额度
DELETE /v1/memory        清空长期记忆；旧日记和聊天不会重新自动进入记忆
```

记忆本属于辅助理解，不是用户档案的事实数据库；它只应保存对后续陪谈仍有意义的稳定信息。密码、密钥、账号、证件、银行卡、精确住址等敏感内容不应写入。

服务端会对整理结果做确定性脱敏，至少覆盖 API Key、密码/口令、身份证号、银行卡号和手机号。记忆本按新增内容增量更新，不会每次重扫全部历史；界面中的“日记库共 X 天”表示用户日记总天数，不代表本次整理覆盖了全部日记。

### 个人 AI 配置

用户可以在 App 的「我的 → 我的 AI」里选择 DeepSeek、OpenAI、通义千问、Moonshot 或自定义 OpenAI 兼容接口。保存前可以测试连接，之后聊天、日记生成和记忆本整理都会优先使用个人配置。

```text
GET    /v1/profile/ai       读取连接状态，只返回服务商、模型和 Key 末四位
PUT    /v1/profile/ai       保存或更新个人配置
DELETE /v1/profile/ai       删除个人 Key，恢复服务端 AI
POST   /v1/profile/ai/test  发起一次极短连接测试
```

- API Key 使用由 `JWT_SECRET` 派生的 Fernet 密钥加密后写入 SQLite；管理接口只返回 `ai_access` 摘要，不返回明文 Key。
- 自定义 Base URL 必须是公开 HTTPS 地址，只允许 443 端口；本机、内网、保留地址、含账号密码或查询参数的地址会被拒绝。
- 个人配置的调用流水使用 `billing_source=user`，不占用平台额度；管理员仍可看到调用次数、Token 用量和错误数，但看不到 Key。
- 删除个人配置后，后续请求立即回到服务端 AI；已经生成的日记和记忆本不会删除。
- 轮换 `JWT_SECRET` 会使现有登录态失效，也会让已经保存的个人 AI Key 无法解密；用户需要重新填写 Key。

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

本地运行时在 `server/.env` 中配置；Docker Compose 读取仓库根目录的 `./.env`，两者不要混用。

- 本地开发将 `DATABASE_URL` 改为 `sqlite:///./data/yiye.db`；Docker 部署保持 `sqlite:////data/yiye.db`。
- `JWT_SECRET`：至少 32 字节的随机值。
- `ADMIN_USERNAME`、`ADMIN_PASSWORD`：后台管理员凭据。
- `AI_API_KEY`：平台默认 DeepSeek API Key。用户也可以在 App 内配置自己的 Key 覆盖它。
- 「联网搜索」复用后端配置的官方 DeepSeek `AI_API_KEY`，通过 [DeepSeek 网页搜索 API](https://api-docs.deepseek.com/zh-cn/guides/search/) 发起搜索。选项默认关闭，开启后仅对下一条文字消息生效。搜索接口接收该条消息的前 400 个字符，回复下方可展开搜索来源。
- `AI_BASE_URL`、`AI_CHAT_MODEL`、`AI_SUMMARY_MODEL`：模型配置。
- `MEMORY_ENABLED`：设为 `false` 时服务端不再读写或注入长期记忆；默认 `true`。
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
Copy-Item android\app\build\outputs\apk\release\app-release.apk dist\yiye-1.5.0-release.apk -Force
```

验证签名：

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\build-tools\<版本>\apksigner.bat" verify --verbose --print-certs dist\yiye-1.5.0-release.apk
```

当前 APK 使用 APK Signature Scheme v2 签名。

## Android 自动发布

已安装旧版的手机登录并打开 App 后，会在每次进入或回到前台时自动检查、下载并校验新版，随后直接打开 Android 系统安装界面；也可以在「我的 → 检查应用更新」手动检查。安装更新时仍需要按 Android 系统提示确认，普通应用不能绕过这一步。首次更新需要允许「一页」安装未知来源应用，授权返回后会自动继续。

1. 更新 `android/app/build.gradle` 的 `versionName` 和 `versionCode`。同步更新 `package.json`、锁文件与 Web 版本标记。每次发布都要提高 `versionCode`。
2. 将代码推送至 GitHub，再推送对应标签，例如 `git tag v1.2.1` 和 `git push origin v1.2.1`。
3. [Android Release 工作流](https://github.com/skylery124/yiye-ai-diary/actions/workflows/android-release.yml) 自动构建、核验签名、保存私有 Release 并更新 App 的下载入口。后端代码升级仍走服务器部署流程。

发布新版前先升级后端并备份 SQLite。v1.5.0 对应后端 `1.6.1`，新增独立日记搜索页、日记统计、用户自带 AI 配置、用户级长期记忆本、后台 AI 接入与计费拆分面板；后端 `1.6.1` 进一步收紧聊天追问节奏，禁止编造“正在摆杯子”等现实动作，并约束用户短答后的连续盘问。旧数据库启动时会自动补齐新字段并创建 `memory_books` 表。图片仍会压缩到最长边 960 像素后保存预览，不把图片内容发送给模型；PDF、Word 等二进制文件目前只显示文件卡片，不提取正文。

`v1.4.0` 已由 GitHub Actions `48965539345` 成功构建并发布。GitHub Release 资产与 App 更新源均指向 `versionCode=5`、`versionName=1.4.0`，SHA-256 为 `a1cc5f644f1099deed53fa6209fa5d55e953bfaac9517a9b29d539d783d70c26`，APK v2 签名证书 SHA-256 为 `46dc2e168b7c7a9e7c3a88357b5f645d633cff5a38583921029b63e6c817a783`。

`v1.4.1` 已由 GitHub Actions `48968973645` 成功构建并发布：首页顶部收敛为日期与三个小图标（整理日记、写日记、历史对话），并接入 Android 原生返回事件，侧滑或系统返回会先关闭弹层、退出子页面和日记详情，再回到对话页，最后才退出 App。该版本 `versionCode=6`、`versionName=1.4.1`，SHA-256 为 `0358b4f8f7ce4e6b8275c64728e90b5e6fa2d8caeb9a4b51e127b102f393f3c0`，APK v2 签名证书 SHA-256 仍为 `46dc2e168b7c7a9e7c3a88357b5f645d633cff5a38583921029b63e6c817a783`。

`v1.5.0` 已由 GitHub Actions `48979927282` 成功构建并发布：新增每用户长期记忆本、聊天上下文压缩、记忆本查看/手动更新/清空、后台记忆本面板、人格卡片和个人 AI 配置。该版本 `versionCode=7`、`versionName=1.5.0`，APK 大小 `1212081` 字节，SHA-256 为 `c0d2e8b66dee8ca405184b8443c9b3c2214992868d1508112c12b768c7dd5d98`，APK v2 签名证书 SHA-256 仍为 `46dc2e168b7c7a9e7c3a88357b5f645d633cff5a38583921029b63e6c817a783`。

后端 `v1.6.1` 已于 2026-12-12 部署，无需更新 App：聊天改为默认一条、最多两条的口语化回复；连续追问和用户短答后的盘问会被收紧，普通日常问题不再机械自证 AI 身份，也不会把虚构人物卡当作当前现实动作。用户讲当天发生的事时，会先给具体情绪回应，再顺着事件继续聊。已用真实 DeepSeek 连续验证工作受挫、朋友冲突、开心小事、日常好事、八卦、情绪、闲聊、实际问题和低落场景。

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

- 平台 DeepSeek API Key 只存在服务端环境变量；用户 Key 加密落库且不回传手机端。两者都不会写入 APK、前端源码或 Git。
- 使用服务端 AI 时，聊天、日记和记忆素材只发送给平台配置的模型服务；使用个人 AI 时，这些内容会发送给用户选择的服务商。接入页会明确提示这一点。
- 管理员密码只存在私有环境变量文件中，不写入 README、项目记录或聊天。
- Android 签名文件与密码位于仓库外的私有配置目录。
- App 禁止明文 HTTP，`allowBackup=false`。
- API 使用 JWT，用户停用后已有令牌失效。
- 管理后台的用户聊天、日记正文和长期记忆本仅对管理员开放，用于运营排查；管理员应遵守隐私边界，不导出或外传用户内容。用户端文案会明确说明这一点，并提供清空记忆本入口。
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
- 尚未实现找回密码、邮箱验证和账号注销。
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
