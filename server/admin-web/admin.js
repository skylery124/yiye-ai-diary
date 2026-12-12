const API_BASE = (() => {
  if (window.YIYE_ADMIN_API_BASE) return window.YIYE_ADMIN_API_BASE;
  if (location.pathname.startsWith("/ai-diary/admin")) return "/ai-diary/api/admin-api";
  if (location.pathname.startsWith("/admin-ui")) return "/admin-api";
  return "/ai-diary/api/admin-api";
})();

const state = {
  token: sessionStorage.getItem("yiye_admin_token") || "",
  adminName: sessionStorage.getItem("yiye_admin_name") || "admin",
  page: "overview",
  stats: null,
  usersPage: 1,
  usersQuery: "",
  diariesPage: 1,
  diariesQuery: "",
  system: null,
};

const els = {
  loginView: document.querySelector("#loginView"),
  adminView: document.querySelector("#adminView"),
  loginForm: document.querySelector("#loginForm"),
  loginButton: document.querySelector("#loginButton"),
  loginError: document.querySelector("#loginError"),
  username: document.querySelector("#adminUsername"),
  password: document.querySelector("#adminPassword"),
  togglePassword: document.querySelector("#togglePassword"),
  pageContent: document.querySelector("#pageContent"),
  pageTitle: document.querySelector("#pageTitle"),
  adminName: document.querySelector("#adminName"),
  logicalDate: document.querySelector("#logicalDate"),
  refreshButton: document.querySelector("#refreshButton"),
  logoutButton: document.querySelector("#logoutButton"),
  toast: document.querySelector("#toast"),
};

let toastTimer;

function showToast(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add("is-visible");
  toastTimer = setTimeout(() => els.toast.classList.remove("is-visible"), 2200);
}

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    logout(false);
    throw new Error(data.detail || "登录状态已失效");
  }
  if (!response.ok) {
    throw new Error(data.detail || `请求失败（${response.status}）`);
  }
  return data;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatNumber(value) {
  return new Intl.NumberFormat("zh-CN").format(Number(value || 0));
}

function formatBytes(bytes) {
  const size = Number(bytes || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function setAuth(token, name) {
  state.token = token;
  state.adminName = name;
  sessionStorage.setItem("yiye_admin_token", token);
  sessionStorage.setItem("yiye_admin_name", name);
}

function logout(show = true) {
  state.token = "";
  sessionStorage.removeItem("yiye_admin_token");
  sessionStorage.removeItem("yiye_admin_name");
  els.adminView.hidden = true;
  els.loginView.hidden = false;
  els.loginError.textContent = "";
  if (show) showToast("已退出管理后台");
}

function showAdminShell() {
  els.loginView.hidden = true;
  els.adminView.hidden = false;
  els.adminName.textContent = state.adminName;
  renderPage();
}

async function bootstrap() {
  if (!state.token) {
    els.loginView.hidden = false;
    return;
  }
  try {
    await loadOverview();
    showAdminShell();
  } catch {
    logout(false);
  }
}

async function loadOverview() {
  state.stats = await api("/stats");
  els.logicalDate.textContent = `${state.stats.system.logical_date} · 04:00 换日`;
}

function renderPage() {
  const titles = {
    overview: "运营概览",
    users: "用户管理",
    diaries: "日记数据",
    system: "系统状态",
  };
  els.pageTitle.textContent = titles[state.page] || "运营后台";
  document.querySelectorAll(".side-link").forEach((item) => {
    item.classList.toggle("is-active", item.dataset.page === state.page);
  });

  if (state.page === "overview") renderOverview();
  if (state.page === "users") renderUsers();
  if (state.page === "diaries") renderDiaries();
  if (state.page === "system") renderSystem();
}

function statCard(icon, label, value, note) {
  return `
    <article class="stat-card">
      <span class="stat-icon">${icon}</span>
      <div>
        <p class="stat-label">${escapeHtml(label)}</p>
        <strong class="stat-value">${escapeHtml(value)}</strong>
        <small class="stat-note">${escapeHtml(note)}</small>
      </div>
    </article>
  `;
}

const icons = {
  users: `<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M2.8 19.5c.5-3.4 2.8-5.3 6.2-5.3s5.7 1.9 6.2 5.3M17 9.8a3.1 3.1 0 0 0 0-5.8M17 14.6c2.3.4 3.8 2 4.2 4.9"/></svg>`,
  book: `<svg viewBox="0 0 24 24"><path d="M2.8 4.2h5.6a3.4 3.4 0 0 1 3.4 3.4v13a2.8 2.8 0 0 0-2.8-2.8H2.8ZM21.2 4.2h-5.6a3.4 3.4 0 0 0-3.4 3.4v13a2.8 2.8 0 0 1 2.8-2.8h6.2Z"/></svg>`,
  chat: `<svg viewBox="0 0 24 24"><path d="M20.5 14.8a2.5 2.5 0 0 1-2.5 2.5H8.2L3.5 21V5.5A2.5 2.5 0 0 1 6 3h12a2.5 2.5 0 0 1 2.5 2.5Z"/></svg>`,
  token: `<svg viewBox="0 0 24 24"><path d="M12 2.8c.5 4.4 2.7 6.6 7.1 7.1-4.4.5-6.6 2.7-7.1 7.1-.5-4.4-2.7-6.6-7.1-7.1 4.4-.5 6.6-2.7 7.1-7.1Z"/><path d="M19 16.2c.2 1.8 1 2.6 2.8 2.8-1.8.2-2.6 1-2.8 2.8-.2-1.8-1-2.6-2.8-2.8 1.8-.2 2.6-1 2.8-2.8Z"/></svg>`,
  search: `<svg viewBox="0 0 24 24"><circle cx="10.7" cy="10.7" r="6.4"/><path d="m15.5 15.5 4.1 4.1"/></svg>`,
};

async function ensureOverview() {
  if (!state.stats) await loadOverview();
}

async function renderOverview() {
  els.pageContent.innerHTML = '<div class="page-loading">正在加载运营数据…</div>';
  try {
    await ensureOverview();
    const { stats, daily_activity, recent_users, system } = state.stats;
    const maxActivity = Math.max(
      1,
      ...daily_activity.map((item) => Math.max(item.messages, item.diaries * 2))
    );

    els.pageContent.innerHTML = `
      <div class="overview-grid">
        ${statCard(icons.users, "注册用户", formatNumber(stats.total_users), `${formatNumber(stats.active_users)} 个可用账号`)}
        ${statCard(icons.chat, "对话消息", formatNumber(stats.total_messages), "按凌晨 4 点归入日记日")}
        ${statCard(icons.book, "已生成日记", formatNumber(stats.total_diaries), "AI 整理与手写合计")}
        ${statCard(icons.token, "本月 Token", formatNumber(stats.tokens_this_month), `今日 AI 调用 ${formatNumber(stats.ai_calls_today)} 次`)}
      </div>

      <div class="content-grid">
        <section class="panel">
          <div class="panel-heading">
            <div>
              <h2>近 14 天使用节奏</h2>
              <p>绿色为消息量，陶土色为日记数量</p>
            </div>
            <span class="panel-badge">${escapeHtml(system.model)}</span>
          </div>
          <div class="activity-chart">
            ${daily_activity
              .map(
                (item) => `
                <div class="activity-col" title="${item.date}：${item.messages} 条消息，${item.diaries} 篇日记">
                  <div class="activity-bars">
                    <span class="activity-bar" style="height:${Math.max(2, (item.messages / maxActivity) * 100)}%"></span>
                    <span class="activity-bar activity-bar--diary" style="height:${Math.max(2, ((item.diaries * 2) / maxActivity) * 100)}%"></span>
                  </div>
                  <small>${item.date.slice(5)}</small>
                </div>
              `
              )
              .join("")}
          </div>
          <div class="legend"><span><i></i>消息</span><span><i></i>日记</span></div>
        </section>

        <section class="panel">
          <div class="panel-heading">
            <div>
              <h2>新近用户</h2>
              <p>账号创建时间倒序</p>
            </div>
            <button class="row-action" type="button" data-jump="users">全部用户</button>
          </div>
          <div class="recent-list">
            ${
              recent_users.length
                ? recent_users
                    .map(
                      (user) => `
                    <article class="recent-user">
                      <span class="mini-avatar">${escapeHtml(user.nickname.slice(0, 1))}</span>
                      <div>
                        <strong>${escapeHtml(user.nickname)}</strong>
                        <small>${escapeHtml(user.email)}</small>
                      </div>
                      <time>${formatDate(user.created_at).slice(0, 5)}</time>
                    </article>
                  `
                    )
                    .join("")
                : '<div class="empty-state">还没有用户注册</div>'
            }
          </div>
        </section>
      </div>

      <div class="content-grid" style="margin-top:14px">
        <section class="panel">
          <div class="panel-heading">
            <div>
              <h2>服务状态</h2>
              <p>关键运行参数，不显示任何密钥</p>
            </div>
            <span class="status-pill">${system.ai_configured ? "AI 已连接" : "AI 未配置"}</span>
          </div>
          <div class="info-list">
            <div class="info-row"><span>AI 服务</span><strong>${escapeHtml(system.provider)} · ${escapeHtml(system.model)}</strong></div>
            <div class="info-row"><span>日记模型</span><strong>${escapeHtml(system.summary_model)}</strong></div>
            <div class="info-row"><span>自然日界线</span><strong>${escapeHtml(system.timezone)} · ${system.boundary_hour}:00</strong></div>
            <div class="info-row"><span>自动整理</span><strong>每日 04:05 处理上一日</strong></div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-heading">
            <div>
              <h2>健康提示</h2>
              <p>最近 24 小时的 AI 异常</p>
            </div>
            <span class="panel-badge">${formatNumber(stats.ai_errors_24h)} 次异常</span>
          </div>
          <div class="info-list">
            <div class="info-row"><span>数据库体积</span><strong>${formatBytes(stats.database_size)}</strong></div>
            <div class="info-row"><span>AI 状态</span><strong>${system.ai_configured ? "密钥已在服务端注入" : "等待配置密钥"}</strong></div>
            <div class="info-row"><span>用户可访问</span><strong>${formatNumber(stats.active_users)} / ${formatNumber(stats.total_users)}</strong></div>
            <div class="info-row"><span>服务环境</span><strong>Docker · Nginx 反向代理</strong></div>
          </div>
        </section>
      </div>
    `;

    els.pageContent.querySelector("[data-jump='users']")?.addEventListener("click", () => {
      state.page = "users";
      renderPage();
    });
  } catch (error) {
    els.pageContent.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function renderUsers() {
  els.pageContent.innerHTML = `
    <div class="toolbar">
      <p>管理 App 用户与启用状态，不展示用户密码。</p>
      <label class="search-field">
        ${icons.search}
        <input id="userSearch" type="search" placeholder="搜索昵称或邮箱" value="${escapeHtml(state.usersQuery)}" />
      </label>
    </div>
    <div id="usersContent"><div class="page-loading">正在加载用户…</div></div>
  `;

  const searchInput = document.querySelector("#userSearch");
  let debounce;
  searchInput.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.usersQuery = searchInput.value.trim();
      state.usersPage = 1;
      loadUsers();
    }, 280);
  });

  await loadUsers();
}

async function loadUsers() {
  const content = document.querySelector("#usersContent");
  if (!content) return;
  content.innerHTML = '<div class="page-loading">正在加载用户…</div>';
  try {
    const params = new URLSearchParams({
      page: String(state.usersPage),
      page_size: "20",
      q: state.usersQuery,
    });
    const data = await api(`/users?${params}`);
    content.innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>用户</th>
              <th>状态</th>
              <th>日记</th>
              <th>消息</th>
              <th>最近对话</th>
              <th>加入时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${
              data.items.length
                ? data.items
                    .map(
                      (user) => `
                <tr>
                  <td>
                    <div class="table-user">
                      <span class="mini-avatar">${escapeHtml(user.nickname.slice(0, 1))}</span>
                      <div>
                        <strong>${escapeHtml(user.nickname)}</strong>
                        <small>${escapeHtml(user.email)}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="status-pill ${user.is_active ? "" : "status-pill--disabled"}">
                      ${user.is_active ? "正常" : "已停用"}
                    </span>
                  </td>
                  <td>${formatNumber(user.diary_count)}</td>
                  <td>${formatNumber(user.message_count)}</td>
                  <td>${user.last_active_at ? formatDate(user.last_active_at) : "—"}</td>
                  <td>${formatDate(user.created_at)}</td>
                  <td>
                    <button
                      class="row-action ${user.is_active ? "row-action--danger" : ""}"
                      type="button"
                      data-user-status="${user.id}"
                      data-next-active="${user.is_active ? "false" : "true"}"
                    >
                      ${user.is_active ? "停用" : "恢复"}
                    </button>
                  </td>
                </tr>
              `
                    )
                    .join("")
                : '<tr><td colspan="7"><div class="empty-state" style="min-height:200px">没有匹配的用户</div></td></tr>'
            }
          </tbody>
        </table>
      </div>
      <div class="pagination">
        <span>共 ${data.total} 人 · 第 ${data.page}/${data.pages} 页</span>
        <button type="button" data-page-prev ${data.page <= 1 ? "disabled" : ""}>上一页</button>
        <button type="button" data-page-next ${data.page >= data.pages ? "disabled" : ""}>下一页</button>
      </div>
    `;

    content.querySelectorAll("[data-user-status]").forEach((button) => {
      button.addEventListener("click", async () => {
        const id = button.dataset.userStatus;
        const nextActive = button.dataset.nextActive === "true";
        if (!window.confirm(nextActive ? "恢复这个用户的使用权限？" : "停用后，该用户将无法登录和继续对话。确认停用？")) {
          return;
        }
        button.disabled = true;
        try {
          await api(`/users/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ is_active: nextActive }),
          });
          showToast(nextActive ? "用户已恢复" : "用户已停用");
          await loadUsers();
        } catch (error) {
          showToast(error.message);
          button.disabled = false;
        }
      });
    });
    content.querySelector("[data-page-prev]")?.addEventListener("click", () => {
      if (state.usersPage > 1) {
        state.usersPage -= 1;
        loadUsers();
      }
    });
    content.querySelector("[data-page-next]")?.addEventListener("click", () => {
      if (state.usersPage < data.pages) {
        state.usersPage += 1;
        loadUsers();
      }
    });
  } catch (error) {
    content.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function renderDiaries() {
  els.pageContent.innerHTML = `
    <div class="toolbar">
      <p>只展示日记元数据与摘要，避免后台随意翻阅完整私密内容。</p>
      <label class="search-field">
        ${icons.search}
        <input id="diarySearch" type="search" placeholder="搜索标题或用户" value="${escapeHtml(state.diariesQuery)}" />
      </label>
    </div>
    <div id="diariesContent"><div class="page-loading">正在加载日记…</div></div>
  `;
  const searchInput = document.querySelector("#diarySearch");
  let debounce;
  searchInput.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.diariesQuery = searchInput.value.trim();
      state.diariesPage = 1;
      loadDiaries();
    }, 280);
  });
  await loadDiaries();
}

async function loadDiaries() {
  const content = document.querySelector("#diariesContent");
  if (!content) return;
  content.innerHTML = '<div class="page-loading">正在加载日记…</div>';
  try {
    const params = new URLSearchParams({
      page: String(state.diariesPage),
      page_size: "20",
      q: state.diariesQuery,
    });
    const data = await api(`/diaries?${params}`);
    content.innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>日期</th>
              <th>标题</th>
              <th>用户</th>
              <th>心情</th>
              <th>来源</th>
              <th>最近更新</th>
            </tr>
          </thead>
          <tbody>
            ${
              data.items.length
                ? data.items
                    .map(
                      (diary) => `
                <tr>
                  <td>${escapeHtml(diary.date)}</td>
                  <td>
                    <div class="table-user">
                      <div>
                        <strong>${escapeHtml(diary.title)}</strong>
                        <small>${escapeHtml((diary.summary || "").slice(0, 44))}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div class="table-user">
                      <div>
                        <strong>${escapeHtml(diary.user_nickname)}</strong>
                        <small>${escapeHtml(diary.user_email)}</small>
                      </div>
                    </div>
                  </td>
                  <td>${escapeHtml(diary.mood)}</td>
                  <td><span class="source-pill ${diary.source === "manual" ? "source-pill--manual" : ""}">${diary.source === "manual" ? "用户手写" : "AI 整理"}</span></td>
                  <td>${formatDate(diary.updated_at)}</td>
                </tr>
              `
                    )
                    .join("")
                : '<tr><td colspan="6"><div class="empty-state" style="min-height:200px">还没有日记数据</div></td></tr>'
            }
          </tbody>
        </table>
      </div>
      <div class="pagination">
        <span>共 ${data.total} 篇 · 第 ${data.page}/${data.pages} 页</span>
        <button type="button" data-page-prev ${data.page <= 1 ? "disabled" : ""}>上一页</button>
        <button type="button" data-page-next ${data.page >= data.pages ? "disabled" : ""}>下一页</button>
      </div>
    `;
    content.querySelector("[data-page-prev]")?.addEventListener("click", () => {
      if (state.diariesPage > 1) {
        state.diariesPage -= 1;
        loadDiaries();
      }
    });
    content.querySelector("[data-page-next]")?.addEventListener("click", () => {
      if (state.diariesPage < data.pages) {
        state.diariesPage += 1;
        loadDiaries();
      }
    });
  } catch (error) {
    content.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function renderSystem() {
  els.pageContent.innerHTML = '<div class="page-loading">正在读取系统状态…</div>';
  try {
    const data = await api("/system");
    state.system = data;
    els.logicalDate.textContent = `${data.timezone} · ${data.day_boundary_hour}:00 换日`;
    els.pageContent.innerHTML = `
      <div class="system-grid">
        <section class="panel">
          <div class="panel-heading">
            <div><h2>AI 服务</h2><p>密钥只在容器环境变量中存在</p></div>
            <span class="status-pill ${data.ai.configured ? "" : "status-pill--disabled"}">${data.ai.configured ? "已连接" : "未配置"}</span>
          </div>
          <div class="info-list">
            <div class="info-row"><span>服务商</span><strong>${escapeHtml(data.ai.provider)}</strong></div>
            <div class="info-row"><span>接口域名</span><strong>${escapeHtml(data.ai.base_host)}</strong></div>
            <div class="info-row"><span>对话模型</span><strong>${escapeHtml(data.ai.chat_model)}</strong></div>
            <div class="info-row"><span>整理模型</span><strong>${escapeHtml(data.ai.summary_model)}</strong></div>
            <div class="info-row"><span>API Key</span><strong>${data.ai.configured ? "服务端已注入，不可查看" : "尚未配置"}</strong></div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-heading">
            <div><h2>日记日界线</h2><p>聊天与日记按逻辑自然日归档</p></div>
            <span class="panel-badge">${escapeHtml(data.timezone)}</span>
          </div>
          <div class="info-list">
            <div class="info-row"><span>日界线</span><strong>每天 ${data.day_boundary_hour}:00</strong></div>
            <div class="info-row"><span>当前日记日</span><strong>${escapeHtml(data.server_time.slice(0, 10))}</strong></div>
            <div class="info-row"><span>下次切换</span><strong>${escapeHtml(data.next_rollover.replace("T", " ").slice(0, 16))}</strong></div>
            <div class="info-row"><span>自动整理</span><strong>${data.auto_generate_diaries ? "开启" : "关闭"}</strong></div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-heading">
            <div><h2>数据存储</h2><p>当前版本使用单机 SQLite</p></div>
            <span class="panel-badge">${formatBytes(data.database.size_bytes)}</span>
          </div>
          <div class="info-list">
            <div class="info-row"><span>用户</span><strong>${formatNumber(data.database.users)}</strong></div>
            <div class="info-row"><span>日记</span><strong>${formatNumber(data.database.diaries)}</strong></div>
            <div class="info-row"><span>消息</span><strong>${formatNumber(data.database.messages)}</strong></div>
            <div class="info-row"><span>环境</span><strong>${escapeHtml(data.environment)}</strong></div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-heading">
            <div><h2>部署信息</h2><p>容器化服务与反向代理</p></div>
            <span class="panel-badge">v${escapeHtml(data.version)}</span>
          </div>
          <div class="info-list">
            <div class="info-row"><span>API 容器</span><strong>127.0.0.1:18080</strong></div>
            <div class="info-row"><span>后台容器</span><strong>127.0.0.1:18081</strong></div>
            <div class="info-row"><span>反向代理</span><strong>宝塔 Nginx · HTTPS</strong></div>
            <div class="info-row"><span>隔离方式</span><strong>Docker 独立网络 + 仅回环端口</strong></div>
          </div>
        </section>

        <section class="panel" style="grid-column:1/-1">
          <div class="panel-heading">
            <div><h2>最近 AI 异常</h2><p>只用于运维定位，不记录用户对话正文</p></div>
            <span class="panel-badge">${data.recent_ai_errors.length} 条</span>
          </div>
          <div class="error-list">
            ${
              data.recent_ai_errors.length
                ? data.recent_ai_errors
                    .map(
                      (item) => `
                <div class="error-item">
                  ${escapeHtml(item.operation)} · ${escapeHtml(item.model)} · ${escapeHtml(item.error)}
                  <br /><small>${formatDate(item.created_at)}</small>
                </div>
              `
                    )
                    .join("")
                : '<div class="empty-state" style="min-height:130px">最近没有 AI 异常</div>'
            }
          </div>
        </section>
      </div>
    `;
  } catch (error) {
    els.pageContent.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

document.querySelectorAll(".side-link").forEach((button) => {
  button.addEventListener("click", () => {
    state.page = button.dataset.page;
    renderPage();
  });
});

els.togglePassword.addEventListener("click", () => {
  const showing = els.password.type === "text";
  els.password.type = showing ? "password" : "text";
  els.togglePassword.textContent = showing ? "显示" : "隐藏";
});

els.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  els.loginError.textContent = "";
  els.loginButton.disabled = true;
  els.loginButton.firstChild.textContent = "正在验证… ";
  try {
    const response = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: els.username.value.trim(),
        password: els.password.value,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || "登录失败");
    setAuth(data.token, data.name);
    await loadOverview();
    showAdminShell();
    showToast("欢迎回到运营后台");
  } catch (error) {
    els.loginError.textContent = error.message;
  } finally {
    els.loginButton.disabled = false;
    els.loginButton.firstChild.textContent = "进入运营后台 ";
  }
});

els.refreshButton.addEventListener("click", async () => {
  els.refreshButton.classList.add("is-spinning");
  try {
    state.stats = null;
    state.system = null;
    if (state.page === "overview") await loadOverview();
    await renderPage();
    showToast("数据已刷新");
  } catch (error) {
    showToast(error.message);
  } finally {
    els.refreshButton.classList.remove("is-spinning");
  }
});

els.logoutButton.addEventListener("click", () => logout(true));

if (state.token) {
  els.username.value = state.adminName || "admin";
}
bootstrap();
