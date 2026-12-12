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
  system: null,
  usersPage: 1,
  usersQuery: "",
  diariesPage: 1,
  diariesQuery: "",
  selectedUserId: null,
  detail: null,
  detailRequestId: 0,
  chatsPage: 1,
  chatsQuery: "",
  userDiariesPage: 1,
  userDiariesQuery: "",
  userDiariesSource: "",
  usagePage: 1,
};

const els = {
  adminView: document.querySelector("#adminView"),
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
    logout();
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

function formatDateOnly(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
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

function formatPercent(value) {
  return `${Number(value || 0).toFixed(1)}%`;
}

function logout() {
  state.token = "";
  sessionStorage.removeItem("yiye_admin_token");
  sessionStorage.removeItem("yiye_admin_name");
  location.replace("./index.html");
}

function resetUserSections() {
  state.detail = null;
  state.detailRequestId += 1;
  state.chatsPage = 1;
  state.chatsQuery = "";
  state.userDiariesPage = 1;
  state.userDiariesQuery = "";
  state.userDiariesSource = "";
  state.usagePage = 1;
}

function openUser(userId) {
  state.page = "user";
  state.selectedUserId = Number(userId);
  resetUserSections();
  renderPage();
}

function goToPage(page) {
  state.page = page;
  if (page !== "user") {
    state.selectedUserId = null;
    resetUserSections();
  }
  renderPage();
}

async function bootstrap() {
  if (!state.token) {
    location.replace("./index.html");
    return;
  }
  els.adminView.hidden = false;
  els.adminName.textContent = state.adminName;
  try {
    await loadOverview();
    renderPage();
  } catch (error) {
    els.pageContent.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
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
    user: "用户详情",
    diaries: "日记数据",
    system: "系统状态",
  };
  els.pageTitle.textContent = titles[state.page] || "运营后台";
  document.querySelectorAll(".side-link").forEach((item) => {
    const active =
      item.dataset.page === state.page ||
      (state.page === "user" && item.dataset.page === "users");
    item.classList.toggle("is-active", active);
  });

  if (state.page === "overview") renderOverview();
  if (state.page === "users") renderUsers();
  if (state.page === "user") renderUserDetail();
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
  arrow: `<svg viewBox="0 0 24 24"><path d="M14.5 5 7.5 12l7 7"/></svg>`,
};

function quotaDisplayPercent(quota) {
  return Number(quota?.quota_tokens || 0) > 0
    ? Math.min(100, Number(quota?.usage_percent || 0))
    : 0;
}

function quotaCell(quota) {
  const percent = quotaDisplayPercent(quota);
  const warning = Number(quota?.remaining_tokens || 0) <= 0;
  return `
    <div class="quota-cell">
      <div class="quota-cell-head">
        <strong>${formatNumber(quota?.used_tokens)}</strong>
        <span>/ ${formatNumber(quota?.quota_tokens)}</span>
        <b class="${warning ? "is-warning" : ""}">${formatPercent(percent)}</b>
      </div>
      <span class="quota-track">
        <i class="${warning ? "is-warning" : ""}" style="width:${percent}%"></i>
      </span>
    </div>
  `;
}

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
    const quotaPercent = stats.quota_total_tokens
      ? Math.min(100, (stats.quota_used_tokens / stats.quota_total_tokens) * 100)
      : 0;

    els.pageContent.innerHTML = `
      <div class="overview-grid">
        ${statCard(icons.users, "注册用户", formatNumber(stats.total_users), `${formatNumber(stats.active_users)} 个可用账号`)}
        ${statCard(icons.chat, "对话消息", formatNumber(stats.total_messages), "按凌晨 4 点归入日记日")}
        ${statCard(icons.book, "已生成日记", formatNumber(stats.total_diaries), "AI 整理与手写合计")}
        ${statCard(icons.token, "用户额度", formatNumber(stats.quota_used_tokens), `总配额 ${formatNumber(stats.quota_total_tokens)} · ${formatPercent(quotaPercent)}`)}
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
              <p>账号创建时间倒序 · 点击查看详情</p>
            </div>
            <button class="row-action" type="button" data-jump="users">全部用户</button>
          </div>
          <div class="recent-list">
            ${
              recent_users.length
                ? recent_users
                    .map(
                      (user) => `
                    <button class="recent-user recent-user--button" type="button" data-open-user="${user.id}">
                      <span class="mini-avatar">${escapeHtml(user.nickname.slice(0, 1))}</span>
                      <span class="recent-user-copy">
                        <strong>${escapeHtml(user.nickname)}</strong>
                        <small>${escapeHtml(user.email)}</small>
                      </span>
                      <time>${formatDate(user.created_at).slice(0, 5)}</time>
                    </button>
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
              <h2>运行与额度</h2>
              <p>所有 AI 调用按真实 Token 流水累计</p>
            </div>
            <span class="panel-badge">${formatNumber(stats.ai_errors_24h)} 次异常</span>
          </div>
          <div class="info-list">
            <div class="info-row"><span>剩余总额度</span><strong>${formatNumber(stats.quota_remaining_tokens)} Token</strong></div>
            <div class="info-row"><span>本月 Token</span><strong>${formatNumber(stats.tokens_this_month)}</strong></div>
            <div class="info-row"><span>今日 AI 调用</span><strong>${formatNumber(stats.ai_calls_today)} 次</strong></div>
            <div class="info-row"><span>数据库体积</span><strong>${formatBytes(stats.database_size)}</strong></div>
          </div>
        </section>
      </div>
    `;

    els.pageContent.querySelector("[data-jump='users']")?.addEventListener("click", () => {
      goToPage("users");
    });
    els.pageContent.querySelectorAll("[data-open-user]").forEach((button) => {
      button.addEventListener("click", () => openUser(button.dataset.openUser));
    });
  } catch (error) {
    els.pageContent.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function renderUsers() {
  els.pageContent.innerHTML = `
    <div class="toolbar">
      <p>管理用户、查看额度与进入个人详情；不展示密码。</p>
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
        <table class="data-table user-table">
          <thead>
            <tr>
              <th>用户</th>
              <th>状态</th>
              <th>额度使用</th>
              <th>日记</th>
              <th>消息</th>
              <th>最近活跃</th>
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
                        <small>${escapeHtml(user.email)} · #${user.id}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="status-pill ${user.is_active ? "" : "status-pill--disabled"}">
                      ${user.is_active ? "正常" : "已停用"}
                    </span>
                  </td>
                  <td>${quotaCell(user.quota)}</td>
                  <td>
                    <strong class="table-number">${formatNumber(user.diary_count)}</strong>
                    <small class="table-subnote">AI ${formatNumber(user.ai_diary_count)} / 手写 ${formatNumber(user.manual_diary_count)}</small>
                  </td>
                  <td>
                    <strong class="table-number">${formatNumber(user.message_count)}</strong>
                    <small class="table-subnote">用户 ${formatNumber(user.user_message_count)} / AI ${formatNumber(user.assistant_message_count)}</small>
                  </td>
                  <td>${user.last_active_at ? formatDate(user.last_active_at) : "—"}</td>
                  <td>
                    <div class="row-actions">
                      <button class="row-action" type="button" data-open-user="${user.id}">详情</button>
                      <button
                        class="row-action ${user.is_active ? "row-action--danger" : ""}"
                        type="button"
                        data-user-status="${user.id}"
                        data-next-active="${user.is_active ? "false" : "true"}"
                      >
                        ${user.is_active ? "停用" : "恢复"}
                      </button>
                    </div>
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

    content.querySelectorAll("[data-open-user]").forEach((button) => {
      button.addEventListener("click", () => openUser(button.dataset.openUser));
    });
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

function personaMetric(label, value) {
  return `
    <div class="persona-metric">
      <span>${escapeHtml(label)}</span>
      <i><b style="width:${Math.max(0, Math.min(100, Number(value || 0)))}%"></b></i>
      <strong>${Number(value || 0)}</strong>
    </div>
  `;
}

async function renderUserDetail() {
  if (!state.selectedUserId) {
    goToPage("users");
    return;
  }
  const requestId = ++state.detailRequestId;
  const userId = state.selectedUserId;
  els.pageContent.innerHTML = '<div class="page-loading">正在读取用户完整资料…</div>';
  try {
    const data = await api(`/users/${userId}`);
    if (requestId !== state.detailRequestId || state.page !== "user") return;
    state.detail = data;
    renderUserDetailShell();
    await Promise.all([
      loadUserChats(userId, requestId),
      loadUserDiaries(userId, requestId),
      loadUserUsage(userId, requestId),
    ]);
  } catch (error) {
    if (requestId !== state.detailRequestId) return;
    els.pageContent.innerHTML = `
      <button class="detail-back" type="button" data-back-users>${icons.arrow} 返回用户列表</button>
      <div class="empty-state">${escapeHtml(error.message)}</div>
    `;
    els.pageContent.querySelector("[data-back-users]")?.addEventListener("click", () => goToPage("users"));
  }
}

function renderUserDetailShell() {
  const data = state.detail;
  const { user, quota, stats } = data;
  const persona = user.persona || {};
  const quotaPercent = quotaDisplayPercent(quota);
  const maxOperationTokens = Math.max(
    1,
    ...(data.usage_by_operation || []).map((item) => item.total_tokens)
  );

  els.pageContent.innerHTML = `
    <button class="detail-back" type="button" data-back-users>${icons.arrow} 返回用户列表</button>

    <section class="panel user-hero">
      <div class="user-hero-main">
        <span class="profile-avatar-large">${escapeHtml((user.nickname || "用").slice(0, 1))}</span>
        <div class="user-hero-copy">
          <div class="user-hero-title">
            <h2>${escapeHtml(user.nickname)}</h2>
            <span class="status-pill ${user.is_active ? "" : "status-pill--disabled"}">${user.is_active ? "正常" : "已停用"}</span>
          </div>
          <p>${escapeHtml(user.email)} · 用户 #${user.id}</p>
          <div class="user-meta-line">
            <span>注册 ${formatDateOnly(user.created_at)}</span>
            <span>最近登录 ${user.last_login_at ? formatDate(user.last_login_at) : "—"}</span>
            <span>最近活跃 ${stats.last_active_at ? formatDate(stats.last_active_at) : "—"}</span>
          </div>
        </div>
      </div>
      <div class="user-hero-actions">
        <button
          class="row-action ${user.is_active ? "row-action--danger" : ""}"
          type="button"
          data-detail-status="${user.id}"
          data-next-active="${user.is_active ? "false" : "true"}"
        >
          ${user.is_active ? "停用账号" : "恢复账号"}
        </button>
      </div>
    </section>

    <div class="overview-grid detail-stats">
      ${statCard(icons.token, "剩余额度", formatNumber(quota.remaining_tokens), `已用 ${formatNumber(quota.used_tokens)} / ${formatNumber(quota.quota_tokens)}`)}
      ${statCard(icons.chat, "对话消息", formatNumber(stats.message_count), `用户 ${formatNumber(stats.user_message_count)} / AI ${formatNumber(stats.assistant_message_count)}`)}
      ${statCard(icons.book, "日记篇数", formatNumber(stats.diary_count), `AI ${formatNumber(stats.ai_diary_count)} / 手写 ${formatNumber(stats.manual_diary_count)}`)}
      ${statCard(icons.users, "活跃记录日", formatNumber(stats.active_days), `${formatNumber(stats.chat_day_count)} 个对话日 · ${formatNumber(stats.total_chars)} 字`)}
    </div>

    <div class="detail-grid">
      <section class="panel">
        <div class="panel-heading">
          <div>
            <h2>用户额度</h2>
            <p>按累计成功调用的 Token 计算，调高上限即可继续使用</p>
          </div>
          <span class="panel-badge ${quota.remaining_tokens <= 0 ? "panel-badge--danger" : ""}">
            ${quota.remaining_tokens <= 0 ? "额度已用完" : `剩余 ${formatNumber(quota.remaining_tokens)}`}
          </span>
        </div>
        <div class="quota-meter quota-meter--large">
          <div class="quota-meter-head">
            <strong>${formatNumber(quota.used_tokens)}</strong>
            <span>/ ${formatNumber(quota.quota_tokens)} Token</span>
            <b class="${quota.remaining_tokens <= 0 ? "is-warning" : ""}">${formatPercent(quotaPercent)}</b>
          </div>
          <span class="quota-track quota-track--large">
            <i class="${quota.remaining_tokens <= 0 ? "is-warning" : ""}" style="width:${quotaPercent}%"></i>
          </span>
          ${quota.over_quota_tokens ? `<small class="quota-warning">已超出上限 ${formatNumber(quota.over_quota_tokens)} Token</small>` : ""}
        </div>
        <form class="quota-form" id="quotaForm">
          <label>
            <span>累计额度上限</span>
            <input id="quotaInput" type="number" min="0" max="100000000" step="1000" value="${quota.quota_tokens}" />
          </label>
          <div class="quota-form-actions">
            <button class="row-action" type="button" id="quotaAddButton">+100,000</button>
            <button class="primary-action" type="submit">保存额度</button>
          </div>
        </form>
      </section>

      <section class="panel">
        <div class="panel-heading">
          <div>
            <h2>AI 人格</h2>
            <p>用户自行配置的回复风格与记忆偏好</p>
          </div>
          <span class="panel-badge">${escapeHtml(persona.preset_label || "温柔陪伴")}</span>
        </div>
        <div class="persona-detail">
          <strong>${escapeHtml(persona.name || "一页")}</strong>
          <p>${escapeHtml(persona.note || "没有填写额外性格描述")}</p>
          <div class="persona-metrics">
            ${personaMetric("幽默", persona.humor)}
            ${personaMetric("好奇", persona.curiosity)}
            ${personaMetric("直接", persona.directness)}
          </div>
        </div>
      </section>
    </div>

    <section class="panel section-panel">
      <div class="panel-heading">
        <div>
          <h2>AI 用量分布</h2>
          <p>成功调用的计费 Token，按功能拆分</p>
        </div>
        <span class="panel-badge">${formatNumber(stats.ai_call_count)} 次成功 · ${formatNumber(stats.ai_error_count)} 次异常</span>
      </div>
      <div class="operation-list">
        ${
          data.usage_by_operation.length
            ? data.usage_by_operation
                .map(
                  (item) => `
              <div class="operation-row">
                <div>
                  <strong>${escapeHtml(item.operation === "chat" ? "日常对话" : item.operation === "diary_generate" ? "日记整理" : item.operation)}</strong>
                  <small>${formatNumber(item.calls)} 次</small>
                </div>
                <span class="operation-track">
                  <i style="width:${Math.max(2, (item.total_tokens / maxOperationTokens) * 100)}%"></i>
                </span>
                <b>${formatNumber(item.total_tokens)} Token</b>
              </div>
            `
                )
                .join("")
            : '<div class="empty-state empty-state--small">这个用户还没有 AI 调用记录</div>'
        }
      </div>
    </section>

    <section class="panel section-panel">
      <div class="panel-heading user-section-heading">
        <div>
          <h2>聊天记录</h2>
          <p>包含用户与 AI 的全部消息；仅限运营排查，请勿外传</p>
        </div>
        <label class="search-field">
          ${icons.search}
          <input id="userChatSearch" type="search" placeholder="搜索聊天内容" value="${escapeHtml(state.chatsQuery)}" />
        </label>
      </div>
      <div id="userChats"><div class="page-loading page-loading--compact">正在加载聊天记录…</div></div>
    </section>

    <section class="panel section-panel">
      <div class="panel-heading user-section-heading">
        <div>
          <h2>日记与总结</h2>
          <p>可查看 AI 日记、手写日记、面向用户摘要和记忆库摘要</p>
        </div>
        <div class="section-filters">
          <label class="search-field">
            ${icons.search}
            <input id="userDiarySearch" type="search" placeholder="搜索标题或正文" value="${escapeHtml(state.userDiariesQuery)}" />
          </label>
          <select id="userDiarySource" aria-label="日记来源">
            <option value="" ${state.userDiariesSource === "" ? "selected" : ""}>全部来源</option>
            <option value="ai" ${state.userDiariesSource === "ai" ? "selected" : ""}>AI 日记</option>
            <option value="manual" ${state.userDiariesSource === "manual" ? "selected" : ""}>手写日记</option>
          </select>
        </div>
      </div>
      <div id="userDiaries"><div class="page-loading page-loading--compact">正在加载日记…</div></div>
    </section>

    <section class="panel section-panel">
      <div class="panel-heading">
        <div>
          <h2>额度流水</h2>
          <p>每次 AI 调用的模型、Token 与成功状态</p>
        </div>
        <span class="panel-badge">累计 ${formatNumber(stats.total_tokens)} Token</span>
      </div>
      <div id="userUsage"><div class="page-loading page-loading--compact">正在加载调用流水…</div></div>
    </section>
  `;

  els.pageContent.querySelector("[data-back-users]")?.addEventListener("click", () => goToPage("users"));
  els.pageContent.querySelector("[data-detail-status]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const nextActive = button.dataset.nextActive === "true";
    if (!window.confirm(nextActive ? "恢复这个用户的使用权限？" : "停用后，该用户将无法登录和继续对话。确认停用？")) {
      return;
    }
    button.disabled = true;
    try {
      await api(`/users/${user.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: nextActive }),
      });
      showToast(nextActive ? "用户已恢复" : "用户已停用");
      await renderUserDetail();
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  });

  const quotaInput = document.querySelector("#quotaInput");
  document.querySelector("#quotaAddButton")?.addEventListener("click", () => {
    quotaInput.value = String(Math.max(0, Number(quotaInput.value || 0)) + 100_000);
  });
  document.querySelector("#quotaForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = Number(quotaInput.value);
    if (!Number.isInteger(value) || value < 0) {
      showToast("额度应为不小于 0 的整数");
      return;
    }
    const submit = event.currentTarget.querySelector("button[type='submit']");
    submit.disabled = true;
    try {
      await api(`/users/${user.id}/quota`, {
        method: "PATCH",
        body: JSON.stringify({ quota_tokens: value }),
      });
      showToast("用户额度已更新");
      await renderUserDetail();
    } catch (error) {
      showToast(error.message);
      submit.disabled = false;
    }
  });

  const chatSearch = document.querySelector("#userChatSearch");
  let chatDebounce;
  chatSearch?.addEventListener("input", () => {
    clearTimeout(chatDebounce);
    chatDebounce = setTimeout(() => {
      state.chatsQuery = chatSearch.value.trim();
      state.chatsPage = 1;
      loadUserChats(user.id, state.detailRequestId);
    }, 280);
  });

  const diarySearch = document.querySelector("#userDiarySearch");
  let diaryDebounce;
  diarySearch?.addEventListener("input", () => {
    clearTimeout(diaryDebounce);
    diaryDebounce = setTimeout(() => {
      state.userDiariesQuery = diarySearch.value.trim();
      state.userDiariesPage = 1;
      loadUserDiaries(user.id, state.detailRequestId);
    }, 280);
  });
  document.querySelector("#userDiarySource")?.addEventListener("change", (event) => {
    state.userDiariesSource = event.currentTarget.value;
    state.userDiariesPage = 1;
    loadUserDiaries(user.id, state.detailRequestId);
  });
}

async function loadUserChats(userId, requestId) {
  const content = document.querySelector("#userChats");
  if (!content) return;
  content.innerHTML = '<div class="page-loading page-loading--compact">正在加载聊天记录…</div>';
  try {
    const params = new URLSearchParams({
      page: String(state.chatsPage),
      page_size: "20",
      q: state.chatsQuery,
    });
    const data = await api(`/users/${userId}/chats?${params}`);
    if (state.page !== "user" || state.selectedUserId !== userId || requestId !== state.detailRequestId) return;
    content.innerHTML = `
      <div class="list-summary">
        <span>共 ${formatNumber(data.total)} 条 · 用户 ${formatNumber(data.summary.user_messages)} 条 · AI ${formatNumber(data.summary.assistant_messages)} 条</span>
        <span>第 ${data.page}/${data.pages} 页</span>
      </div>
      <div class="chat-log">
        ${
          data.items.length
            ? data.items
                .map(
                  (item) => `
              <article class="chat-entry chat-entry--${item.role === "assistant" ? "assistant" : "user"}">
                <header>
                  <strong>${item.role === "assistant" ? "AI 回复" : "用户消息"}</strong>
                  <span>${escapeHtml(item.date)} · ${formatDate(item.created_at)}</span>
                </header>
                <p>${escapeHtml(item.content)}</p>
              </article>
            `
                )
                .join("")
            : '<div class="empty-state empty-state--small">没有匹配的聊天记录</div>'
        }
      </div>
      <div class="pagination">
        <span>共 ${data.total} 条 · 第 ${data.page}/${data.pages} 页</span>
        <button type="button" data-chat-page="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>上一页</button>
        <button type="button" data-chat-page="${data.page + 1}" ${data.page >= data.pages ? "disabled" : ""}>下一页</button>
      </div>
    `;
    content.querySelectorAll("[data-chat-page]").forEach((button) => {
      button.addEventListener("click", () => {
        state.chatsPage = Number(button.dataset.chatPage);
        loadUserChats(userId, requestId);
      });
    });
  } catch (error) {
    content.innerHTML = `<div class="empty-state empty-state--small">${escapeHtml(error.message)}</div>`;
  }
}

async function loadUserDiaries(userId, requestId) {
  const content = document.querySelector("#userDiaries");
  if (!content) return;
  content.innerHTML = '<div class="page-loading page-loading--compact">正在加载日记…</div>';
  try {
    const params = new URLSearchParams({
      page: String(state.userDiariesPage),
      page_size: "10",
      q: state.userDiariesQuery,
    });
    if (state.userDiariesSource) params.set("source", state.userDiariesSource);
    const data = await api(`/users/${userId}/diaries?${params}`);
    if (state.page !== "user" || state.selectedUserId !== userId || requestId !== state.detailRequestId) return;
    content.innerHTML = `
      <div class="list-summary">
        <span>共 ${formatNumber(data.total)} 篇日记</span>
        <span>第 ${data.page}/${data.pages} 页</span>
      </div>
      <div class="admin-diary-list">
        ${
          data.items.length
            ? data.items
                .map(
                  (item) => `
              <details class="admin-diary-card">
                <summary>
                  <span class="diary-date">${escapeHtml(item.date)}</span>
                  <strong>${escapeHtml(item.title)}</strong>
                  <span class="source-pill ${item.source === "manual" ? "source-pill--manual" : ""}">${item.source === "manual" ? "手写" : "AI 整理"}</span>
                  <span class="mood-pill">${escapeHtml(item.mood)}</span>
                  <small>${formatDate(item.updated_at)}</small>
                </summary>
                <div class="diary-detail-body">
                  ${
                    item.summary
                      ? `<div class="diary-summary-block"><span>面向用户摘要</span><p>${escapeHtml(item.summary)}</p></div>`
                      : ""
                  }
                  <div class="diary-content-block"><span>日记正文</span><p>${escapeHtml(item.content)}</p></div>
                  ${
                    item.memory_summary
                      ? `<div class="memory-summary-block"><span>记忆库摘要</span><p>${escapeHtml(item.memory_summary)}</p></div>`
                      : '<div class="memory-summary-block memory-summary-block--empty"><span>记忆库摘要</span><p>手写日记没有自动记忆摘要</p></div>'
                  }
                  <div class="diary-meta">
                    <span>标签：${item.tags.length ? item.tags.map((tag) => escapeHtml(tag)).join("、") : "无"}</span>
                    <span>模型：${escapeHtml(item.ai_model || "用户手写")}</span>
                  </div>
                </div>
              </details>
            `
                )
                .join("")
            : '<div class="empty-state empty-state--small">没有匹配的日记</div>'
        }
      </div>
      <div class="pagination">
        <span>共 ${data.total} 篇 · 第 ${data.page}/${data.pages} 页</span>
        <button type="button" data-diary-page="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>上一页</button>
        <button type="button" data-diary-page="${data.page + 1}" ${data.page >= data.pages ? "disabled" : ""}>下一页</button>
      </div>
    `;
    content.querySelectorAll("[data-diary-page]").forEach((button) => {
      button.addEventListener("click", () => {
        state.userDiariesPage = Number(button.dataset.diaryPage);
        loadUserDiaries(userId, requestId);
      });
    });
  } catch (error) {
    content.innerHTML = `<div class="empty-state empty-state--small">${escapeHtml(error.message)}</div>`;
  }
}

async function loadUserUsage(userId, requestId) {
  const content = document.querySelector("#userUsage");
  if (!content) return;
  content.innerHTML = '<div class="page-loading page-loading--compact">正在加载调用流水…</div>';
  try {
    const params = new URLSearchParams({
      page: String(state.usagePage),
      page_size: "20",
    });
    const data = await api(`/users/${userId}/usage?${params}`);
    if (state.page !== "user" || state.selectedUserId !== userId || requestId !== state.detailRequestId) return;
    content.innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table usage-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>功能</th>
              <th>模型</th>
              <th>输入</th>
              <th>输出</th>
              <th>合计</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            ${
              data.items.length
                ? data.items
                    .map(
                      (item) => `
                <tr>
                  <td>${formatDate(item.created_at)}</td>
                  <td>${escapeHtml(item.operation === "chat" ? "日常对话" : item.operation === "diary_generate" ? "日记整理" : item.operation)}</td>
                  <td><small>${escapeHtml(item.model)}</small></td>
                  <td>${formatNumber(item.prompt_tokens)}</td>
                  <td>${formatNumber(item.completion_tokens)}</td>
                  <td><strong>${formatNumber(item.total_tokens)}</strong></td>
                  <td>
                    <span class="status-pill ${item.success ? "" : "status-pill--disabled"}">${item.success ? "成功" : "异常"}</span>
                    ${item.error ? `<small class="usage-error" title="${escapeHtml(item.error)}">${escapeHtml(item.error.slice(0, 34))}${item.error.length > 34 ? "…" : ""}</small>` : ""}
                  </td>
                </tr>
              `
                    )
                    .join("")
                : '<tr><td colspan="7"><div class="empty-state" style="min-height:150px">还没有 AI 调用流水</div></td></tr>'
            }
          </tbody>
        </table>
      </div>
      <div class="pagination">
        <span>共 ${data.total} 条 · 第 ${data.page}/${data.pages} 页</span>
        <button type="button" data-usage-page="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>上一页</button>
        <button type="button" data-usage-page="${data.page + 1}" ${data.page >= data.pages ? "disabled" : ""}>下一页</button>
      </div>
    `;
    content.querySelectorAll("[data-usage-page]").forEach((button) => {
      button.addEventListener("click", () => {
        state.usagePage = Number(button.dataset.usagePage);
        loadUserUsage(userId, requestId);
      });
    });
  } catch (error) {
    content.innerHTML = `<div class="empty-state empty-state--small">${escapeHtml(error.message)}</div>`;
  }
}

async function renderDiaries() {
  els.pageContent.innerHTML = `
    <div class="toolbar">
      <p>这里展示全站日记元数据；完整聊天与日记请进入具体用户详情。</p>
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
            <div class="info-row"><span>服务器时间</span><strong>${escapeHtml(data.server_time.slice(0, 16).replace("T", " "))}</strong></div>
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
            <div><h2>最近 AI 异常</h2><p>只用于运维定位，不展示用户对话正文</p></div>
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
  button.addEventListener("click", () => goToPage(button.dataset.page));
});

els.refreshButton.addEventListener("click", async () => {
  els.refreshButton.classList.add("is-spinning");
  try {
    state.stats = null;
    state.system = null;
    if (state.page === "overview") await loadOverview();
    if (state.page === "user") {
      await renderUserDetail();
    } else {
      renderPage();
    }
    showToast("数据已刷新");
  } catch (error) {
    showToast(error.message);
  } finally {
    els.refreshButton.classList.remove("is-spinning");
  }
});

els.logoutButton.addEventListener("click", logout);

bootstrap();
