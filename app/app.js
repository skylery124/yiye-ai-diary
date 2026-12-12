const CONFIG = window.YIYE_CONFIG || {};
const API_BASE = (CONFIG.apiBase || "/ai-diary/api/v1").replace(/\/+$/, "");
const TOKEN_KEY = "yiye_access_token";
const USER_KEY = "yiye_user";
const UPDATE_BLOCK_KEY = "yiye_update_install_blocked";
const SAFE_IMAGE_PREVIEW = /^data:image\/(?:jpeg|png|webp);base64,/i;
const MOODS = ["平静", "温暖", "开心", "疲惫", "专注", "低落", "松弛"];
const DEFAULT_PERSONA = {
  name: "一页",
  preset: "warm",
  preset_label: "温柔陪伴",
  note: "温柔、清醒、会主动追问细节，不机械安慰",
  humor: 30,
  curiosity: 70,
  directness: 50,
};
const PERSONA_LABELS = {
  warm: "温柔陪伴",
  clear: "清醒知心",
  light: "轻快朋友",
  quiet: "沉静诗人",
  custom: "自定义",
};
const MOOD_CLASSES = {
  开心: "mood-joy",
  平静: "mood-calm",
  疲惫: "mood-tired",
  温暖: "mood-warm",
  低落: "mood-low",
  专注: "mood-focus",
  松弛: "mood-relaxed",
};
const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const WEEKDAY_SHORT = ["日", "一", "二", "三", "四", "五", "六"];

const state = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  user: safeJson(localStorage.getItem(USER_KEY)) || null,
  time: null,
  currentPage: "chat",
  persona: { ...DEFAULT_PERSONA },
  chat: {
    date: null,
    messages: [],
    diary: null,
  },
  draftAttachments: [],
  attachmentsPreparing: false,
  isSending: false,
  isGenerating: false,
  calendar: {
    year: null,
    month: null,
    events: new Map(),
  },
  selectedDate: null,
  search: {
    query: "",
    results: [],
    loading: false,
    error: "",
    requestId: 0,
    timer: null,
  },
  detail: {
    date: null,
    diary: null,
    open: false,
    requestId: 0,
  },
  profile: null,
  activeSheet: null,
  confirmAction: null,
  editorDate: null,
  editorDiary: null,
  editorMood: "平静",
  subpage: null,
  organizer: {
    date: null,
    messages: [],
    hasAiDiary: false,
    requestId: 0,
  },
  voiceRecognition: null,
  voiceListening: false,
  nativeVoicePlugin: null,
  nativeVoiceListeners: [],
  rolloverTimer: null,
  rolloverCheckBusy: false,
  signingOut: false,
  keyboardMode: false,
  keyboardWasVisible: false,
  nativeKeyboardVisible: null,
  nativeBackListenerAttached: false,
};

const els = {
  boot: document.querySelector("#bootScreen"),
  authScreen: document.querySelector("#authScreen"),
  appShell: document.querySelector("#appShell"),
  authTabs: [...document.querySelectorAll("[data-auth-tab]")],
  authPanels: [...document.querySelectorAll("[data-auth-panel]")],
  loginForm: document.querySelector("#loginForm"),
  registerForm: document.querySelector("#registerForm"),
  loginEmail: document.querySelector("#loginEmail"),
  loginPassword: document.querySelector("#loginPassword"),
  registerNickname: document.querySelector("#registerNickname"),
  registerEmail: document.querySelector("#registerEmail"),
  registerPassword: document.querySelector("#registerPassword"),
  loginButton: document.querySelector("#loginButton"),
  registerButton: document.querySelector("#registerButton"),
  loginError: document.querySelector("#loginError"),
  registerError: document.querySelector("#registerError"),
  navItems: [...document.querySelectorAll("[data-nav]")],
  pages: [...document.querySelectorAll("[data-page]")],
  chatFeed: document.querySelector("#chatFeed"),
  chatEyebrow: document.querySelector("#chatEyebrow"),
  chatForm: document.querySelector("#chatForm"),
  chatInput: document.querySelector("#chatInput"),
  composer: document.querySelector(".composer"),
  sendButton: document.querySelector("#sendButton"),
  micButton: document.querySelector("#micButton"),
  plusButton: document.querySelector("#plusButton"),
  historyButton: document.querySelector("#historyButton"),
  quickOrganizeButton: document.querySelector("#quickOrganizeButton"),
  quickWriteButton: document.querySelector("#quickWriteButton"),
  attachmentPanel: document.querySelector("#attachmentPanel"),
  attachmentDrafts: document.querySelector("#attachmentDrafts"),
  albumButton: document.querySelector("#albumButton"),
  fileButton: document.querySelector("#fileButton"),
  albumInput: document.querySelector("#albumInput"),
  fileInput: document.querySelector("#fileInput"),
  calendarMonth: document.querySelector("#calendarMonth"),
  calendarGrid: document.querySelector("#calendarGrid"),
  calendarPrev: document.querySelector("#calendarPrev"),
  calendarNext: document.querySelector("#calendarNext"),
  calendarReset: document.querySelector("#calendarReset"),
  diaryTodayLabel: document.querySelector("#diaryTodayLabel"),
  diarySearchForm: document.querySelector("#diarySearchForm"),
  diarySearchInput: document.querySelector("#diarySearchInput"),
  diarySearchClear: document.querySelector("#diarySearchClear"),
  selectedDay: document.querySelector("#selectedDay"),
  profileContent: document.querySelector("#profileContent"),
  sheetBackdrop: document.querySelector("#sheetBackdrop"),
  sheets: [...document.querySelectorAll(".sheet")],
  diaryDetailPage: document.querySelector("#diaryDetailPage"),
  diaryDetailTitle: document.querySelector("#diaryDetailTitle"),
  diaryDetailBack: document.querySelector("#diaryDetailBack"),
  diaryDetailBody: document.querySelector("#diaryDetailBody"),
  diaryDetailFooter: document.querySelector("#diaryDetailFooter"),
  writerPage: document.querySelector("#writerPage"),
  writerBack: document.querySelector("#writerBack"),
  writerPageTitle: document.querySelector("#writerPageTitle"),
  writerSaveButton: document.querySelector("#writerSaveButton"),
  editorDate: document.querySelector("#editorDate"),
  editorForm: document.querySelector("#editorForm"),
  editorTitle: document.querySelector("#editorTitle"),
  editorContent: document.querySelector("#editorContent"),
  editorTags: document.querySelector("#editorTags"),
  editorSaveTop: document.querySelector("#editorSaveTop"),
  moodOptions: document.querySelector("#moodOptions"),
  personaSheet: document.querySelector("#personaSheet"),
  personaForm: document.querySelector("#personaForm"),
  personaName: document.querySelector("#personaName"),
  personaNote: document.querySelector("#personaNote"),
  personaPresets: document.querySelector("#personaPresets"),
  personaHumor: document.querySelector("#personaHumor"),
  personaCuriosity: document.querySelector("#personaCuriosity"),
  personaDirectness: document.querySelector("#personaDirectness"),
  personaSaveButton: document.querySelector("#personaSaveButton"),
  organizerPage: document.querySelector("#organizerPage"),
  organizerBack: document.querySelector("#organizerBack"),
  organizerDate: document.querySelector("#organizerDate"),
  organizerUserCount: document.querySelector("#organizerUserCount"),
  organizerDiaryStatus: document.querySelector("#organizerDiaryStatus"),
  organizerPreview: document.querySelector("#organizerPreview"),
  organizerStart: document.querySelector("#organizerStart"),
  organizerWrite: document.querySelector("#organizerWrite"),
  historySheet: document.querySelector("#historySheet"),
  historyBody: document.querySelector("#historyBody"),
  transcriptSheet: document.querySelector("#transcriptSheet"),
  transcriptTitle: document.querySelector("#transcriptTitle"),
  transcriptBody: document.querySelector("#transcriptBody"),
  confirmLayer: document.querySelector("#confirmLayer"),
  confirmTitle: document.querySelector("#confirmTitle"),
  confirmText: document.querySelector("#confirmText"),
  confirmCancel: document.querySelector("#confirmCancel"),
  confirmAccept: document.querySelector("#confirmAccept"),
  busyLayer: document.querySelector("#busyLayer"),
  busyText: document.querySelector("#busyText"),
  toast: document.querySelector("#toast"),
};

let toastTimer;
let sheetHideTimer;
let authMode = "login";

class ApiError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

function safeJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function normalisePersonaClient(value) {
  const source = value && typeof value === "object" ? value : {};
  const preset = PERSONA_LABELS[source.preset] ? source.preset : "warm";
  return {
    name: String(source.name || DEFAULT_PERSONA.name).trim().slice(0, 12) || "一页",
    preset,
    preset_label: source.preset_label || PERSONA_LABELS[preset],
    note: String(source.note || "").trim().slice(0, 200),
    humor: clampPercent(source.humor, DEFAULT_PERSONA.humor),
    curiosity: clampPercent(source.curiosity, DEFAULT_PERSONA.curiosity),
    directness: clampPercent(source.directness, DEFAULT_PERSONA.directness),
  };
}

function clampPercent(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function personaName() {
  return state.persona?.name || DEFAULT_PERSONA.name;
}

function moodClass(mood) {
  return MOOD_CLASSES[mood] || "mood-calm";
}

function textExcerpt(value, limit = 140) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}…`;
}

function parseDateKey(key) {
  const [year, month, day] = String(key).split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}

function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatLongDate(key) {
  const date = parseDateKey(key);
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${WEEKDAYS[date.getDay()]}`;
}

function formatShortDate(key) {
  const date = parseDateKey(key);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function formatMonth(year, month) {
  return `${year}年${month}月`;
}

function updateDiaryTodayLabel() {
  if (!els.diaryTodayLabel || !state.time?.logical_date) return;
  els.diaryTodayLabel.textContent = formatLongDate(state.time.logical_date);
}

function formatNumber(value) {
  return new Intl.NumberFormat("zh-CN").format(Number(value || 0));
}

function formatCompact(value) {
  const number = Number(value || 0);
  if (number >= 10000) {
    return `${(number / 10000).toFixed(1).replace(/\.0$/, "")}万`;
  }
  return formatNumber(number);
}

function formatMessageTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function showToast(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add("is-visible");
  toastTimer = setTimeout(() => els.toast.classList.remove("is-visible"), 2600);
}

function showBusy(message) {
  els.busyText.textContent = message;
  els.busyLayer.hidden = false;
}

function hideBusy() {
  els.busyLayer.hidden = true;
}

function setButtonBusy(button, busy, busyLabel) {
  if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
  if (busy) {
    button.disabled = true;
    button.textContent = busyLabel;
  } else {
    button.disabled = false;
    button.innerHTML = button.dataset.originalHtml;
  }
}

function saveAuth(token, user, persona = null) {
  state.token = token;
  state.user = user;
  state.persona = normalisePersonaClient(persona || DEFAULT_PERSONA);
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearAuth() {
  state.token = "";
  state.user = null;
  state.persona = { ...DEFAULT_PERSONA };
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  androidUpdate.ready = null;
  androidUpdate.lastCheck = 0;
}

async function request(path, options = {}) {
  const {
    method = "GET",
    body,
    auth = true,
    timeout = 30000,
    headers = {},
  } = options;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const requestHeaders = { ...headers };
  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders["Content-Type"] = "application/json";
  }
  if (auth && state.token) {
    requestHeaders.Authorization = `Bearer ${state.token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: requestHeaders,
      body,
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new ApiError("请求超时，请稍后重试");
    }
    throw new ApiError("连接不到一页服务，请检查网络");
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && auth) {
    forceSignOut("登录状态已失效，请重新登录");
    throw new ApiError("登录状态已失效", 401, data);
  }
  if (!response.ok) {
    let detail = data.detail || `请求失败（${response.status}）`;
    if (Array.isArray(detail)) {
      detail = detail.map((item) => item.msg || "输入格式不正确").join("；");
    }
    throw new ApiError(String(detail), response.status, data);
  }
  return data;
}

function switchAuthMode(mode) {
  authMode = mode;
  els.authTabs.forEach((tab) => {
    tab.classList.toggle("is-active", tab.dataset.authTab === mode);
  });
  els.authPanels.forEach((panel) => {
    panel.hidden = panel.dataset.authPanel !== mode;
  });
  els.loginError.textContent = "";
  els.registerError.textContent = "";
}

function showAuthScreen() {
  els.appShell.hidden = true;
  els.authScreen.hidden = false;
  switchAuthMode(authMode);
}

function hideBootScreen() {
  els.boot.classList.add("is-hidden");
}

function forceSignOut(message) {
  if (state.signingOut) return;
  state.signingOut = true;
  clearAuth();
  clearTimeout(state.rolloverTimer);
  closeDiaryDetail(true);
  closeAllSheets(true);
  closeSubpageVisual();
  if (history.state?.yiyeSubpage) history.replaceState(null, "");
  toggleAttachmentPanel(false);
  els.appShell.hidden = true;
  els.authScreen.hidden = false;
  els.profileContent.innerHTML = "";
  els.chatFeed.innerHTML = "";
  state.time = null;
  state.chat = { date: null, messages: [], diary: null };
  state.calendar = { year: null, month: null, events: new Map() };
  state.selectedDate = null;
  els.selectedDay.hidden = true;
  state.search = {
    query: "",
    results: [],
    loading: false,
    error: "",
    requestId: 0,
    timer: null,
  };
  if (els.diarySearchInput) els.diarySearchInput.value = "";
  state.profile = null;
  state.draftAttachments = [];
  state.organizer = {
    date: null,
    messages: [],
    hasAiDiary: false,
    requestId: state.organizer.requestId + 1,
  };
  renderAttachmentDrafts();
  if (message) showToast(message);
  state.signingOut = false;
}

function completeAuth(data, message) {
  saveAuth(data.token, data.user, data.persona);
  els.authScreen.hidden = true;
  els.appShell.hidden = false;
  els.loginPassword.value = "";
  els.registerPassword.value = "";
  showToast(message);
  startApp();
  checkAndroidUpdate(false, { force: true, autoInstall: true });
}

async function startApp() {
  try {
    await loadServerTime();
    await switchPage("chat", { forceLoad: true });
    scheduleRolloverCheck();
  } catch (error) {
    if (error.status !== 401) showToast(error.message);
  }
}

async function loadServerTime() {
  const time = await request("/time", { auth: false });
  state.time = time;
  updateChatHeader();
  updateDiaryTodayLabel();
  scheduleRolloverCheck();
  return time;
}

function updateChatHeader() {
  if (!state.time) return;
  const dateKey = state.chat.date || state.time.logical_date;
  els.chatEyebrow.dateTime = dateKey;
  els.chatEyebrow.textContent = formatShortDate(dateKey);
}

function scheduleRolloverCheck() {
  clearTimeout(state.rolloverTimer);
  if (!state.time || !state.token) return;
  const delay = Math.min(
    Math.max(4000, Number(state.time.seconds_until_rollover || 3600) * 1000 + 1200),
    2_147_000_000
  );
  state.rolloverTimer = setTimeout(() => checkDayChange(true), delay);
}

async function checkDayChange(force = false) {
  if (!state.token || state.rolloverCheckBusy || document.hidden) return;
  if (!force && !state.time) return;
  state.rolloverCheckBusy = true;
  try {
    const previous = state.time?.logical_date;
    const time = await request("/time", { auth: false });
    state.time = time;
    scheduleRolloverCheck();
    if (previous && time.logical_date !== previous) {
      closeDiaryDetail(true);
      closeAllSheets(true);
      showToast("新的一天开始了，凌晨 4 点后的对话会写进新的一页");
      state.profile = null;
      if (state.currentPage === "chat") {
        await loadChat({ silent: true });
      } else if (state.currentPage === "diary") {
        const [year, month] = time.logical_date.split("-").map(Number);
        state.calendar.year = year;
        state.calendar.month = month;
        state.selectedDate = time.logical_date;
        await loadCalendarMonth({ year, month, selectDate: time.logical_date });
      } else if (state.currentPage === "profile") {
        await loadProfile(true);
      }
      updateChatHeader();
    }
  } catch {
    // A failed time check should not interrupt the current page.
  } finally {
    state.rolloverCheckBusy = false;
  }
}

async function switchPage(page, options = {}) {
  if (state.detail.open) closeDiaryDetail(true);
  if (page !== "chat") {
    els.chatInput.blur();
    setKeyboardMode(false);
  }
  state.currentPage = page;
  els.pages.forEach((section) => {
    section.classList.toggle("is-active", section.dataset.page === page);
  });
  els.navItems.forEach((item) => {
    item.classList.toggle("is-active", item.dataset.nav === page);
  });
  closeAllSheets(true);
  toggleAttachmentPanel(false);

  if (page === "chat") {
    updateChatHeader();
    if (options.forceLoad || !state.chat.date) {
      await loadChat();
    } else if (!state.isSending) {
      await loadChat({ silent: true });
    }
  }
  if (page === "diary") {
    await loadDiaryPage();
  }
  if (page === "profile") {
    await loadProfile(options.forceLoad);
  }
}

/* Chat */

function updateComposerState() {
  const hasText = els.chatInput.value.trim().length > 0;
  const hasAttachments = state.draftAttachments.length > 0;
  const hasContent = hasText || hasAttachments;
  els.composer.classList.toggle("has-text", hasText);
  els.composer.classList.toggle("has-content", hasContent);
  els.sendButton.disabled =
    state.isSending || state.attachmentsPreparing || !hasContent;
}

function formatFileSize(bytes) {
  const size = Number(bytes || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function messageAttachmentsHtml(attachments) {
  if (!Array.isArray(attachments) || !attachments.length) return "";
  return `
    <div class="message-attachments">
      ${attachments
        .map((attachment) => {
          const name = escapeHtml(attachment.name || "附件");
          if (
            attachment.kind === "image" &&
            SAFE_IMAGE_PREVIEW.test(String(attachment.preview_data || ""))
          ) {
            return `
              <span class="message-attachment-image">
                <img src="${escapeHtml(attachment.preview_data)}" alt="${name}" loading="lazy" />
              </span>
            `;
          }
          return `
            <span class="message-attachment-file">
              <svg class="icon" aria-hidden="true"><use href="#i-paperclip"></use></svg>
              <span>
                <strong>${name}</strong>
                <small>${formatFileSize(attachment.size_bytes)}</small>
              </span>
            </span>
          `;
        })
        .join("")}
    </div>
  `;
}

function messageRowHtml(message) {
  const role = message.role === "assistant" ? "assistant" : "user";
  const content = escapeHtml(message.content || "");
  const time = formatMessageTime(message.created_at);
  const attachments = messageAttachmentsHtml(message.attachments);
  if (role === "assistant") {
    return `
      <div class="message-row assistant">
        <span class="ai-mark">
          <svg class="icon" aria-hidden="true"><use href="#i-leaf"></use></svg>
        </span>
        <div class="message-stack">
          <div class="bubble bubble-ai"><p>${content}</p></div>
          ${time ? `<span class="message-time">${time}</span>` : ""}
        </div>
      </div>
    `;
  }
  return `
    <div class="message-row user">
      <div class="message-stack">
        ${content ? `<div class="bubble bubble-user"><p>${content}</p></div>` : ""}
        ${attachments}
        ${time ? `<span class="message-time">${time}</span>` : ""}
      </div>
    </div>
  `;
}

function typingRowHtml() {
  return `
    <div class="message-row assistant">
      <span class="ai-mark">
        <svg class="icon" aria-hidden="true"><use href="#i-leaf"></use></svg>
      </span>
      <div class="message-stack">
        <div class="bubble bubble-ai typing-bubble" aria-label="${escapeHtml(personaName())}正在整理">
          <i></i><i></i><i></i>
        </div>
      </div>
    </div>
  `;
}

function diarySummaryHtml(diary) {
  if (!diary) return "";
  return `
    <button class="chat-summary-card" type="button" data-open-diary="${escapeHtml(diary.date)}">
      <span class="summary-seal">
        <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
      </span>
      <span class="summary-copy">
        <strong>查看当天日记</strong>
        <span>${escapeHtml(diary.title)} · ${escapeHtml(diary.mood)}</span>
      </span>
      <svg class="icon summary-arrow" aria-hidden="true"><use href="#i-chevron-right"></use></svg>
    </button>
  `;
}

function renderChat(options = {}) {
  updateChatHeader();
  const messages = state.chat.messages;
  let content = '<div class="stream-spacer"></div>';

  content += messages.map(messageRowHtml).join("");

  if (state.isSending) content += typingRowHtml();
  if (state.chat.diary) content += diarySummaryHtml(state.chat.diary);

  els.chatFeed.innerHTML = `<div class="chat-stream">${content}</div>`;

  if (options.scroll !== false) {
    requestAnimationFrame(() => {
      els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
    });
  }
}

async function loadChat(options = {}) {
  if (!options.silent) {
    els.chatFeed.innerHTML = '<div class="feed-loading"><span></span>正在打开今天这一页…</div>';
  }
  try {
    const data = await request("/chat");
    state.chat = {
      date: data.date,
      messages: data.messages || [],
      diary: data.diary || null,
    };
    if (state.time) {
      state.time.logical_date = data.date;
    }
    renderChat({ scroll: !options.silent });
  } catch (error) {
    if (error.status !== 401) {
      els.chatFeed.innerHTML = `
        <div class="feed-loading">
          <span></span>${escapeHtml(error.message)}
          <button class="text-button" type="button" data-retry-chat>重试</button>
        </div>
      `;
    }
  }
}

function toggleAttachmentPanel(force) {
  if (!els.attachmentPanel) return;
  const shouldOpen =
    typeof force === "boolean"
      ? force
      : els.attachmentPanel.hidden;
  if (shouldOpen && els.composer.classList.contains("has-content")) return;
  els.attachmentPanel.hidden = !shouldOpen;
  els.plusButton.classList.toggle("is-active", shouldOpen);
  els.plusButton.setAttribute("aria-expanded", String(shouldOpen));
  els.plusButton.setAttribute(
    "aria-label",
    shouldOpen ? "关闭附件菜单" : "添加照片或文件"
  );
  if (shouldOpen) {
    els.chatInput.blur();
    setKeyboardMode(false);
  }
}

function isTextLikeFile(file) {
  const name = String(file.name || "").toLowerCase();
  if (String(file.type || "").startsWith("text/")) return true;
  return /\.(txt|md|markdown|csv|json|log|yaml|yml|xml|html|css|js)$/.test(name);
}

function readTextExcerpt(file) {
  if (!isTextLikeFile(file)) return Promise.resolve("");
  return file
    .slice(0, 24000)
    .text()
    .then((value) =>
      String(value || "")
        .replace(/\u0000/g, "")
        .slice(0, 20000)
    )
    .catch(() => "");
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("这张照片暂时无法读取"));
    };
    image.src = url;
  });
}

async function compressedImageDataUrl(file) {
  const image = await loadImageFromFile(file);
  let width = Number(image.naturalWidth || image.width || 0);
  let height = Number(image.naturalHeight || image.height || 0);
  if (!width || !height) throw new Error("这张照片暂时无法读取");
  const maxSide = 960;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("这张照片暂时无法处理");
  context.fillStyle = "#fffaf3";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  let data = "";
  for (const quality of [0.72, 0.62, 0.52, 0.42]) {
    data = canvas.toDataURL("image/jpeg", quality);
    if (data.length <= 230000) break;
  }
  if (data.length > 240000) throw new Error("照片压缩后仍然太大，请换一张");
  return data;
}

async function attachmentFromFile(file, kind) {
  if (!file) return null;
  if (file.size > 10 * 1024 * 1024) {
    showToast(`${file.name} 超过 10 MB，暂时不能加入`);
    return null;
  }
  const base = {
    local_id: `draft-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    kind: kind === "image" ? "image" : "file",
    name: String(file.name || "附件").slice(0, 80),
    mime_type: String(file.type || "application/octet-stream").slice(0, 100),
    size_bytes: Number(file.size || 0),
    preview_data: null,
    text_excerpt: null,
  };
  if (base.kind === "image") {
    try {
      base.preview_data = await compressedImageDataUrl(file);
      base.mime_type = "image/jpeg";
    } catch (error) {
      showToast(error.message || "照片处理失败");
      return null;
    }
  } else {
    base.text_excerpt = await readTextExcerpt(file);
  }
  return base;
}

async function addDraftAttachments(fileList, kind) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  const remaining = 3 - state.draftAttachments.length;
  if (remaining <= 0) {
    showToast("每条记录最多添加 3 个附件");
    return;
  }
  const selected = files.slice(0, remaining);
  if (files.length > remaining) showToast("每条记录最多添加 3 个附件");
  state.attachmentsPreparing = true;
  renderAttachmentDrafts();
  updateComposerState();
  try {
    for (const file of selected) {
      const attachment = await attachmentFromFile(file, kind);
      if (attachment) state.draftAttachments.push(attachment);
      renderAttachmentDrafts();
      updateComposerState();
    }
  } finally {
    state.attachmentsPreparing = false;
    renderAttachmentDrafts();
    updateComposerState();
    toggleAttachmentPanel(false);
  }
}

function renderAttachmentDrafts() {
  if (!els.attachmentDrafts) return;
  const items = state.draftAttachments;
  els.attachmentDrafts.hidden = !items.length && !state.attachmentsPreparing;
  els.attachmentDrafts.classList.toggle(
    "is-preparing",
    state.attachmentsPreparing
  );
  els.attachmentDrafts.innerHTML = items
    .map((attachment) => {
      const preview =
        attachment.kind === "image" &&
        SAFE_IMAGE_PREVIEW.test(String(attachment.preview_data || ""))
          ? `<img src="${escapeHtml(attachment.preview_data)}" alt="" />`
          : `<span class="attachment-draft-icon"><svg class="icon" aria-hidden="true"><use href="#i-paperclip"></use></svg></span>`;
      return `
        <div class="attachment-draft">
          ${preview}
          <span class="attachment-draft-copy">
            <strong>${escapeHtml(attachment.name)}</strong>
            <small>${formatFileSize(attachment.size_bytes)}</small>
          </span>
          <button
            class="attachment-draft-remove"
            type="button"
            data-remove-attachment="${escapeHtml(attachment.local_id)}"
            aria-label="移除附件"
          >
            <svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg>
          </button>
        </div>
      `;
    })
    .join("");
}

async function sendChat(event) {
  event.preventDefault();
  const text = els.chatInput.value.trim();
  const pendingAttachments = state.draftAttachments.map((attachment) => ({
    kind: attachment.kind,
    name: attachment.name,
    mime_type: attachment.mime_type,
    size_bytes: attachment.size_bytes,
    preview_data: attachment.preview_data || null,
    text_excerpt: attachment.text_excerpt || null,
  }));
  if ((!text && !pendingAttachments.length) || state.isSending || state.attachmentsPreparing) {
    return;
  }

  state.isSending = true;
  els.chatInput.value = "";
  state.draftAttachments = [];
  renderAttachmentDrafts();
  toggleAttachmentPanel(false);
  updateComposerState();
  const optimisticId = `local-${Date.now()}`;
  const previousDate = state.chat.date;
  state.chat.messages.push({
    id: optimisticId,
    role: "user",
    content: text,
    attachments: pendingAttachments,
    created_at: new Date().toISOString(),
  });
  renderChat();

  try {
    const data = await request("/chat", {
      method: "POST",
      body: JSON.stringify({
        text,
        attachments: pendingAttachments,
      }),
      timeout: 120000,
    });

    if (data.date !== previousDate) {
      if (state.time) state.time.logical_date = data.date;
      state.isSending = false;
      await loadServerTime();
      await loadChat();
      showToast("已经跨过凌晨 4 点，这段话写进了新的一天");
      return;
    }

    state.chat.messages = state.chat.messages.filter(
      (message) => message.id !== optimisticId
    );
    state.chat.messages.push(data.user_message, data.assistant_message);
  } catch (error) {
    if (error.status !== 401) {
      showToast(error.message);
      if (!state.draftAttachments.length) {
        state.draftAttachments = pendingAttachments.map((attachment) => ({
          ...attachment,
          local_id: `restore-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        }));
        renderAttachmentDrafts();
      }
      await loadChat({ silent: true });
    }
  } finally {
    state.isSending = false;
    updateComposerState();
    renderChat();
  }
}

/* Sheets */

function openSheet(sheet) {
  closeAllSheets(true);
  clearTimeout(sheetHideTimer);
  state.activeSheet = sheet;
  els.sheetBackdrop.hidden = false;
  sheet.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => {
    els.sheetBackdrop.classList.add("is-open");
    sheet.classList.add("is-open");
  });
}

function closeAllSheets(immediate = false) {
  clearTimeout(sheetHideTimer);
  els.sheets.forEach((sheet) => {
    sheet.classList.remove("is-open");
    sheet.setAttribute("aria-hidden", "true");
  });
  els.sheetBackdrop.classList.remove("is-open");
  state.activeSheet = null;
  if (immediate) {
    els.sheetBackdrop.hidden = true;
    return;
  }
  sheetHideTimer = setTimeout(() => {
    if (!document.querySelector(".sheet.is-open")) {
      els.sheetBackdrop.hidden = true;
    }
  }, 340);
}

/* Diary calendar */

function ensureCalendarMonthFromDate(key) {
  const [year, month] = key.split("-").map(Number);
  state.calendar.year = year;
  state.calendar.month = month;
}

function currentMonthKey(year = state.calendar.year, month = state.calendar.month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function isCurrentOrPastMonth(year, month) {
  if (!state.time) return true;
  const [todayYear, todayMonth] = state.time.logical_date.split("-").map(Number);
  return year < todayYear || (year === todayYear && month <= todayMonth);
}

function renderCalendar() {
  const { year, month, events } = state.calendar;
  if (!year || !month) return;

  els.calendarMonth.textContent = formatMonth(year, month);
  els.calendarNext.disabled = !isCurrentOrPastMonth(year + (month === 12 ? 1 : 0), month === 12 ? 1 : month + 1);

  const first = new Date(year, month - 1, 1, 12);
  const leading = (first.getDay() + 6) % 7;
  const gridStart = new Date(year, month - 1, 1 - leading, 12);
  const todayKey = state.time?.logical_date;
  const cells = [];

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const key = toDateKey(date);
    const cellMonth = date.getMonth() + 1;
    const outside = cellMonth !== month || date.getFullYear() !== year;
    const future = Boolean(todayKey && key > todayKey);
    const event = events.get(key);
    const isSelected = state.selectedDate === key;
    const isToday = todayKey === key;
    const moods = event?.moods || (event?.has_diary ? [event.mood || "平静"] : []);
    const classes = [
      "calendar-day",
      outside ? "is-outside" : "",
      future ? "is-future" : "",
      isSelected ? "is-selected" : "",
      isToday ? "is-today" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const dots = [
      ...moods.slice(0, 3).map((mood) =>
        `<i class="dot-diary ${moodClass(mood)}" title="${escapeHtml(mood)}"></i>`
      ),
      event?.has_chat ? '<i class="dot-chat"></i>' : "",
    ].join("");

    cells.push(`
      <button
        class="${classes}"
        type="button"
        data-calendar-day="${key}"
        aria-label="${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日${event?.has_diary ? `，${event.diary_count || 1} 篇日记` : ""}"
        ${future ? "disabled" : ""}
      >
        <span class="day-number">${date.getDate()}</span>
        <span class="day-dots">${dots}</span>
      </button>
    `);
  }

  els.calendarGrid.innerHTML = cells.join("");
}

async function loadCalendarMonth({ year, month, selectDate, keepSelected = false }) {
  state.calendar.year = year;
  state.calendar.month = month;
  if (!selectDate && !keepSelected) {
    const today = state.time?.logical_date;
    const sameMonth = today?.startsWith(currentMonthKey(year, month));
    state.selectedDate = sameMonth
      ? today
      : toDateKey(new Date(year, month - 1, 1, 12));
  } else if (selectDate) {
    state.selectedDate = selectDate;
  }

  try {
    const data = await request(`/diaries/calendar?month=${currentMonthKey(year, month)}`);
    state.calendar.events = new Map(
      (data.events || []).map((item) => [item.date, item])
    );
    renderCalendar();
    renderSearchState();
  } catch (error) {
    if (error.status !== 401) {
      showToast(error.message);
    }
  }
}

async function loadDiaryPage(options = {}) {
  if (!state.time) {
    try {
      await loadServerTime();
    } catch (error) {
      showToast(error.message);
      return;
    }
  }
  updateDiaryTodayLabel();
  if (!state.calendar.year) {
    ensureCalendarMonthFromDate(state.time.logical_date);
    state.selectedDate = state.time.logical_date;
  }
  if (options.refresh || !state.calendar.events.size) {
    await loadCalendarMonth({
      year: state.calendar.year,
      month: state.calendar.month,
      selectDate: state.selectedDate,
    });
  } else {
    renderCalendar();
    renderSearchState();
  }
}

function updateDiarySearchClear() {
  if (!els.diarySearchClear) return;
  els.diarySearchClear.hidden = !els.diarySearchInput.value.trim();
}

function renderSearchState() {
  const { query, results, loading, error } = state.search;
  els.selectedDay.hidden = !query;
  if (!query) {
    els.selectedDay.innerHTML = "";
    return;
  }

  let content = `
    <div class="search-results-heading">
      <h2>“${escapeHtml(query)}”</h2>
      <span>${loading ? "正在寻找" : `${results.length} 篇相关日记`}</span>
    </div>
  `;

  if (loading) {
    content += '<div class="selected-loading"><span></span>正在翻找这一页记忆…</div>';
  } else if (error) {
    content += `
      <div class="search-empty">
        <h3>搜索暂时没有完成</h3>
        <p>${escapeHtml(error)}</p>
        <button class="small-button" type="button" data-retry-search>再试一次</button>
      </div>
    `;
  } else if (!results.length) {
    content += `
      <div class="search-empty">
        <h3>没有找到相近的一页</h3>
        <p>试试更短的关键词，或只记得的一个名字、一个地点。</p>
      </div>
    `;
  } else {
    content += `
      <div class="search-results">
        ${results
          .map(
            (item) => `
              <button class="search-result" type="button" data-entry-id="${Number(item.id)}" data-entry-date="${escapeHtml(item.date)}">
                <span class="search-result-top">
                  <time>${formatShortDate(item.date)} · ${escapeHtml(item.mood)}</time>
                  <span class="source-label">${item.source === "manual" ? "手写" : "AI 整理"}</span>
                </span>
                <h3>${escapeHtml(item.title)}</h3>
                <p>${escapeHtml(item.snippet || item.summary || "")}</p>
              </button>
            `
          )
          .join("")}
      </div>
    `;
  }

  els.selectedDay.innerHTML = content;
}

async function performDiarySearch(query, requestId) {
  if (!query || requestId !== state.search.requestId) return;
  state.search.loading = true;
  state.search.error = "";
  renderSearchState();
  try {
    const data = await request(
      `/diaries/search?q=${encodeURIComponent(query)}&limit=30`
    );
    if (requestId !== state.search.requestId) return;
    state.search.results = data.items || [];
  } catch (error) {
    if (requestId !== state.search.requestId) return;
    if (error.status !== 401) state.search.error = error.message;
    state.search.results = [];
  } finally {
    if (requestId === state.search.requestId) {
      state.search.loading = false;
      renderSearchState();
    }
  }
}

function scheduleDiarySearch() {
  clearTimeout(state.search.timer);
  const query = els.diarySearchInput.value.trim();
  updateDiarySearchClear();
  state.search.query = query;
  state.search.error = "";
  const requestId = ++state.search.requestId;

  if (!query) {
    state.search.results = [];
    state.search.loading = false;
    renderSearchState();
    return;
  }

  state.search.results = [];
  state.search.loading = true;
  renderSearchState();
  state.search.timer = setTimeout(
    () => performDiarySearch(query, requestId),
    320
  );
}

function clearDiarySearch() {
  clearTimeout(state.search.timer);
  state.search = {
    query: "", results: [], loading: false, error: "",
    requestId: state.search.requestId + 1, timer: null,
  };
  els.diarySearchInput.value = "";
  updateDiarySearchClear();
  renderSearchState();
}

function selectCalendarDay(date) {
  if (!state.time || date > state.time.logical_date) return;
  state.selectedDate = date;
  renderCalendar();
  openDiaryDetail(date);
}

function moveCalendarMonth(offset) {
  if (!state.calendar.year) return;
  if (state.search.query) clearDiarySearch();
  let year = state.calendar.year;
  let month = state.calendar.month + offset;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  if (month > 12) {
    month = 1;
    year += 1;
  }
  if (!isCurrentOrPastMonth(year, month)) return;
  loadCalendarMonth({ year, month });
}

function goToTodayCalendar() {
  if (!state.time) return;
  if (state.search.query) clearDiarySearch();
  const [year, month] = state.time.logical_date.split("-").map(Number);
  loadCalendarMonth({
    year,
    month,
    selectDate: state.time.logical_date,
  });
}

/* Diary detail page and editor */

function showDiaryDetailPage() {
  state.detail.open = true;
  els.diaryDetailPage.classList.add("is-open");
  els.diaryDetailPage.setAttribute("aria-hidden", "false");
}

function hideDiaryDetailPage() {
  state.detail.open = false;
  els.diaryDetailPage.classList.remove("is-open");
  els.diaryDetailPage.setAttribute("aria-hidden", "true");
}

function closeDiaryDetail(immediate = false) {
  if (!state.detail.open) return;
  hideDiaryDetailPage();
  state.detail.date = null;
  state.detail.diary = null;
  state.detail.requestId += 1;
  if (history.state?.yiyeDiary) history.replaceState(null, "");
  if (immediate) {
    els.diaryDetailBody.innerHTML = "";
    els.diaryDetailFooter.innerHTML = "";
  }
}

function requestCloseDiaryDetail() {
  if (history.state?.yiyeDiary) history.back();
  else closeDiaryDetail();
}

async function openDiaryDetail(date, entryId = null, { restore = false, replace = false } = {}) {
  if (!date) return;
  closeAllSheets(true);
  const prior = history.state?.yiyeDiary;
  if (!restore && (prior?.date !== date || prior.entryId !== entryId)) {
    const next = { date, entryId, fromDay: Boolean(entryId && prior?.date === date && !prior.entryId) };
    if (replace) history.replaceState({ yiyeDiary: next }, "");
    else history.pushState({ yiyeDiary: next }, "");
  }
  state.detail.date = date;
  state.detail.diary = null;
  els.diaryDetailTitle.textContent = formatLongDate(date);
  els.diaryDetailFooter.innerHTML = "";
  els.diaryDetailBody.innerHTML = '<div class="sheet-loading"><span></span>正在打开日记…</div>';
  showDiaryDetailPage();
  const requestId = ++state.detail.requestId;
  try {
    const data = await request(entryId ? `/diaries/entries/${entryId}` : `/diaries/${date}/entries`);
    if (requestId !== state.detail.requestId) return;
    if (entryId) renderDiaryDetail(data.diary);
    else renderDiaryDay(data);
  } catch (error) {
    if (requestId !== state.detail.requestId || error.status === 401) return;
    els.diaryDetailBody.innerHTML = `
      <div class="empty-day-card">
        <h3>暂时无法打开日记</h3>
        <p>${escapeHtml(error.message)}</p>
        <button class="small-button" type="button" data-retry-day>再试一次</button>
      </div>
    `;
  }
}

function renderDiaryDay({ date, entries, can_generate: canGenerate }) {
  const groups = [["ai", "AI 日记"], ["manual", "手写日记"]];
  els.diaryDetailBody.innerHTML = groups.map(([source, label]) => {
    const items = entries.filter((entry) => entry.source === source);
    return `
      <section class="diary-day-group">
        <h2>${label} <span>${items.length}</span></h2>
        ${items.length ? items.map((entry) => `
          <button class="search-result" type="button" data-entry-id="${Number(entry.id)}" data-entry-date="${escapeHtml(date)}">
            <span class="search-result-top">
              <time>${escapeHtml(formatMessageTime(entry.created_at))}</time>
              <span class="source-label">${escapeHtml(entry.mood)}</span>
            </span>
            <h3>${escapeHtml(entry.title)}</h3>
            <p>${escapeHtml(textExcerpt(entry.content, 140))}</p>
          </button>
        `).join("") : '<p class="diary-day-empty">暂无日记</p>'}
      </section>
    `;
  }).join("");
  els.diaryDetailBody.scrollTop = 0;
  els.diaryDetailFooter.innerHTML = date > state.time.logical_date ? "" : `
    ${canGenerate ? `<button class="secondary-button day-generate-button" type="button" data-generate-day="${date}">生成 AI 日记</button>` : ""}
    <button class="primary-button" type="button" data-write-day="${date}">写一篇</button>
  `;
}

function renderDiaryDetail(diary) {
  state.detail.diary = diary;
  els.diaryDetailTitle.textContent = formatLongDate(diary.date);
  const memoryText = (diary.memory_summary || diary.summary || "").trim();
  const memoryIsAi = Boolean(diary.memory_summary);
  els.diaryDetailBody.innerHTML = `
    <h2 class="diary-detail-title">${escapeHtml(diary.title)}</h2>
    <div class="diary-detail-meta">
      <span class="detail-mood">${escapeHtml(diary.mood)}</span>
      <span class="detail-meta-text">${diary.source === "manual" ? "手写日记" : "由你的记录整理"}</span>
    </div>
    <div class="detail-illustration" aria-hidden="true"></div>
    <div class="detail-prose">
      ${escapeHtml(diary.content)
        .split(/\n{2,}/)
        .map((paragraph) => `<p>${paragraph}</p>`)
        .join("")}
    </div>
    ${
      diary.tags?.length
        ? `<div class="detail-tags">${diary.tags
            .map((tag) => `<span>${escapeHtml(tag)}</span>`)
            .join("")}</div>`
        : ""
    }
    ${
      memoryText && CONFIG.showMemorySummary !== false
        ? `
          <section class="memory-preview">
            <div class="memory-preview-head">
              <strong>
                <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
                记忆摘要
              </strong>
              <span class="memory-test-badge">${memoryIsAi ? "测试中 · 仅你可见" : "正文短摘要"}</span>
            </div>
            <p>${escapeHtml(memoryText)}</p>
            <small>${
              memoryIsAi
                ? "这是给 AI 的极简长期记忆，帮助它记住重要习惯与偏好；测试结束后可以隐藏。"
                : "没有 AI 记忆时，使用正文的简短摘录。"
            }</small>
          </section>
        `
        : ""
    }
    <div class="detail-source">
      <svg class="icon" aria-hidden="true"><use href="#i-lock"></use></svg>
      这篇日记仅你可见。
    </div>
  `;
  els.diaryDetailFooter.innerHTML = `
    <button class="secondary-button" type="button" data-delete-diary="${Number(diary.id)}">
      删除
    </button>
    <button class="primary-button" type="button" data-edit-diary="${Number(diary.id)}">
      编辑这一页
      <svg class="icon" aria-hidden="true"><use href="#i-edit"></use></svg>
    </button>
  `;
  requestAnimationFrame(() => {
    els.diaryDetailBody.scrollTop = 0;
  });
}

function activateSubpage(name) {
  state.subpage = name;
  els.writerPage.classList.toggle("is-open", name === "writer");
  els.writerPage.setAttribute("aria-hidden", name === "writer" ? "false" : "true");
  els.organizerPage.classList.toggle("is-open", name === "organizer");
  els.organizerPage.setAttribute(
    "aria-hidden",
    name === "organizer" ? "false" : "true"
  );
}

function closeSubpageVisual() {
  state.subpage = null;
  els.writerPage.classList.remove("is-open");
  els.writerPage.setAttribute("aria-hidden", "true");
  els.organizerPage.classList.remove("is-open");
  els.organizerPage.setAttribute("aria-hidden", "true");
}

function openSubpage(name) {
  closeAllSheets(true);
  activateSubpage(name);
  if (history.state?.yiyeSubpage === name) {
    history.replaceState({ yiyeSubpage: name }, "");
  } else {
    history.pushState({ yiyeSubpage: name }, "");
  }
}

function requestCloseSubpage(name) {
  if (history.state?.yiyeSubpage === name) history.back();
  else closeSubpageVisual();
}

function handleAppBack() {
  if (!els.confirmLayer.hidden) {
    closeConfirm();
    return true;
  }
  if (!els.attachmentPanel.hidden) {
    toggleAttachmentPanel(false);
    return true;
  }
  if (state.activeSheet) {
    closeAllSheets();
    return true;
  }
  if (state.subpage) {
    requestCloseSubpage(state.subpage);
    return true;
  }
  if (state.detail.open) {
    requestCloseDiaryDetail();
    return true;
  }
  if (history.state?.yiyeDiary || history.state?.yiyeSubpage) {
    history.back();
    return true;
  }
  if (state.currentPage !== "chat") {
    switchPage("chat");
    return true;
  }
  return false;
}

function bindNativeBackNavigation() {
  const nativeApp = window.Capacitor?.Plugins?.App;
  if (
    state.nativeBackListenerAttached ||
    !nativeApp?.addListener ||
    !window.Capacitor?.isNativePlatform?.()
  ) {
    return;
  }
  state.nativeBackListenerAttached = true;
  nativeApp.addListener("backButton", ({ canGoBack } = {}) => {
    if (handleAppBack()) return;
    if (canGoBack) {
      history.back();
      return;
    }
    nativeApp.exitApp?.();
  });
}

function openEditor(date, diary = null) {
  if (!date) return;
  if (date > state.time?.logical_date) {
    showToast("还不能写给未来的日记");
    return;
  }

  state.editorDate = date;
  state.editorDiary = diary;
  state.editorMood = diary?.mood && MOODS.includes(diary.mood) ? diary.mood : "平静";
  els.writerPageTitle.textContent = diary ? "修改日记" : "写日记";
  els.editorDate.textContent = formatLongDate(date);
  els.editorTitle.value = diary?.title || "";
  els.editorContent.value = diary?.content || "";
  els.editorTags.value = (diary?.tags || []).join("，");
  els.moodOptions.querySelectorAll("[data-mood]").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.mood === state.editorMood);
  });
  openSubpage("writer");
  requestAnimationFrame(() => {
    els.editorTitle.focus();
  });
}

async function openOrganizer(date) {
  if (!date) return;
  if (date > state.time?.logical_date) {
    showToast("未来的日子还不能整理");
    return;
  }
  const requestId = ++state.organizer.requestId;
  state.organizer.date = date;
  state.organizer.messages = [];
  state.organizer.hasAiDiary = false;
  els.organizerDate.textContent = formatLongDate(date);
  els.organizerUserCount.textContent = "…";
  els.organizerDiaryStatus.textContent = "正在查看";
  els.organizerStart.disabled = true;
  els.organizerPreview.innerHTML =
    '<div class="sheet-loading"><span></span>正在整理这一天的线索…</div>';
  openSubpage("organizer");
  try {
    const [chat, day] = await Promise.all([
      request(`/chat?date=${encodeURIComponent(date)}`),
      request(`/diaries/${encodeURIComponent(date)}/entries`),
    ]);
    if (requestId !== state.organizer.requestId) return;
    const userMessages = (chat.messages || []).filter(
      (message) =>
        message.role === "user" &&
        (String(message.content || "").trim() ||
          (message.attachments || []).length)
    );
    const aiDiaries = (day.entries || []).filter(
      (entry) => entry.source === "ai"
    );
    state.organizer.messages = userMessages;
    state.organizer.hasAiDiary = aiDiaries.length > 0;
    els.organizerUserCount.textContent = String(userMessages.length);
    els.organizerDiaryStatus.textContent = aiDiaries.length
      ? `已整理 ${aiDiaries.length} 篇`
      : "尚未整理";
    els.organizerStart.disabled = !day.can_generate;
    els.organizerStart.innerHTML = day.can_generate
      ? '<svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>开始整理'
      : "还没有新的记录";
    els.organizerPreview.innerHTML = userMessages.length
      ? userMessages
          .slice(0, 4)
          .map(
            (message) => `
              <div class="organizer-snippet">
                <span>${formatMessageTime(message.created_at) || "今天"}</span>
                <p>${escapeHtml(
                  textExcerpt(
                    message.content ||
                      `附件：${(message.attachments || [])
                        .map((item) => item.name)
                        .join("、")}`,
                    98
                  )
                )}</p>
              </div>
            `
          )
          .join("")
      : `
          <div class="organizer-empty">
            <strong>今天还没有可以整理的记录</strong>
            <p>先回去和 ${escapeHtml(personaName())} 说几句，再回来收成一页。</p>
          </div>
        `;
  } catch (error) {
    if (requestId !== state.organizer.requestId || error.status === 401) return;
    els.organizerPreview.innerHTML = `
      <div class="organizer-empty">
        <strong>暂时无法读取这一天的记录</strong>
        <p>${escapeHtml(error.message)}</p>
      </div>
    `;
  }
}

async function saveEditor(event) {
  event?.preventDefault();
  if (!state.editorDate) return;
  const title = els.editorTitle.value.trim();
  const content = els.editorContent.value.trim();
  if (!title) {
    showToast("先给这一页起一个标题");
    els.editorTitle.focus();
    return;
  }
  if (!content) {
    showToast("这一天还没有正文");
    els.editorContent.focus();
    return;
  }
  const tags = els.editorTags.value
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);

  showBusy("正在保存这一页…");
  els.editorSaveTop.disabled = true;
  els.writerSaveButton.disabled = true;
  try {
    const editorEntry = state.editorDiary;
    const opened = state.detail.open;
    const wasSubpage = history.state?.yiyeSubpage === "writer";
    const target = editorEntry ? `/diaries/entries/${editorEntry.id}` : `/diaries/${state.editorDate}/entries`;
    const data = await request(target, {
      method: editorEntry ? "PUT" : "POST",
      body: JSON.stringify({
        title,
        content,
        mood: state.editorMood || "平静",
        tags,
      }),
    });
    const saved = data.diary;
    state.profile = null;
    state.selectedDate = saved.date;
    await refreshDataAfterDiaryChange(saved.date, { openDate: saved.date });
    closeSubpageVisual();
    showToast("这一页已经保存");
    await openDiaryDetail(saved.date, editorEntry && opened ? saved.id : null, {
      replace: wasSubpage,
    });
  } catch (error) {
    if (error.status !== 401) showToast(error.message);
  } finally {
    hideBusy();
    els.editorSaveTop.disabled = false;
    els.writerSaveButton.disabled = false;
  }
}

async function generateDiary(date) {
  if (!date || state.isGenerating) return;
  if (date > state.time?.logical_date) {
    showToast("未来的日子还不能生成");
    return;
  }
  const wasSubpage = history.state?.yiyeSubpage === "organizer";
  state.isGenerating = true;
  closeAllSheets(true);
  showBusy("正在整理你的记录…");
  try {
    const data = await request(`/diaries/${date}/entries/generate`, {
      method: "POST",
      timeout: 120000,
    });
    const diary = data.diary;
    state.profile = null;
    state.selectedDate = diary.date;
    await refreshDataAfterDiaryChange(diary.date, { openDate: diary.date });
    closeSubpageVisual();
    showToast("AI 日记已加入这一天");
    await openDiaryDetail(diary.date, null, { replace: wasSubpage });
  } catch (error) {
    if (error.status !== 401) showToast(error.message);
  } finally {
    hideBusy();
    state.isGenerating = false;
  }
}

async function refreshDataAfterDiaryChange(date, options = {}) {
  if (state.time) {
    const [year, month] = date.split("-").map(Number);
    if (
      state.currentPage === "diary" &&
      year === state.calendar.year &&
      month === state.calendar.month
    ) {
      await loadCalendarMonth({
        year,
        month,
        selectDate: options.openDate || state.selectedDate,
      });
    }
  }
  if (state.currentPage === "chat" || state.chat.date === date) {
    await loadChat({ silent: true });
  }
  if (state.search.query && state.currentPage === "diary") {
    await performDiarySearch(
      state.search.query,
      ++state.search.requestId
    );
  }
  if (state.currentPage === "profile") state.profile = null;
}

async function deleteDiary(diary) {
  if (!diary) return;
  const { date, id } = diary;
  openConfirm({
    title: "删除这一页？",
    text: "日记会被删除，但这一天的对话仍会保留。你可以之后再重新整理。",
    confirmLabel: "删除",
    onConfirm: async () => {
      showBusy("正在删除这一页…");
      closeAllSheets();
      try {
        await request(`/diaries/entries/${id}`, { method: "DELETE" });
        if (history.state?.yiyeDiary?.fromDay) history.back();
        else await openDiaryDetail(date, null, { replace: true });
        state.profile = null;
        await refreshDataAfterDiaryChange(date, { openDate: date });
        showToast("这一页已经删除");
      } catch (error) {
        if (error.status !== 401) showToast(error.message);
      } finally {
        hideBusy();
      }
    },
  });
}

function openConfirm({ title, text, confirmLabel = "确认", onConfirm }) {
  els.confirmTitle.textContent = title;
  els.confirmText.textContent = text;
  els.confirmAccept.textContent = confirmLabel;
  state.confirmAction = onConfirm;
  els.confirmLayer.hidden = false;
}

function closeConfirm() {
  els.confirmLayer.hidden = true;
  state.confirmAction = null;
}

/* History */

async function openHistory() {
  openSheet(els.historySheet);
  els.historyBody.innerHTML = '<div class="sheet-loading"><span></span>正在翻找过去的对话…</div>';
  try {
    const data = await request("/chat/days");
    if (!data.items?.length) {
      els.historyBody.innerHTML = `
        <div class="empty-day-card">
          <span class="empty-day-mark"><svg class="icon"><use href="#i-clock"></use></svg></span>
          <h3>还没有过去可翻</h3>
          <p>今天聊过之后，每天凌晨四点都会成为新的一页。</p>
        </div>
      `;
      return;
    }
    els.historyBody.innerHTML = `
      <div class="history-list">
        ${data.items
          .map((item) => {
            const date = parseDateKey(item.date);
            return `
              <button class="history-item" type="button" data-history-date="${item.date}">
                <span class="history-date">
                  <strong>${date.getDate()}</strong>
                  <span>${date.getMonth() + 1}月 · ${WEEKDAY_SHORT[date.getDay()]}</span>
                </span>
                <span class="history-copy">
                  <strong>${WEEKDAYS[date.getDay()]}</strong>
                  <span>${item.message_count} 条对话</span>
                  <span class="history-tags">
                    ${item.has_diary ? "<i>已有日记</i>" : "<i>还没成页</i>"}
                  </span>
                </span>
                <svg class="icon history-arrow" aria-hidden="true"><use href="#i-chevron-right"></use></svg>
              </button>
            `;
          })
          .join("")}
      </div>
    `;
  } catch (error) {
    if (error.status !== 401) {
      els.historyBody.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    }
  }
}

async function openTranscript(date) {
  closeAllSheets(true);
  els.transcriptTitle.textContent = formatShortDate(date);
  els.transcriptBody.innerHTML = '<div class="sheet-loading"><span></span>正在打开那一天的对话…</div>';
  openSheet(els.transcriptSheet);
  try {
    const data = await request(`/chat?date=${encodeURIComponent(date)}`);
    els.transcriptTitle.textContent = formatShortDate(date);
    const title = formatLongDate(date);
    els.transcriptBody.innerHTML = `
      <div class="transcript-heading">
        <h2>${title}</h2>
        <p>${data.messages.length} 条对话${data.has_diary ? " · 已整理成日记" : " · 还没有整理成日记"}</p>
      </div>
      <div class="transcript-stream">
        ${
          data.messages.length
            ? data.messages.map(messageRowHtml).join("")
            : '<div class="empty-day-card"><h3>这一天没有说话</h3><p>但空白也可以是一种记录。</p></div>'
        }
      </div>
      <div class="empty-actions" style="margin-top:18px">
        ${
          data.has_diary
            ? `<button class="small-button small-button--primary" type="button" data-transcript-diary="${date}">查看这一天的日记</button>`
            : data.messages.length
              ? `<button class="small-button small-button--primary" type="button" data-transcript-generate="${date}">
                  <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
                  整理成日记
                </button>`
              : ""
        }
        <button class="small-button" type="button" data-write-day="${date}">
          <svg class="icon" aria-hidden="true"><use href="#i-edit"></use></svg>
          手写这一页
        </button>
      </div>
    `;
  } catch (error) {
    if (error.status !== 401) {
      els.transcriptBody.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    }
  }
}

/* Profile */

const androidUpdate = {
  ready: null,
  checking: false,
  installing: false,
  lastCheck: 0,
  permissionPending: false,
  openedVersion: null,
  blockedVersion: Number(localStorage.getItem(UPDATE_BLOCK_KEY)) || 0,
};

function clearAndroidUpdateBlock() {
  androidUpdate.blockedVersion = 0;
  localStorage.removeItem(UPDATE_BLOCK_KEY);
}

function blockAndroidUpdateVersion(versionCode) {
  androidUpdate.blockedVersion = Number(versionCode) || 0;
  if (androidUpdate.blockedVersion) {
    localStorage.setItem(UPDATE_BLOCK_KEY, String(androidUpdate.blockedVersion));
  }
}

function androidUpdatePlugin() {
  const capacitor = window.Capacitor;
  if (capacitor?.getPlatform?.() !== "android" || !capacitor.isPluginAvailable?.("AndroidUpdates")) return null;
  return capacitor.Plugins.AndroidUpdates;
}

function refreshAndroidUpdateButton() {
  const button = els.profileContent.querySelector("[data-android-update]");
  if (!button) return;
  button.disabled = androidUpdate.checking;
  const label = button.querySelector("span");
  label.textContent = androidUpdate.checking
    ? "正在检查更新…"
    : androidUpdate.ready
      ? `安装 v${androidUpdate.ready.versionName}`
      : "检查应用更新";
}

async function installAndroidUpdate() {
  if (!state.token || !androidUpdate.ready || androidUpdate.installing) {
    return false;
  }
  androidUpdate.installing = true;
  try {
    const result = await androidUpdatePlugin().install();
    if (result.needsPermission) {
      androidUpdate.permissionPending = true;
      showToast("请允许一页安装应用，返回后会自动继续");
      return true;
    }
    androidUpdate.permissionPending = false;
    androidUpdate.openedVersion = androidUpdate.ready.versionCode;
    clearAndroidUpdateBlock();
    return true;
  } catch (error) {
    showToast(error.message || "无法打开 Android 安装界面");
    return false;
  } finally {
    androidUpdate.installing = false;
  }
}

async function checkAndroidUpdate(
  manual = false,
  { force = false, autoInstall = false } = {}
) {
  const plugin = androidUpdatePlugin();
  if (!plugin || !state.token || androidUpdate.checking) return;
  if (manual && androidUpdate.ready) {
    if (await installAndroidUpdate()) return;
    androidUpdate.ready = null;
  }
  const minimumGap = force ? 10 * 1000 : 2 * 60 * 1000;
  if (
    !manual &&
    !androidUpdate.permissionPending &&
    Date.now() - androidUpdate.lastCheck < minimumGap
  ) {
    return;
  }
  const token = state.token;
  androidUpdate.lastCheck = Date.now();
  androidUpdate.checking = true;
  refreshAndroidUpdateButton();
  try {
    const result = await plugin.prepare({ token });
    if (token !== state.token) return;
    androidUpdate.ready = result.available ? result : null;
    if (!result.available) {
      androidUpdate.permissionPending = false;
      clearAndroidUpdateBlock();
      if (manual) showToast("已是最新版本");
      return;
    }
    if (androidUpdate.blockedVersion !== result.versionCode) {
      clearAndroidUpdateBlock();
    }
    let permissionGranted = null;
    try {
      const permission = await plugin.canInstall();
      permissionGranted = Boolean(permission.granted);
    } catch {
      permissionGranted = null;
    }
    if (permissionGranted === true) {
      clearAndroidUpdateBlock();
    } else if (permissionGranted === false) {
      if (androidUpdate.permissionPending) {
        androidUpdate.permissionPending = false;
        androidUpdate.openedVersion = result.versionCode;
        blockAndroidUpdateVersion(result.versionCode);
        showToast("更新已准备好，可在「我的」里再次安装");
        return;
      }
      if (
        !manual &&
        androidUpdate.blockedVersion === result.versionCode
      ) {
        return;
      }
    }
    const needsInstall =
      androidUpdate.permissionPending ||
      androidUpdate.openedVersion !== result.versionCode;
    if (
      !document.hidden &&
      needsInstall &&
      (manual || autoInstall || androidUpdate.permissionPending)
    ) {
      showToast(`发现新版 v${result.versionName}，正在打开安装界面`);
      await installAndroidUpdate();
    }
  } catch (error) {
    androidUpdate.ready = null;
    if (manual) showToast(error.message || "暂时无法检查更新");
  } finally {
    androidUpdate.checking = false;
    refreshAndroidUpdateButton();
  }
}

async function loadProfile(force = false) {
  if (state.profile && !force) {
    renderProfile();
    return;
  }
  els.profileContent.innerHTML = '<div class="feed-loading"><span></span>正在整理你的记录…</div>';
  try {
    state.profile = await request("/profile");
    state.persona = normalisePersonaClient(state.profile.persona);
    renderProfile();
  } catch (error) {
    if (error.status !== 401) {
      els.profileContent.innerHTML = `
        <div class="empty-day-card">
          <span class="empty-day-mark"><svg class="icon"><use href="#i-refresh"></use></svg></span>
          <h3>暂时没有整理出来</h3>
          <p>${escapeHtml(error.message)}</p>
          <div class="empty-actions">
            <button class="small-button" type="button" data-retry-profile>再试一次</button>
          </div>
        </div>
      `;
    }
  }
}

function weekActivityHeight(item) {
  if (!item) return 9;
  const height = 10 + Math.min(55, Number(item.messages || 0) * 8) + (item.has_diary ? 22 : 0);
  return Math.min(92, Math.max(11, height));
}

function renderProfile() {
  const profile = state.profile;
  if (!profile) return;
  const user = profile.user;
  const stats = profile.stats;
  const activity = profile.week_activity || [];
  const latest = profile.latest_diary;
  const persona = normalisePersonaClient(profile.persona);
  const memory = profile.memory || { days: 0, chars: 0 };

  els.profileContent.innerHTML = `
    <div class="profile-hero">
      <span class="profile-avatar">${escapeHtml((user.nickname || "你").slice(0, 1))}</span>
      <div class="profile-copy">
        <h2>${escapeHtml(user.nickname)}</h2>
        <p>${escapeHtml(user.email)}</p>
      </div>
      <div class="profile-days">
        <strong>${formatNumber(stats.active_days)}</strong>
        个记录日
      </div>
    </div>

    <section class="persona-card">
      <span class="persona-orb">${escapeHtml((persona.name || "一").slice(0, 1))}</span>
      <div class="persona-card-copy">
        <p class="eyebrow">AI COMPANION</p>
        <h2>${escapeHtml(persona.name)}</h2>
        <p>${escapeHtml(persona.preset_label)} · ${escapeHtml(persona.note || "还没有写下性格描述")}</p>
        <span class="persona-memory-note">
          <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
          ${memory.days ? `已记住 ${formatNumber(memory.days)} 天的重点 · ${formatNumber(memory.chars)} 字` : "写下第一篇 AI 日记后，会慢慢形成记忆"}
        </span>
      </div>
      <button class="persona-card-action" type="button" data-open-persona>调整</button>
    </section>

    <div class="stats-strip">
      <div><strong>${formatNumber(stats.diary_count)}</strong><span>篇日记</span></div>
      <i></i>
      <div><strong>${formatCompact(stats.total_chars)}</strong><span>累计字数</span></div>
      <i></i>
      <div><strong>${formatNumber(stats.chat_day_count)}</strong><span>个对话日</span></div>
    </div>

    <section class="week-card">
      <div class="week-card-head">
        <div>
          <p class="eyebrow">WEEKLY REVIEW</p>
          <h2>这一周</h2>
        </div>
        <span>${activity.length ? `${activity[0].date.slice(5).replace("-", ".")} — ${activity[activity.length - 1].date.slice(5).replace("-", ".")}` : ""}</span>
      </div>
      <div class="week-chart">
        ${activity
          .map((item) => {
            const date = parseDateKey(item.date);
            const isToday = item.date === state.time?.logical_date;
            return `
              <div class="week-day ${isToday ? "is-today" : ""}">
                <span class="week-track"><i style="--height:${weekActivityHeight(item)}%"></i></span>
                <small>${WEEKDAY_SHORT[date.getDay()]}</small>
              </div>
            `;
          })
          .join("")}
      </div>
      <div class="week-note">
        <span class="week-note-icon">
          <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
        </span>
        <p>${
          latest
            ? `最近的一页写于 ${formatShortDate(latest.date)}：「${escapeHtml(latest.title)}」。${escapeHtml(latest.summary || "")}`
            : "等你写下第一页，这里会慢慢出现属于你的节奏。"
        }</p>
      </div>
    </section>

    <section class="ai-card">
      <span class="ai-card-icon">
        <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
      </span>
      <span class="ai-card-copy">
        <strong>${escapeHtml(profile.ai.provider)} · ${escapeHtml(profile.ai.model)}</strong>
        <span>由服务端安全连接，API Key 不会进入手机</span>
      </span>
      <span class="ai-status">${profile.ai.configured ? "已连接" : "待配置"}</span>
    </section>

    <section class="privacy-card">
      <svg class="icon" aria-hidden="true"><use href="#i-shield"></use></svg>
      <span>聊天与日记默认只对你自己可见。发送给 AI 的文字仅用于生成你的日记与分析。</span>
    </section>

    ${androidUpdatePlugin() ? `
      <button class="logout-row" type="button" data-android-update>
        <span>检查应用更新</span>
        <svg class="icon" aria-hidden="true"><use href="#i-refresh"></use></svg>
      </button>
    ` : ""}
    <button class="logout-row" type="button" id="logoutButton">
      <span>退出登录</span>
      <svg class="icon" aria-hidden="true"><use href="#i-logout"></use></svg>
    </button>
    <p class="profile-footnote">一页 · AI DIARY v${escapeHtml(CONFIG.appVersion || "1.3.0")}</p>
  `;
  refreshAndroidUpdateButton();

  document.querySelector("#logoutButton")?.addEventListener("click", () => {
    closeAllSheets(true);
    forceSignOut();
    showToast("已退出登录");
  });
}

/* Persona */

function updatePersonaRangeOutputs() {
  [
    els.personaHumor,
    els.personaCuriosity,
    els.personaDirectness,
  ].forEach((input) => {
    const output = input?.parentElement?.querySelector("output");
    if (output) output.textContent = input.value;
  });
}

function selectPersonaPreset(preset) {
  els.personaPresets.querySelectorAll("[data-persona-preset]").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.personaPreset === preset);
  });
}

function openPersonaEditor() {
  const persona = normalisePersonaClient(
    state.profile?.persona || state.persona || DEFAULT_PERSONA
  );
  els.personaName.value = persona.name;
  els.personaNote.value = persona.note;
  els.personaHumor.value = String(persona.humor);
  els.personaCuriosity.value = String(persona.curiosity);
  els.personaDirectness.value = String(persona.directness);
  selectPersonaPreset(persona.preset);
  updatePersonaRangeOutputs();
  openSheet(els.personaSheet);
}

async function savePersona(event) {
  event.preventDefault();
  const name = els.personaName.value.trim();
  if (!name) {
    showToast("先给这个 AI 起一个名字");
    els.personaName.focus();
    return;
  }
  const selectedPreset =
    els.personaPresets.querySelector("[data-persona-preset].is-selected")?.dataset
      .personaPreset || "warm";
  const payload = {
    name,
    preset: selectedPreset,
    note: els.personaNote.value.trim(),
    humor: Number(els.personaHumor.value),
    curiosity: Number(els.personaCuriosity.value),
    directness: Number(els.personaDirectness.value),
  };

  els.personaSaveButton.disabled = true;
  try {
    const data = await request("/profile/persona", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    state.persona = normalisePersonaClient(data.persona);
    if (state.profile) state.profile.persona = data.persona;
    closeAllSheets();
    renderProfile();
    showToast("人格已经更新，下一句对话会用新的语气");
  } catch (error) {
    if (error.status !== 401) showToast(error.message);
  } finally {
    els.personaSaveButton.disabled = false;
  }
}

/* Voice */

function nativeSpeechPlugin() {
  if (!window.Capacitor?.isNativePlatform?.()) return null;
  return window.Capacitor.Plugins?.SpeechRecognition || null;
}

function setVoiceListening(listening) {
  state.voiceListening = listening;
  els.micButton.classList.toggle("is-listening", listening);
  updateComposerState();
}

function applyVoiceTranscript(transcript) {
  const text = String(transcript || "").trim();
  if (!text) return;
  els.chatInput.value = text;
  updateComposerState();
}

async function prepareNativeVoice(plugin) {
  if (state.nativeVoicePlugin) return true;

  try {
    const availability = await plugin.available();
    if (!availability?.available) {
      showToast("这台设备没有可用的语音识别服务，可以先用文字记录");
      return false;
    }

    let permission = await plugin.checkPermissions();
    let permissionState =
      permission?.speechRecognition || permission?.speechRecognitionPermission;
    if (permissionState !== "granted") {
      permission = await plugin.requestPermissions();
      permissionState =
        permission?.speechRecognition || permission?.speechRecognitionPermission;
    }
    if (permissionState !== "granted") {
      showToast("需要麦克风权限才能使用语音输入");
      return false;
    }

    const partialHandle = await plugin.addListener("partialResults", (data) => {
      const matches = Array.isArray(data?.matches) ? data.matches : [];
      applyVoiceTranscript(matches[0]);
    });
    const stateHandle = await plugin.addListener("listeningState", (data) => {
      if (data?.status === "stopped") setVoiceListening(false);
    });

    state.nativeVoiceListeners = [partialHandle, stateHandle];
    state.nativeVoicePlugin = plugin;
    return true;
  } catch {
    showToast("语音输入暂时不可用，可以先用文字记录");
    return false;
  }
}

async function toggleNativeVoice(plugin) {
  if (state.voiceListening) {
    try {
      await plugin.stop();
    } catch {
      // The listeningState listener will still restore the composer.
    }
    setVoiceListening(false);
    return;
  }

  if (!(await prepareNativeVoice(plugin))) return;
  setVoiceListening(true);
  showToast("正在听，请直接说话");
  try {
    const result = await plugin.start({
      language: "zh-CN",
      maxResults: 1,
      prompt: "",
      partialResults: true,
      popup: false,
    });
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    applyVoiceTranscript(matches[0]);
  } catch {
    showToast("语音输入没有完成，可以改用键盘输入");
  } finally {
    setVoiceListening(false);
  }
}

function setupVoiceRecognition() {
  if (state.voiceRecognition || state.voiceListening) return state.voiceRecognition;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return null;

  const recognition = new Recognition();
  recognition.lang = "zh-CN";
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onstart = () => {
    setVoiceListening(true);
    showToast("正在听，请直接说话");
  };
  recognition.onresult = (event) => {
    let transcript = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      transcript += event.results[index][0].transcript;
    }
    applyVoiceTranscript(transcript);
  };
  recognition.onerror = (event) => {
    if (event.error !== "aborted" && event.error !== "no-speech") {
      showToast("语音输入没有完成，可以改用键盘输入");
    }
  };
  recognition.onend = () => {
    setVoiceListening(false);
  };

  state.voiceRecognition = recognition;
  return recognition;
}

async function toggleVoiceInput() {
  toggleAttachmentPanel(false);
  const plugin = nativeSpeechPlugin();
  if (plugin) {
    await toggleNativeVoice(plugin);
    return;
  }

  const recognition = setupVoiceRecognition();
  if (!recognition) {
    showToast("当前设备暂不支持语音输入，可以先用文字记录");
    return;
  }
  if (state.voiceListening) {
    recognition.stop();
    return;
  }
  try {
    recognition.start();
  } catch {
    showToast("语音输入暂时不可用");
  }
}

/* Keyboard layout */

function setKeyboardMode(active) {
  if (state.keyboardMode === active) return;
  state.keyboardMode = active;
  els.appShell.classList.toggle("keyboard-mode", active);
  if (active) {
    requestAnimationFrame(() => {
      els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
    });
  }
}

function isTextEntryFocused() {
  const element = document.activeElement;
  if (!element) return false;
  if (element.matches?.("textarea")) return true;
  return Boolean(
    element.matches?.(
      'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"])'
    )
  );
}

function viewportKeyboardVisible() {
  const viewport = window.visualViewport;
  if (!viewport) return false;
  const threshold = Math.max(110, window.innerHeight * 0.12);
  return viewport.height < window.innerHeight - threshold;
}

function syncKeyboardModeFromViewport() {
  const keyboardVisible = state.nativeKeyboardVisible ?? viewportKeyboardVisible();
  if (!keyboardVisible && state.keyboardWasVisible && isTextEntryFocused()) {
    document.activeElement.blur();
  }
  state.keyboardWasVisible = keyboardVisible;
  setKeyboardMode(keyboardVisible || isTextEntryFocused());
}

/* Events */

function bindEvents() {
  document.querySelectorAll("[data-toggle-password]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.querySelector(`#${button.dataset.togglePassword}`);
      if (!input) return;
      input.type = input.type === "password" ? "text" : "password";
    });
  });

  els.authTabs.forEach((tab) => {
    tab.addEventListener("click", () => switchAuthMode(tab.dataset.authTab));
  });

  els.loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    els.loginError.textContent = "";
    setButtonBusy(els.loginButton, true, "正在登录…");
    try {
      const data = await request("/auth/login", {
        method: "POST",
        auth: false,
        body: JSON.stringify({
          email: els.loginEmail.value.trim(),
          password: els.loginPassword.value,
        }),
      });
      completeAuth(data, `欢迎回来，${data.user.nickname}`);
    } catch (error) {
      els.loginError.textContent = error.message;
    } finally {
      setButtonBusy(els.loginButton, false);
    }
  });

  els.registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    els.registerError.textContent = "";
    setButtonBusy(els.registerButton, true, "正在创建…");
    try {
      const data = await request("/auth/register", {
        method: "POST",
        auth: false,
        body: JSON.stringify({
          nickname: els.registerNickname.value.trim(),
          email: els.registerEmail.value.trim(),
          password: els.registerPassword.value,
        }),
      });
      completeAuth(data, "第一页已经为你留好啦");
    } catch (error) {
      els.registerError.textContent = error.message;
    } finally {
      setButtonBusy(els.registerButton, false);
    }
  });

  els.navItems.forEach((item) => {
    item.addEventListener("click", () => {
      if (item.dataset.nav === state.currentPage) return;
      switchPage(item.dataset.nav);
    });
  });

  els.chatInput.addEventListener("input", updateComposerState);
  els.chatInput.addEventListener("focus", () => toggleAttachmentPanel(false));
  document.addEventListener("focusin", (event) => {
    if (
      event.target.matches?.(
        'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea'
      )
    ) {
      setKeyboardMode(true);
    }
  });
  document.addEventListener("focusout", () => {
    setTimeout(syncKeyboardModeFromViewport, 160);
  });
  els.chatForm.addEventListener("submit", sendChat);
  document.addEventListener("pointerdown", (event) => {
    if (
      !els.attachmentPanel.hidden &&
      !event.target.closest("#attachmentPanel, #plusButton")
    ) {
      toggleAttachmentPanel(false);
    }
  });
  els.micButton.addEventListener("click", toggleVoiceInput);
  els.plusButton.addEventListener("click", () => toggleAttachmentPanel());
  els.historyButton.addEventListener("click", openHistory);
  els.quickOrganizeButton.addEventListener("click", () =>
    openOrganizer(state.time?.logical_date)
  );
  els.quickWriteButton.addEventListener("click", () =>
    openEditor(state.time?.logical_date)
  );
  els.albumButton.addEventListener("click", () => els.albumInput.click());
  els.fileButton.addEventListener("click", () => els.fileInput.click());
  els.albumInput.addEventListener("change", async () => {
    await addDraftAttachments(els.albumInput.files, "image");
    els.albumInput.value = "";
  });
  els.fileInput.addEventListener("change", async () => {
    await addDraftAttachments(els.fileInput.files, "file");
    els.fileInput.value = "";
  });
  els.attachmentDrafts.addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove-attachment]");
    if (!remove) return;
    state.draftAttachments = state.draftAttachments.filter(
      (attachment) => attachment.local_id !== remove.dataset.removeAttachment
    );
    renderAttachmentDrafts();
    updateComposerState();
  });

  els.chatFeed.addEventListener("click", (event) => {
    const summary = event.target.closest("[data-open-diary]");
    if (summary) openDiaryDetail(summary.dataset.openDiary);
    const retry = event.target.closest("[data-retry-chat]");
    if (retry) loadChat();
    toggleAttachmentPanel(false);
  });

  els.calendarPrev.addEventListener("click", () => moveCalendarMonth(-1));
  els.calendarNext.addEventListener("click", () => moveCalendarMonth(1));
  els.calendarReset.addEventListener("click", goToTodayCalendar);

  els.diarySearchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(state.search.timer);
    const query = els.diarySearchInput.value.trim();
    updateDiarySearchClear();
    if (!query) {
      clearDiarySearch();
      return;
    }
    state.search.query = query;
    state.search.results = [];
    state.search.error = "";
    state.search.loading = true;
    const requestId = ++state.search.requestId;
    renderSearchState();
    performDiarySearch(query, requestId);
  });
  els.diarySearchInput.addEventListener("input", scheduleDiarySearch);
  els.diarySearchClear.addEventListener("click", () => {
    clearDiarySearch();
    els.diarySearchInput.focus();
  });

  els.calendarGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-calendar-day]");
    if (button && !button.disabled) selectCalendarDay(button.dataset.calendarDay);
  });

  els.selectedDay.addEventListener("click", (event) => {
    const entry = event.target.closest("[data-entry-id]");
    if (entry) {
      openDiaryDetail(entry.dataset.entryDate, Number(entry.dataset.entryId));
    } else if (event.target.closest("[data-retry-search]") && state.search.query) {
      performDiarySearch(state.search.query, ++state.search.requestId);
    }
  });

  els.profileContent.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry-profile]")) loadProfile(true);
    if (event.target.closest("[data-open-persona]")) openPersonaEditor();
    if (event.target.closest("[data-android-update]")) checkAndroidUpdate(true);
  });

  els.sheetBackdrop.addEventListener("click", () => closeAllSheets());
  document.querySelectorAll("[data-close-sheet]").forEach((button) => {
    button.addEventListener("click", () => closeAllSheets());
  });

  els.historyBody.addEventListener("click", (event) => {
    const item = event.target.closest("[data-history-date]");
    if (item) openTranscript(item.dataset.historyDate);
  });

  els.transcriptBody.addEventListener("click", (event) => {
    const diaryButton = event.target.closest("[data-transcript-diary]");
    if (diaryButton) {
      openDiaryDetail(diaryButton.dataset.transcriptDiary);
      return;
    }
    const generateButton = event.target.closest("[data-transcript-generate]");
    if (generateButton) {
      generateDiary(generateButton.dataset.transcriptGenerate);
      return;
    }
    const writeButton = event.target.closest("[data-write-day]");
    if (writeButton) {
      closeAllSheets(true);
      openEditor(writeButton.dataset.writeDay);
    }
  });

  els.diaryDetailBack.addEventListener("click", requestCloseDiaryDetail);

  els.diaryDetailBody.addEventListener("click", (event) => {
    const entry = event.target.closest("[data-entry-id]");
    if (entry) openDiaryDetail(entry.dataset.entryDate, Number(entry.dataset.entryId));
    if (event.target.closest("[data-retry-day]")) {
      const route = history.state?.yiyeDiary;
      if (route) openDiaryDetail(route.date, route.entryId, { restore: true });
    }
  });

  els.diaryDetailFooter.addEventListener("click", (event) => {
    const diary = state.detail.diary;
    const write = event.target.closest("[data-write-day]");
    if (write) openEditor(write.dataset.writeDay);
    const generate = event.target.closest("[data-generate-day]");
    if (generate) generateDiary(generate.dataset.generateDay);
    if (diary && event.target.closest("[data-edit-diary]")) openEditor(diary.date, diary);
    if (diary && event.target.closest("[data-delete-diary]")) deleteDiary(diary);
  });

  els.writerBack.addEventListener("click", () => requestCloseSubpage("writer"));
  els.organizerBack.addEventListener("click", () =>
    requestCloseSubpage("organizer")
  );
  els.organizerStart.addEventListener("click", () =>
    generateDiary(state.organizer.date)
  );
  els.organizerWrite.addEventListener("click", () => {
    if (state.organizer.date) openEditor(state.organizer.date);
  });

  els.moodOptions.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mood]");
    if (!button) return;
    state.editorMood = button.dataset.mood;
    els.moodOptions.querySelectorAll("[data-mood]").forEach((item) => {
      item.classList.toggle("is-selected", item === button);
    });
  });

  els.editorForm.addEventListener("submit", saveEditor);
  els.editorSaveTop.addEventListener("click", () => els.editorForm.requestSubmit());

  els.personaPresets.addEventListener("click", (event) => {
    const button = event.target.closest("[data-persona-preset]");
    if (button) selectPersonaPreset(button.dataset.personaPreset);
  });
  [els.personaHumor, els.personaCuriosity, els.personaDirectness].forEach(
    (input) => input.addEventListener("input", updatePersonaRangeOutputs)
  );
  els.personaForm.addEventListener("submit", savePersona);

  els.confirmCancel.addEventListener("click", closeConfirm);
  els.confirmAccept.addEventListener("click", async () => {
    const action = state.confirmAction;
    closeConfirm();
    if (action) await action();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      handleAppBack();
    }
  });

  window.addEventListener("popstate", () => {
    const historyRoute = history.state || {};
    const subpageRoute = historyRoute.yiyeSubpage;
    if (subpageRoute) {
      closeDiaryDetail(true);
      activateSubpage(subpageRoute);
      return;
    }

    const route = historyRoute.yiyeDiary;
    closeSubpageVisual();
    if (route && state.token && state.time) {
      openDiaryDetail(route.date, route.entryId, { restore: true });
    } else {
      closeDiaryDetail(true);
    }
  });

  const syncKeyboardLayout = () => syncKeyboardModeFromViewport();
  window.addEventListener("yiye-keyboard", (event) => {
    state.nativeKeyboardVisible = Boolean(event.visible);
    syncKeyboardLayout();
  });
  window.addEventListener("resize", syncKeyboardLayout);
  window.visualViewport?.addEventListener("resize", syncKeyboardLayout);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.token) {
      syncKeyboardLayout();
      checkDayChange(false);
      checkAndroidUpdate(false, { force: true, autoInstall: true });
      if (state.currentPage === "chat" && !state.isSending) {
        loadChat({ silent: true });
      }
    }
  });

  window.addEventListener("focus", () => {
    if (state.token) checkDayChange(false);
  });
}

async function init() {
  bindEvents();
  bindNativeBackNavigation();
  updateComposerState();

  if (window.Capacitor?.isNativePlatform?.()) {
    document.documentElement.classList.add("native-app");
  }

  if (state.token) {
    try {
      const me = await request("/me");
      state.user = me.user;
      state.persona = normalisePersonaClient(me.persona);
      localStorage.setItem(USER_KEY, JSON.stringify(me.user));
      await loadServerTime();
      els.authScreen.hidden = true;
      els.appShell.hidden = false;
      await switchPage("chat", { forceLoad: true });
      scheduleRolloverCheck();
      checkAndroidUpdate(false, { force: true, autoInstall: true });
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
      forceSignOut(error.status === 401 ? "登录状态已失效" : "");
    }
  } else {
    showAuthScreen();
  }

  setTimeout(hideBootScreen, 280);
  setInterval(() => {
    if (state.token && !document.hidden) checkDayChange(false);
  }, 60000);
}

init().catch((error) => {
  console.error(error);
  hideBootScreen();
  showAuthScreen();
  showToast("一页暂时没有打开，请稍后再试");
});
