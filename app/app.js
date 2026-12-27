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
  note: "温柔、清醒，会接住情绪，也能一起想办法",
  directness: 50,
};
const PERSONA_LABELS = {
  warm: "温柔陪伴",
  clear: "清醒知心",
  light: "轻快朋友",
  quiet: "沉静诗人",
  classical: "温柔古风",
  sharp: "毒舌损友",
  steady: "靠谱前辈",
  sunny: "元气搭子",
  catlike: "猫系搭子",
  maker: "脑洞搭子",
  radio: "深夜电台",
  custom: "自定义",
};
const PERSONA_NOTE_LIMIT = 4000;
const MOOD_CLASSES = {
  开心: "mood-joy",
  平静: "mood-calm",
  疲惫: "mood-tired",
  温暖: "mood-warm",
  低落: "mood-low",
  专注: "mood-focus",
  松弛: "mood-relaxed",
};
const AI_PROVIDER_FALLBACKS = [
  {
    id: "deepseek",
    label: "DeepSeek",
    base_url: "https://api.deepseek.com/v1",
    chat_model: "deepseek-chat",
    summary_model: "deepseek-chat",
  },
  {
    id: "openai",
    label: "OpenAI",
    base_url: "https://api.openai.com/v1",
    chat_model: "gpt-4.1-mini",
    summary_model: "gpt-4.1-mini",
  },
  {
    id: "qwen",
    label: "通义千问",
    base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    chat_model: "qwen-plus",
    summary_model: "qwen-plus",
  },
  {
    id: "moonshot",
    label: "Moonshot",
    base_url: "https://api.moonshot.cn/v1",
    chat_model: "moonshot-v1-8k",
    summary_model: "moonshot-v1-8k",
  },
  {
    id: "custom",
    label: "自定义兼容接口",
    base_url: "",
    chat_model: "",
    summary_model: "",
  },
];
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
  isSearchingWeb: false,
  isGenerating: false,
  calendar: {
    year: null,
    month: null,
    events: new Map(),
  },
  diaryStats: null,
  diaryStatsLoading: false,
  selectedDate: null,
  weeklyReview: { requestId: 0, loading: false },
  search: {
    query: "",
    startDate: "",
    endDate: "",
    results: [],
    nextOffset: null,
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
  aiConfig: {
    providers: [],
    status: null,
    loading: false,
  },
  activeSheet: null,
  confirmAction: null,
  editorDate: null,
  editorDiary: null,
  editorMood: "平静",
  editorBaseline: null,
  subpage: null,
  organizer: {
    date: null,
    messages: [],
    hasAiDiary: false,
    requestId: 0,
  },
  voiceRecognition: null,
  voiceDraft: null,
  voiceListening: false,
  recording: null,
  nativeVoicePlugin: null,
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
  webSearchToggle: document.querySelector("#webSearchToggle"),
  webSearchHint: document.querySelector("#webSearchHint"),
  voiceHint: document.querySelector("#voiceHint"),
  chatInput: document.querySelector("#chatInput"),
  chatDraftStatus: document.querySelector("#chatDraftStatus"),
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
  openDiarySearch: document.querySelector("#openDiarySearch"),
  diaryExportPage: document.querySelector("#diaryExportPage"),
  diaryExportStatus: document.querySelector("#diaryExportStatus"),
  diarySearchForm: document.querySelector("#diarySearchForm"),
  weeklyReviewPage: document.querySelector("#weeklyReviewPage"),
  weeklyReviewForm: document.querySelector("#weeklyReviewForm"),
  weeklyReviewDate: document.querySelector("#weeklyReviewDate"),
  weeklyReviewRange: document.querySelector("#weeklyReviewRange"),
  weeklyReviewResults: document.querySelector("#weeklyReviewResults"),
  weeklyReviewGenerate: document.querySelector("#weeklyReviewGenerate"),
  diarySearchInput: document.querySelector("#diarySearchInput"),
  diarySearchClear: document.querySelector("#diarySearchClear"),
  diarySearchStart: document.querySelector("#diarySearchStart"),
  diarySearchEnd: document.querySelector("#diarySearchEnd"),
  diarySearchClearDates: document.querySelector("#diarySearchClearDates"),
  diarySearchPage: document.querySelector("#diarySearchPage"),
  diarySearchResults: document.querySelector("#diarySearchResults"),
  diarySearchBack: document.querySelector("#diarySearchBack"),
  diaryStats: document.querySelector("#diaryStats"),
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
  writerDraftStatus: document.querySelector("#writerDraftStatus"),
  editorSaveTop: document.querySelector("#editorSaveTop"),
  moodOptions: document.querySelector("#moodOptions"),
  personaSheet: document.querySelector("#personaSheet"),
  personaForm: document.querySelector("#personaForm"),
  personaName: document.querySelector("#personaName"),
  personaNote: document.querySelector("#personaNote"),
  personaNoteLabel: document.querySelector("#personaNoteLabel"),
  personaNoteCount: document.querySelector("#personaNoteCount"),
  personaNoteHelp: document.querySelector("#personaNoteHelp"),
  personaPresets: document.querySelector("#personaPresets"),
  personaDirectness: document.querySelector("#personaDirectness"),
  personaSaveButton: document.querySelector("#personaSaveButton"),
  aiSheet: document.querySelector("#aiSheet"),
  aiForm: document.querySelector("#aiForm"),
  aiProvider: document.querySelector("#aiProvider"),
  aiApiKey: document.querySelector("#aiApiKey"),
  aiKeyHint: document.querySelector("#aiKeyHint"),
  aiKeyToggle: document.querySelector("#aiKeyToggle"),
  aiBaseUrl: document.querySelector("#aiBaseUrl"),
  aiChatModel: document.querySelector("#aiChatModel"),
  aiSummaryModel: document.querySelector("#aiSummaryModel"),
  aiSaveButton: document.querySelector("#aiSaveButton"),
  aiTestButton: document.querySelector("#aiTestButton"),
  aiResetButton: document.querySelector("#aiResetButton"),
  aiTestResult: document.querySelector("#aiTestResult"),
  aiConnectionStatus: document.querySelector("#aiConnectionStatus"),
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
  memorySheet: document.querySelector("#memorySheet"),
  memoryBookBody: document.querySelector("#memoryBookBody"),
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

function draftKey(slot) {
  return state.token && state.user?.id != null
    ? JSON.stringify(["yiye-draft", API_BASE, state.user.id, slot])
    : "";
}

function readStoredDraft(key) {
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeDraft(key, value, status) {
  if (!key) return;
  let message = value ? "草稿已保存到此设备" : "";
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    message = "设备存储不可用，草稿暂未保存";
  }
  if (status && status.textContent !== message) status.textContent = message;
}

function clearSubmittedDraft(key, stored, status) {
  if (stored !== null && readStoredDraft(key) === stored) {
    writeDraft(key, null, status);
  } else if (status) {
    status.textContent = "";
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
    note: String(source.note || "").trim().slice(0, PERSONA_NOTE_LIMIT),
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
  els.diaryTodayLabel.dateTime = state.time.logical_date;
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
    signal,
    responseType = "json",
  } = options;

  const controller = new AbortController();
  const requestHeaders = { ...headers };
  if (body instanceof Blob) {
    requestHeaders["Content-Type"] = body.type;
  } else if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders["Content-Type"] = "application/json";
  }
  if (auth && state.token) {
    requestHeaders.Authorization = `Bearer ${state.token}`;
  }

  let response;
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeout);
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
    signal?.removeEventListener("abort", abort);
  }

  if (response.ok && responseType === "blob") return response.blob();
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && auth) {
    if (requestHeaders.Authorization === `Bearer ${state.token}`) {
      forceSignOut("登录状态已失效，请重新登录");
    }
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
  cancelCloudVoice();
  const wasListening = state.voiceDraft !== null;
  state.voiceDraft = null;
  state.voiceRecognition?.abort();
  state.voiceRecognition = null;
  if (wasListening) state.nativeVoicePlugin?.stop().catch(() => {});
  state.voiceListening = false;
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
  setWebSearch(false);
  state.calendar = { year: null, month: null, events: new Map() };
  state.diaryStats = null;
  state.diaryStatsLoading = false;
  state.selectedDate = null;
  clearDiarySearch();
  els.weeklyReviewDate.value = "";
  resetWeeklyReview();
  state.profile = null;
  state.aiConfig = { providers: [], status: null, loading: false };
  state.draftAttachments = [];
  state.attachmentsPreparing = false;
  state.isSending = false;
  state.isSearchingWeb = false;
  els.chatInput.value = "";
  els.chatDraftStatus.textContent = "";
  state.editorDate = null;
  state.editorDiary = null;
  state.editorBaseline = null;
  state.editorMood = "平静";
  els.editorForm.reset();
  els.writerDraftStatus.textContent = "";
  setEditorSaving(false);
  hideBusy();
  state.organizer = {
    date: null,
    messages: [],
    hasAiDiary: false,
    requestId: state.organizer.requestId + 1,
  };
  renderAttachmentDrafts();
  updateComposerState();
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
  restoreChatDraft();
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
    cancelCloudVoice();
    els.chatInput.blur();
    setKeyboardMode(false);
  }
  state.currentPage = page;
  els.pages.forEach((section) => {
    section.classList.toggle("is-active", section.dataset.page === page);
  });
  els.navItems.forEach((item) => {
    const active = item.dataset.nav === page;
    item.classList.toggle("is-active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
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

function persistChatDraft() {
  const text = els.chatInput.value;
  const attachments = state.draftAttachments;
  writeDraft(
    draftKey("chat"),
    text || attachments.length ? { text, attachments } : null,
    els.chatDraftStatus
  );
}

function restoreChatDraft() {
  const draft = safeJson(readStoredDraft(draftKey("chat")));
  els.chatInput.value = typeof draft?.text === "string" ? draft.text.slice(0, els.chatInput.maxLength) : "";
  state.draftAttachments = Array.isArray(draft?.attachments)
    ? draft.attachments.filter((item) => typeof item?.local_id === "string" &&
        typeof item.name === "string" && ["file", "image"].includes(item.kind)).slice(0, 3)
    : [];
  els.chatDraftStatus.textContent = els.chatInput.value || state.draftAttachments.length
    ? "已恢复本机草稿"
    : "";
  renderAttachmentDrafts();
  updateComposerState();
}

function setWebSearch(enabled) {
  els.webSearchToggle.setAttribute("aria-pressed", String(enabled));
  els.webSearchToggle.title = enabled ? "联网搜索已开启，仅用于本条" : "联网搜索";
  els.webSearchHint.textContent = enabled ? "已开启，仅本条文字用于 DeepSeek 搜索" : "";
}

function updateComposerState() {
  const hasText = els.chatInput.value.trim().length > 0;
  const hasAttachments = state.draftAttachments.length > 0;
  const hasContent = hasText || hasAttachments;
  els.composer.classList.toggle("has-text", hasText);
  els.composer.classList.toggle("has-content", hasContent);
  els.webSearchToggle.disabled = state.isSending;
  els.chatInput.readOnly = state.isSending || !!state.voiceDraft;
  els.plusButton.disabled = state.isSending;
  els.attachmentDrafts.inert = state.isSending;
  const phase = state.recording?.phase;
  const listening = state.voiceListening || phase === "recording";
  const voiceLabel =
    phase === "starting" ? "正在打开麦克风" :
    phase === "transcribing" ? "正在转写语音" :
    listening ? "停止录音" : "语音输入";
  els.micButton.disabled = state.isSending || phase === "starting" || phase === "transcribing";
  els.micButton.classList.toggle("is-listening", listening);
  els.micButton.classList.toggle("is-transcribing", phase === "transcribing");
  els.micButton.setAttribute("aria-pressed", String(listening));
  els.micButton.setAttribute("aria-label", voiceLabel);
  els.micButton.title = voiceLabel;
  els.voiceHint.textContent = phase ? voiceLabel : "";
  els.sendButton.disabled =
    state.isSending || state.attachmentsPreparing || !!phase || !!state.voiceDraft || !hasContent;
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

function expandLongAssistantParagraph(text) {
  if (text.length <= 80) return [text];
  const sentences = text
    .match(/[^。！？!?…\n]+[。！？!?…]*/g)
    ?.map((part) => part.trim())
    .filter(Boolean);
  if (!sentences || sentences.length <= 1) return [text];

  const chunks = [];
  let current = "";
  sentences.forEach((sentence) => {
    if (current && current.length + sentence.length > 80) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  });
  if (current.trim()) chunks.push(current.trim());
  return chunks.length > 1 ? chunks : [text];
}

function splitAssistantMessage(content) {
  const text = String(content || "").trim();
  if (!text) return [];
  const paragraphs = text
    .split(/\n\s*\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (paragraphs.length > 1) {
    const expanded = [];
    paragraphs.forEach((paragraph) => {
      expanded.push(...expandLongAssistantParagraph(paragraph));
    });
    return expanded;
  }
  const lines = text
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (lines.length > 1 && lines.every((line) => line.length <= 80)) {
    return lines;
  }
  return expandLongAssistantParagraph(text);
}

function messageRowHtml(message) {
  const role = message.role === "assistant" ? "assistant" : "user";
  const content = escapeHtml(message.content || "");
  const time = formatMessageTime(message.created_at);
  const attachments = messageAttachmentsHtml(message.attachments);
  if (role === "assistant") {
    const segments = splitAssistantMessage(message.content);
    const bubbles = (segments.length ? segments : [message.content || ""])
      .map(
        (segment) =>
          `<div class="bubble bubble-ai"><p>${escapeHtml(segment)}</p></div>`
      )
      .join("");
    return `
      <div class="message-row assistant">
        <span class="ai-mark">
          <svg class="icon" aria-hidden="true"><use href="#i-leaf"></use></svg>
        </span>
        <div class="message-stack">
          <div class="message-bubbles">${bubbles}</div>
          ${webSourcesHtml(message.web_sources)}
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

function webSourcesHtml(sources) {
  if (!Array.isArray(sources) || !sources.length) return "";
  const links = sources.map((source, index) => {
    if (!/^https?:\/\//.test(source?.url || "")) return "";
    const published = String(source.published_at || "").slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(published) ? ` · ${published}` : "";
    return `<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">[${index + 1}] ${escapeHtml(source.title)}</a>${date}</li>`;
  }).join("");
  return links ? `<details class="web-sources"><summary>搜索来源</summary><ul>${links}</ul></details>` : "";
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
        ${state.isSearchingWeb ? '<span class="message-time" role="status">正在联网查询并生成回复…</span>' : ""}
      </div>
    </div>
  `;
}

function diarySummaryHtml(diary) {
  if (!diary) return "";
  const emotions = Array.isArray(diary.emotion_keywords)
    ? diary.emotion_keywords.filter(Boolean).slice(0, 2)
    : [];
  const meta = [diary.mood, ...emotions].filter(Boolean).join(" · ");
  return `
    <button class="chat-summary-card" type="button" data-open-diary="${escapeHtml(diary.date)}">
      <span class="summary-seal">
        <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
      </span>
      <span class="summary-copy">
        <strong>查看当天日记</strong>
        <span>${escapeHtml(diary.title)}${meta ? ` · ${escapeHtml(meta)}` : ""}</span>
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
  const token = state.token;
  if (!options.silent) {
    els.chatFeed.innerHTML = '<div class="feed-loading"><span></span>正在打开今天这一页…</div>';
  }
  try {
    const data = await request("/chat");
    if (state.token !== token) return;
    state.chat = {
      date: data.date,
      messages: data.messages || [],
      diary: data.diary || null,
      webSearchAvailable: data.web_search_available === true,
      voiceInputAvailable: data.voice_input_available === true,
    };
    if (!state.chat.webSearchAvailable) setWebSearch(false);
    if (state.time) {
      state.time.logical_date = data.date;
    }
    renderChat({ scroll: !options.silent });
  } catch (error) {
    if (state.token === token && error.status !== 401) {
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
  const token = state.token;
  if (!token || !files.length || state.isSending || state.attachmentsPreparing) return;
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
      if (state.token !== token) break;
      if (attachment) {
        state.draftAttachments.push(attachment);
        persistChatDraft();
      }
      renderAttachmentDrafts();
      updateComposerState();
    }
  } finally {
    if (state.token === token) {
      state.attachmentsPreparing = false;
      renderAttachmentDrafts();
      updateComposerState();
      toggleAttachmentPanel(false);
    }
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
  const token = state.token;
  const text = els.chatInput.value.trim();
  const pendingAttachments = state.draftAttachments.map((attachment) => ({
    kind: attachment.kind,
    name: attachment.name,
    mime_type: attachment.mime_type,
    size_bytes: attachment.size_bytes,
    preview_data: attachment.preview_data || null,
    text_excerpt: attachment.text_excerpt || null,
  }));
  if (!token || (!text && !pendingAttachments.length) || state.isSending ||
      state.attachmentsPreparing || state.recording || state.voiceDraft) {
    return;
  }
  const webSearch = els.webSearchToggle.getAttribute("aria-pressed") === "true";
  if (webSearch && !text) {
    showToast("联网搜索需要输入文字");
    return;
  }

  state.isSending = true;
  state.isSearchingWeb = webSearch;
  setWebSearch(false);
  const key = draftKey("chat");
  persistChatDraft();
  const stored = readStoredDraft(key);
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
        web_search: webSearch,
      }),
      timeout: 120000,
    });

    const sameSession = state.token === token;
    clearSubmittedDraft(key, stored, sameSession ? els.chatDraftStatus : null);
    if (!sameSession) return;
    els.chatInput.value = "";
    state.draftAttachments = [];
    renderAttachmentDrafts();
    if (data.date !== previousDate) {
      if (state.time) state.time.logical_date = data.date;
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
    if (state.token === token && error.status !== 401) {
      showToast(error.message);
      state.chat.messages = state.chat.messages.filter((message) => message.id !== optimisticId);
      await loadChat({ silent: true });
    }
  } finally {
    if (state.token === token) {
      state.isSending = false;
      state.isSearchingWeb = false;
      updateComposerState();
      renderChat();
    }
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
  const daysInMonth = new Date(year, month, 0, 12).getDate();
  const cellCount = Math.ceil((leading + daysInMonth) / 7) * 7;
  const gridStart = new Date(year, month - 1, 1 - leading, 12);
  const todayKey = state.time?.logical_date;
  const cells = [];

  for (let index = 0; index < cellCount; index += 1) {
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
        ${isToday ? 'aria-current="date"' : ""}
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
  await loadDiaryStats(options.refresh);
}

async function loadDiaryStats(force = false) {
  if (state.diaryStats && !force) {
    renderDiaryStats();
    return;
  }
  if (state.diaryStatsLoading) return;
  state.diaryStatsLoading = true;
  if (els.diaryStats) {
    els.diaryStats.innerHTML =
      '<div class="diary-stats-loading"><span></span>正在整理这些天的痕迹…</div>';
  }
  try {
    state.diaryStats = await request("/diaries/stats");
    renderDiaryStats();
  } catch (error) {
    if (error.status !== 401 && els.diaryStats) {
      els.diaryStats.innerHTML = `
        <div class="diary-stats-error">
          <span>统计暂时没有整理出来</span>
          <button class="small-button" type="button" data-retry-diary-stats>再试一次</button>
        </div>
      `;
    }
  } finally {
    state.diaryStatsLoading = false;
  }
}

function renderDiaryStats() {
  if (!els.diaryStats || !state.diaryStats) return;
  const stats = state.diaryStats;
  const monthMoods = Array.isArray(stats.month_moods) ? stats.month_moods : [];
  const topEmotions = Array.isArray(stats.top_emotions) ? stats.top_emotions : [];
  const topTags = Array.isArray(stats.top_tags) ? stats.top_tags : [];
  const recentMonths = Array.isArray(stats.recent_months) ? stats.recent_months : [];
  const moodTotal = monthMoods.reduce((total, item) => total + Number(item.count || 0), 0);
  const dominantMood = monthMoods[0]?.mood || "还没有";
  const monthLabel = String(stats.month || "").replace("-", ".");
  const maxMonthCount = Math.max(1, ...recentMonths.map((item) => Number(item.count || 0)));
  const moodSegments = monthMoods
    .map((item) => {
      const width = moodTotal ? (Number(item.count || 0) / moodTotal) * 100 : 0;
      return `<i class="${moodClass(item.mood)}" style="width:${width}%"></i>`;
    })
    .join("");
  const moodLegend = monthMoods
    .slice(0, 3)
    .map(
      (item) =>
        `<span><i class="${moodClass(item.mood)}"></i>${escapeHtml(item.mood)} ${formatNumber(item.count)}</span>`
    )
    .join("");
  const topicWords = [
    ...topEmotions.map((item) => ({ word: item.word, count: item.count })),
    ...topTags.map((item) => ({ word: item.tag, count: item.count })),
  ]
    .slice(0, 6)
    .map((item) => `<span>${escapeHtml(item.word)}</span>`)
    .join("");

  els.diaryStats.innerHTML = `
    <div class="diary-stats-heading">
      <div>
        <h2>日记里的这些天</h2>
      </div>
      <span>${monthLabel || "本月"}</span>
    </div>
    <div class="diary-stat-grid">
      <article class="diary-stat-card diary-stat-card--book">
        <span class="diary-stat-icon"><svg class="icon" aria-hidden="true"><use href="#i-book"></use></svg></span>
        <div>
          <strong>${formatNumber(stats.total || 0)}</strong>
          <small>全部日记</small>
        </div>
        <em>本月 +${formatNumber(stats.this_month || 0)}</em>
      </article>
      <article class="diary-stat-card diary-stat-card--flame">
        <span class="diary-stat-icon"><svg class="icon" aria-hidden="true"><use href="#i-flame"></use></svg></span>
        <div>
          <strong>${formatNumber(stats.current_streak || 0)}</strong>
          <small>连续记录</small>
        </div>
        <em>最长 ${formatNumber(stats.longest_streak || 0)} 天</em>
      </article>
      <article class="diary-stat-card diary-stat-card--feather">
        <span class="diary-stat-icon"><svg class="icon" aria-hidden="true"><use href="#i-feather"></use></svg></span>
        <div>
          <strong>${formatCompact(stats.total_chars || 0)}</strong>
          <small>累计字数</small>
        </div>
        <em>${formatNumber(stats.active_days || 0)} 个记录日</em>
      </article>
      <article class="diary-stat-card diary-stat-card--mood">
        <span class="diary-stat-icon"><svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg></span>
        <div>
          <strong>${escapeHtml(dominantMood)}</strong>
          <small>本月高频心情</small>
        </div>
        <em>${formatNumber(stats.ai_count || 0)} AI / ${formatNumber(stats.manual_count || 0)} 手写</em>
      </article>
    </div>
    <div class="diary-mood-summary">
      <div class="diary-mood-head">
        <span>本月心情分布</span>
        <small>${moodTotal ? `共 ${formatNumber(moodTotal)} 篇` : "还没有记录"}</small>
      </div>
      <div class="diary-mood-strip">${moodSegments || '<i class="is-empty"></i>'}</div>
      <div class="diary-mood-legend">${moodLegend || "<span>写下这一页后，这里会慢慢有颜色</span>"}</div>
    </div>
    <div class="diary-stats-lower">
      <div class="diary-month-trend">
        <div class="diary-mood-head"><span>近半年</span><small>篇数</small></div>
        <div class="diary-trend-bars">
          ${
            recentMonths.length
              ? recentMonths
                  .map(
                    (item) => `
                      <span title="${escapeHtml(item.month)}：${formatNumber(item.count || 0)} 篇">
                        <i style="height:${Math.max(8, (Number(item.count || 0) / maxMonthCount) * 100)}%"></i>
                        <small>${escapeHtml(String(item.month || "").slice(5))}</small>
                      </span>`
                  )
                  .join("")
              : "<small>还没有趋势</small>"
          }
        </div>
      </div>
      <div class="diary-topic-cloud">
        <div class="diary-mood-head"><span>常出现的词</span><small>情绪与主题</small></div>
        <div>${topicWords || "<small>开始记录后会自动出现</small>"}</div>
      </div>
    </div>
  `;
}

function renderSearchIdle() {
  if (!els.diarySearchResults) return;
  els.diarySearchResults.innerHTML = `
    <div class="search-page-empty">
      <span class="search-page-mark">
        <svg class="icon" aria-hidden="true"><use href="#i-search"></use></svg>
      </span>
      <h2>查找手写与 AI 日记</h2>
      <p>输入关键词，或选日期查看那段时间的日记。</p>
      <div class="search-hints" aria-label="搜索示例">
        <button type="button" data-search-suggestion="开心">开心</button>
        <button type="button" data-search-suggestion="疲惫">疲惫</button>
        <button type="button" data-search-suggestion="同事">同事</button>
        <button type="button" data-search-suggestion="周末">周末</button>
      </div>
    </div>
  `;
}

function highlightSearchMatch(value, pattern) {
  if (!pattern) return escapeHtml(value);
  return String(value ?? "").split(pattern).map((part, index) =>
    index % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)
  ).join("");
}

function searchDateRangeLabel(start, end) {
  if (start && end) return start === end ? start : `${start} 至 ${end}`;
  if (start) return `${start} 起`;
  return end ? `截至 ${end}` : "";
}

function renderSearchState() {
  const { query, startDate, endDate, results, nextOffset, loading, error } = state.search;
  if (!els.diarySearchResults) return;
  if (!query && !startDate && !endDate) {
    renderSearchIdle();
    return;
  }

  const dateRange = searchDateRangeLabel(startDate, endDate);
  const literalQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = query ? new RegExp(`(${literalQuery})`, "giu") : null;
  const highlight = (value) => highlightSearchMatch(value, pattern);
  let content = `
    <div class="search-results-heading">
      <h2>${query ? `“${escapeHtml(query)}”` : "日期筛选结果"}</h2>
      <span>${loading && !results.length ? "正在搜索" : `${results.length} 篇日记`}</span>
    </div>
    ${dateRange ? `<p class="search-active-dates">日期范围 · ${escapeHtml(dateRange)}</p>` : ""}
  `;

  if (loading && !results.length) {
    content += '<div class="selected-loading"><span></span>正在搜索…</div>';
  } else if (error && !results.length) {
    content += `
      <div class="search-empty">
        <h3>搜索暂时没有完成</h3>
        <p>${escapeHtml(error)}</p>
        ${startDate && endDate && startDate > endDate ? "" : '<button class="small-button" type="button" data-retry-search>再试一次</button>'}
      </div>
    `;
  } else if (!results.length) {
    content += `
      <div class="search-empty">
        <h3>没有找到日记</h3>
        <p>${startDate || endDate ? "试试扩大日期范围或换个关键词。" : "试试更短的关键词。"}</p>
      </div>
    `;
  } else {
    content += `
      <div class="search-results">
        ${results
          .map(
            (item) => {
              const containsMatch = (value) => pattern && String(value ?? "").split(pattern).length > 1;
              const snippet = !containsMatch(item.snippet) && containsMatch(item.summary)
                ? item.summary
                : item.snippet || item.summary;
              const matchingTags = (item.tags || []).filter(containsMatch);
              return `
              <button class="search-result" type="button" data-entry-id="${Number(item.id)}" data-entry-date="${escapeHtml(item.date)}">
                <span class="search-result-top">
                  <time datetime="${escapeHtml(item.date)}">${escapeHtml(item.date)} · ${highlight(item.mood)}${
                    item.emotion_keywords?.length
                      ? ` · ${item.emotion_keywords.map(highlight).join(" · ")}`
                      : ""
                  }</time>
                  <span class="source-label">${item.source === "manual" ? "手写日记" : "AI 日记"}</span>
                </span>
                <h3>${highlight(item.title)}</h3>
                <p>${highlight(snippet)}</p>
                ${matchingTags.length ? `<p>标签 · ${matchingTags.map(highlight).join(" · ")}</p>` : ""}
              </button>
            `;
            }
          )
          .join("")}
      </div>
    `;
    if (nextOffset !== null) {
      content += `
        <div class="search-more">
          <button class="small-button" type="button" data-more-search ${loading ? "disabled" : ""}>
            ${loading ? "正在加载…" : error ? "重新加载更多" : "加载更多"}
          </button>
        </div>
      `;
    }
  }

  els.diarySearchResults.innerHTML = content;
}

async function performDiarySearch(requestId, offset = 0) {
  if (requestId !== state.search.requestId) return;
  const { query, startDate, endDate } = state.search;
  const params = new URLSearchParams({ limit: "30", offset: String(offset) });
  if (query) params.set("q", query);
  if (startDate) params.set("start_date", startDate);
  if (endDate) params.set("end_date", endDate);
  const scrollTop = els.diarySearchResults.scrollTop;
  state.search.loading = true;
  state.search.error = "";
  renderSearchState();
  if (offset) els.diarySearchResults.scrollTop = scrollTop;
  try {
    const data = await request(`/diaries/search?${params}`);
    if (requestId !== state.search.requestId) return;
    state.search.results = [...state.search.results, ...data.items];
    state.search.nextOffset = data.next_offset ?? null;
  } catch (error) {
    if (requestId !== state.search.requestId) return;
    if (error.status !== 401) state.search.error = error.message;
  } finally {
    if (requestId === state.search.requestId) {
      state.search.loading = false;
      renderSearchState();
      if (offset) els.diarySearchResults.scrollTop = scrollTop;
    }
  }
}

function scheduleDiarySearch(delay = 320) {
  clearTimeout(state.search.timer);
  const query = els.diarySearchInput.value.trim();
  const startDate = els.diarySearchStart.value;
  const endDate = els.diarySearchEnd.value;
  const error = startDate && endDate && startDate > endDate ? "开始日期不能晚于结束日期" : "";
  const loading = Boolean(query || startDate || endDate) && !error;
  const requestId = state.search.requestId + 1;
  state.search = { query, startDate, endDate, error, loading, requestId, results: [], nextOffset: null, timer: null };
  els.diarySearchClear.hidden = !query;
  els.diarySearchClearDates.hidden = !startDate && !endDate;
  renderSearchState();
  els.diarySearchResults.scrollTop = 0;
  if (loading) state.search.timer = setTimeout(() => performDiarySearch(requestId), delay);
}

function clearDiarySearch() {
  els.diarySearchForm.reset();
  els.diarySearchStart.value = "";
  els.diarySearchEnd.value = "";
  scheduleDiarySearch(0);
}

function openDiarySearch() {
  openSubpage("search");
  renderSearchState();
  requestAnimationFrame(() => {
    els.diarySearchInput?.focus();
  });
}

async function downloadDiaries(format) {
  const buttons = [...els.diaryExportPage.querySelectorAll("[data-export-format]")];
  if (buttons.some((button) => button.disabled)) return;
  const token = state.token;
  buttons.forEach((button) => { button.disabled = true; });
  els.diaryExportStatus.textContent = "正在准备导出文件…";
  try {
    const blob = await request(`/diaries/export?format=${format}`, { responseType: "blob", timeout: 60000 });
    if (state.token !== token || state.subpage !== "export") return;
    const filename = `yiye-diaries-${state.time?.logical_date || new Date().toISOString().slice(0, 10)}.${format}`;
    if (window.Capacitor?.isNativePlatform?.()) {
      // Keep UTF-8 bytes intact, including the BOM used by CSV readers.
      const content = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await blob.arrayBuffer());
      if (state.token !== token || state.subpage !== "export") return;
      els.diaryExportStatus.textContent = "请选择保存位置";
      const result = await window.Capacitor.Plugins.DiaryExport.save({ filename, content, format });
      els.diaryExportStatus.textContent = result.saved ? "日记已导出" : "已取消保存";
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      els.diaryExportStatus.textContent = "已开始下载";
    }
  } catch (error) {
    if (state.token === token) els.diaryExportStatus.textContent = error.message || "导出失败，请重试";
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function resetWeeklyReview() {
  state.weeklyReview.requestId += 1;
  state.weeklyReview.loading = false;
  els.weeklyReviewResults.replaceChildren();
  els.weeklyReviewGenerate.disabled = false;
  els.weeklyReviewGenerate.textContent = "生成回顾";
}

function weeklyReviewDates() {
  if (!els.weeklyReviewDate.value) return null;
  const monday = new Date(`${els.weeklyReviewDate.value}T12:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const start = monday.toISOString().slice(0, 10);
  monday.setUTCDate(monday.getUTCDate() + 6);
  return { start, end: monday.toISOString().slice(0, 10) };
}

function updateWeeklyReviewRange() {
  const dates = weeklyReviewDates();
  els.weeklyReviewRange.textContent = dates ? `${dates.start} 至 ${dates.end}` : "";
}

function openWeeklyReview() {
  if (!state.time?.logical_date) return;
  els.weeklyReviewDate.max = state.time.logical_date;
  if (!els.weeklyReviewDate.value) els.weeklyReviewDate.value = state.time.logical_date;
  updateWeeklyReviewRange();
  openSubpage("weekly");
}

function renderWeeklyReview(review) {
  if (!review.entry_count) {
    els.weeklyReviewResults.textContent = "这一周还没有日记。";
    return;
  }
  const sections = [["值得记住的事", review.highlights], ["反复出现的主题", review.themes]];
  els.weeklyReviewResults.innerHTML = `
    <p class="weekly-review-count">${review.truncated ? "已整理最近" : "已整理"} ${Number(review.entry_count)} 篇日记</p>
    ${sections.map(([title, items]) => `
      <section class="weekly-review-section">
        <h2>${title}</h2>
        ${items.length ? items.map((item) => `
          <article class="weekly-review-item">
            <p>${escapeHtml(item.text)}</p>
            <div class="weekly-review-sources">
              ${item.entries.map((entry) => `
                <button class="small-button" type="button" data-week-entry="${Number(entry.id)}" data-week-date="${escapeHtml(entry.date)}">
                  ${formatShortDate(entry.date)} · ${escapeHtml(entry.title || "原日记")}
                  <svg class="icon" aria-hidden="true"><use href="#i-chevron-right"></use></svg>
                </button>
              `).join("")}
            </div>
          </article>
        `).join("") : '<p class="weekly-review-count">这周的日记里没有提炼出这一类内容。</p>'}
      </section>
    `).join("")}
  `;
}

async function generateWeeklyReview(event) {
  event.preventDefault();
  const dates = weeklyReviewDates();
  if (!dates || state.weeklyReview.loading) return;
  const requestId = ++state.weeklyReview.requestId;
  state.weeklyReview.loading = true;
  els.weeklyReviewGenerate.disabled = true;
  els.weeklyReviewGenerate.textContent = "正在生成…";
  els.weeklyReviewResults.textContent = "正在阅读这一周的日记…";
  try {
    const review = await request(`/diaries/weekly-review?week_start=${dates.start}`, { method: "POST", timeout: 90000 });
    if (requestId === state.weeklyReview.requestId) renderWeeklyReview(review);
  } catch (error) {
    if (requestId === state.weeklyReview.requestId) els.weeklyReviewResults.textContent = error.message;
  } finally {
    if (requestId === state.weeklyReview.requestId) {
      state.weeklyReview.loading = false;
      els.weeklyReviewGenerate.disabled = false;
      els.weeklyReviewGenerate.textContent = "重新生成";
    }
  }
}

function selectCalendarDay(date) {
  if (!state.time || date > state.time.logical_date) return;
  state.selectedDate = date;
  renderCalendar();
  openDiaryDetail(date);
}

function moveCalendarMonth(offset) {
  if (!state.calendar.year) return;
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
    const next = {
      date, entryId,
      fromDay: Boolean(entryId && prior?.date === date && !prior.entryId),
      fromSubpage: state.subpage === "search" || state.subpage === "weekly" ? state.subpage : prior?.fromSubpage,
    };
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
  const emotionKeywords = Array.isArray(diary.emotion_keywords)
    ? diary.emotion_keywords.filter(Boolean)
    : [];
  els.diaryDetailBody.innerHTML = `
    <h2 class="diary-detail-title">${escapeHtml(diary.title)}</h2>
    <div class="diary-detail-meta">
      <span class="detail-mood">${escapeHtml(diary.mood)}</span>
      ${
        emotionKeywords.length
          ? `<span class="detail-emotions">${emotionKeywords
              .map((word) => `<span>${escapeHtml(word)}</span>`)
              .join("")}</span>`
          : ""
      }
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
      diary.memo
        ? `
          <section class="diary-memo">
            <span class="diary-memo-label">碎碎念 / 备忘</span>
            <p>${escapeHtml(diary.memo)}</p>
          </section>
        `
        : ""
    }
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
  const pages = [
    ["writer", els.writerPage], ["organizer", els.organizerPage],
    ["search", els.diarySearchPage], ["weekly", els.weeklyReviewPage],
    ["export", els.diaryExportPage],
  ];
  for (const [key, page] of pages) {
    page.classList.toggle("is-open", name === key);
    page.setAttribute("aria-hidden", String(name !== key));
  }
}

function closeSubpageVisual() {
  activateSubpage(null);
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
  if (state.detail.open && (state.subpage === "search" || state.subpage === "weekly")) {
    requestCloseDiaryDetail();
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

function editorDraftKey(date, diary) {
  return draftKey(diary ? `edit:${diary.id}` : `write:${date}`);
}

function persistEditorDraft() {
  if (!state.editorBaseline) return;
  const fields = {
    title: els.editorTitle.value,
    content: els.editorContent.value,
    tags: els.editorTags.value,
    mood: state.editorMood,
  };
  const changes = Object.entries(fields).filter(([name, value]) => value !== state.editorBaseline[name]);
  writeDraft(
    editorDraftKey(state.editorDate, state.editorDiary),
    changes.length ? Object.fromEntries(changes) : null,
    els.writerDraftStatus
  );
}

function openEditor(date, diary = null) {
  if (!date || els.writerSaveButton.disabled) return;
  if (date > state.time?.logical_date) {
    showToast("还不能写给未来的日记");
    return;
  }

  state.editorDate = date;
  state.editorDiary = diary;
  const baseline = {
    title: diary?.title || "",
    content: diary?.content || "",
    tags: (diary?.tags || []).join("，"),
    mood: MOODS.includes(diary?.mood) ? diary.mood : "平静",
  };
  state.editorBaseline = baseline;
  const draft = safeJson(readStoredDraft(editorDraftKey(date, diary)));
  state.editorMood = MOODS.includes(draft?.mood) ? draft.mood : baseline.mood;
  els.writerPageTitle.textContent = diary ? "修改日记" : "写日记";
  els.editorDate.textContent = formatLongDate(date);
  els.editorTitle.value = typeof draft?.title === "string" ? draft.title : baseline.title;
  els.editorContent.value = typeof draft?.content === "string" ? draft.content : baseline.content;
  els.editorTags.value = typeof draft?.tags === "string" ? draft.tags : baseline.tags;
  els.writerDraftStatus.textContent = draft ? "已恢复本机草稿" : "";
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

function setEditorSaving(saving) {
  els.editorSaveTop.disabled = saving;
  els.writerSaveButton.disabled = saving;
  els.editorForm.inert = saving;
}

async function saveEditor(event) {
  event?.preventDefault();
  const token = state.token;
  if (!token || !state.editorDate || els.writerSaveButton.disabled) return;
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

  const key = editorDraftKey(state.editorDate, state.editorDiary);
  persistEditorDraft();
  const stored = readStoredDraft(key);
  showBusy("正在保存这一页…");
  setEditorSaving(true);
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
    const sameSession = state.token === token;
    clearSubmittedDraft(key, stored, sameSession ? els.writerDraftStatus : null);
    if (!sameSession) return;
    const saved = data.diary;
    state.profile = null;
    state.selectedDate = saved.date;
    await refreshDataAfterDiaryChange(saved.date, { openDate: saved.date });
    if (state.token !== token) return;
    closeSubpageVisual();
    showToast("这一页已经保存");
    await openDiaryDetail(saved.date, editorEntry && opened ? saved.id : null, {
      replace: wasSubpage,
    });
  } catch (error) {
    if (state.token === token && error.status !== 401) showToast(error.message);
  } finally {
    if (state.token === token) {
      hideBusy();
      setEditorSaving(false);
    }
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
  state.diaryStats = null;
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
  if (state.currentPage === "diary") {
    await loadDiaryStats(true);
  }
  if (state.currentPage === "chat" || state.chat.date === date) {
    await loadChat({ silent: true });
  }
  if (state.search.query || state.search.startDate || state.search.endDate) {
    scheduleDiarySearch(0);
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
      const token = state.token;
      const key = editorDraftKey(date, diary);
      showBusy("正在删除这一页…");
      closeAllSheets();
      try {
        await request(`/diaries/entries/${id}`, { method: "DELETE" });
        if (state.token !== token) return;
        writeDraft(key, null, els.writerDraftStatus);
        if (history.state?.yiyeDiary?.fromDay) history.back();
        else await openDiaryDetail(date, null, { replace: true });
        state.profile = null;
        await refreshDataAfterDiaryChange(date, { openDate: date });
        showToast("这一页已经删除");
      } catch (error) {
        if (state.token === token && error.status !== 401) showToast(error.message);
      } finally {
        if (state.token === token) hideBusy();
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

function appLockPlugin() {
  const capacitor = window.Capacitor;
  if (capacitor?.getPlatform?.() !== "android" || !capacitor.isPluginAvailable?.("AppLock")) return null;
  return capacitor.Plugins.AppLock;
}

async function refreshAppLockSetting() {
  const setting = els.profileContent.querySelector("[data-app-lock]");
  if (!setting) return;
  try {
    const { enabled } = await appLockPlugin().getStatus();
    setting.checked = enabled;
    setting.disabled = false;
  } catch {
    setting.closest(".app-lock-setting").querySelector("small").textContent = "暂时无法读取应用锁设置。";
  }
}

async function changeAppLockSetting(setting) {
  const enabled = setting.checked;
  setting.disabled = true;
  setting.checked = !enabled;
  try {
    const result = await appLockPlugin().setEnabled({ enabled });
    setting.checked = result.enabled;
    showToast(result.enabled ? "指纹锁已开启" : "指纹锁已关闭");
  } catch (error) {
    showToast(error.message || "未能完成系统验证");
  } finally {
    if (setting.isConnected) setting.disabled = false;
    else refreshAppLockSetting();
  }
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
    state.profile.ai = normaliseAIStatus(state.profile.ai);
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
  const ai = normaliseAIStatus(profile.ai);
  const memory = profile.memory || { days: 0, chars: 0 };
  const memoryChars = Number(memory.book_chars ?? memory.chars ?? 0);
  const rememberedDays = Number(
    memory.book_source_days ?? memory.days ?? 0
  );
  const memoryLabel = memory.has_book
    ? `记忆本 ${formatNumber(memoryChars)} 字 · 日记 ${formatNumber(rememberedDays)} 天`
    : memory.days
      ? `${formatNumber(memory.days)} 天日记待整理 · 记忆本正在形成`
      : "写下第一篇 AI 日记后，会慢慢形成记忆";
  const memoryEntry =
    CONFIG.showMemoryBook === false
      ? `<span class="persona-memory-note">
          <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
          ${memoryLabel}
        </span>`
      : `<button class="persona-memory-note" type="button" data-open-memory>
          <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
          <span>${memoryLabel}</span>
          <svg class="icon memory-note-arrow" aria-hidden="true"><use href="#i-chevron-right"></use></svg>
        </button>`;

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
        <p>${escapeHtml(persona.preset_label)} · ${escapeHtml(textExcerpt(persona.note, 80) || "还没有写下性格描述")}</p>
        ${memoryEntry}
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

    <button class="ai-card" type="button" data-open-ai>
      <span class="ai-card-icon">
        <svg class="icon" aria-hidden="true"><use href="#i-key"></use></svg>
      </span>
      <span class="ai-card-copy">
        <strong>${
          ai.source === "user"
            ? `我的 ${escapeHtml(ai.provider)} · ${escapeHtml(ai.model)}`
            : `${escapeHtml(ai.provider || "AI")} · ${escapeHtml(ai.model || "尚未配置")}`
        }</strong>
        <span>${
          ai.source === "user"
            ? `${escapeHtml(ai.key_hint || "API Key 已加密保存")} · 使用你自己的额度`
            : ai.configured
              ? "由服务端安全连接，也可以接入自己的 API Key"
              : "点这里接入 DeepSeek、OpenAI 或其他兼容服务"
        }</span>
      </span>
      <span class="ai-card-tail">
        <span class="ai-status">${ai.source === "user" ? "我的 AI" : ai.configured ? "服务端" : "待配置"}</span>
        <svg class="icon" aria-hidden="true"><use href="#i-chevron-right"></use></svg>
      </span>
    </button>

    <section class="privacy-card">
      <svg class="icon" aria-hidden="true"><use href="#i-shield"></use></svg>
      <span>聊天与日记不会公开；管理员仅在运维排查时可查看。文字会发送给你配置的 AI 服务，用于对话、日记、回顾和记忆整理。</span>
    </section>

    ${appLockPlugin() ? `
      <label class="app-lock-setting">
        <span>
          <strong>指纹锁</strong>
          <small>打开 App 或离开 1 分钟后，用系统指纹或设备密码解锁。</small>
        </span>
        <input type="checkbox" role="switch" aria-label="指纹锁" data-app-lock disabled />
      </label>
    ` : ""}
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
    <p class="profile-footnote">一页 · AI DIARY v${escapeHtml(CONFIG.appVersion || "1.6.0")}</p>
  `;
  refreshAndroidUpdateButton();
  refreshAppLockSetting();

  document.querySelector("#logoutButton")?.addEventListener("click", () => {
    closeAllSheets(true);
    forceSignOut();
    showToast("已退出登录");
  });
}

/* Memory book */

const MEMORY_SECTION_META = [
  ["facts", "重要事实"],
  ["habits", "习惯与节奏"],
  ["preferences", "喜欢与不喜欢"],
  ["people", "重要的人"],
  ["projects", "正在做的事"],
  ["emotional", "情绪与照顾方式"],
  ["boundaries", "边界与雷点"],
];

function formatMemoryUpdated(value) {
  if (!value) return "还没有更新";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "刚刚更新";
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function memorySectionHtml(label, items) {
  const cleanItems = Array.isArray(items)
    ? items.map((item) => String(item || "").trim()).filter(Boolean)
    : [];
  if (!cleanItems.length) return "";
  return `
    <section class="memory-book-section">
      <h3>${escapeHtml(label)}</h3>
      <ul class="memory-book-list">
        ${cleanItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
      </ul>
    </section>
  `;
}

function renderMemoryBook(memory) {
  if (!els.memoryBookBody) return;
  const data = memory || {};
  const hasContent = Boolean(data.has_content);
  const summary = String(data.summary || "").trim();
  const sections = MEMORY_SECTION_META.map(([key, label]) =>
    memorySectionHtml(label, data[key])
  )
    .filter(Boolean)
    .join("");
  const recent = Array.isArray(data.recent) ? data.recent : [];

  els.memoryBookBody.innerHTML = `
    <div class="memory-book-hero">
      <span class="memory-book-mark">
        <svg class="icon" aria-hidden="true"><use href="#i-sparkle"></use></svg>
      </span>
      <p class="eyebrow">A QUIET MEMORY</p>
      <h2>${hasContent ? "我记住的这些。" : "记忆本还在形成。"}</h2>
      <p>${
        hasContent
          ? "这里不是流水账，是慢慢留下来的你。聊天时，我只会取当下有用的一点点。"
          : "先聊几次，或者整理一篇日记。重要的习惯、在意的人和最近发生的事，会慢慢被收进来。"
      }</p>
      <div class="memory-book-badges">
        <span>测试中 · 只用于对话连续性</span>
        <span>${formatMemoryUpdated(data.updated_at)}</span>
      </div>
    </div>

    ${
      hasContent
        ? `
          ${
            summary
              ? `<section class="memory-book-summary">
                  <span>关于你</span>
                  <p>${escapeHtml(summary)}</p>
                </section>`
              : ""
          }
          ${sections}
          ${
            recent.length
              ? `<section class="memory-book-section memory-book-section--recent">
                  <h3>最近记得</h3>
                  <div class="memory-book-recent">
                    ${recent
                      .map(
                        (item) => `
                          <div>
                            <time>${escapeHtml(formatShortDate(item.date))}</time>
                            <span>${escapeHtml(item.note || "")}</span>
                          </div>
                        `
                      )
                      .join("")}
                  </div>
                </section>`
              : ""
          }
          <div class="memory-book-meta">
            <span>日记库共 ${formatNumber(data.source_days || 0)} 天</span>
            <span>${formatNumber(data.char_count || 0)} 字</span>
          </div>
        `
        : `<div class="memory-book-empty">
            <p>${data.diary_days ? "日记已经在了，点下面把记忆整理出来。" : "还没有足够的记录。"}</p>
          </div>`
    }

    <p class="memory-book-privacy">
      <svg class="icon" aria-hidden="true"><use href="#i-lock"></use></svg>
      记忆本只用于让你和 AI 的对话更连贯。你可以随时清空，清空后旧内容不会再自动进入记忆。
    </p>
    <button class="primary-button memory-refresh-button" type="button" data-refresh-memory>
      更新记忆本
      <svg class="icon" aria-hidden="true"><use href="#i-refresh"></use></svg>
    </button>
    ${
      hasContent
        ? `<button class="memory-clear-link" type="button" data-clear-memory>清空记忆本</button>`
        : ""
    }
  `;
}

async function openMemoryBook() {
  openSheet(els.memorySheet);
  els.memoryBookBody.innerHTML =
    '<div class="sheet-loading"><span></span>正在翻开记忆本…</div>';
  try {
    const data = await request("/memory");
    renderMemoryBook(data.memory);
  } catch (error) {
    els.memoryBookBody.innerHTML = `
      <div class="memory-book-empty">
        <h2>暂时翻不开</h2>
        <p>${escapeHtml(error.message)}</p>
        <button class="secondary-button" type="button" data-open-memory>再试一次</button>
      </div>
    `;
  }
}

async function refreshMemoryBook(button) {
  setButtonBusy(button, true, "正在整理…");
  showBusy("正在把最近的记录收进记忆本…");
  try {
    const data = await request("/memory/refresh", {
      method: "POST",
      timeout: 120000,
    });
    renderMemoryBook(data.memory);
    if (state.currentPage === "profile") {
      await loadProfile(true);
    }
    showToast(data.updated ? "记忆本已更新" : "记忆本暂时没有新内容");
  } catch (error) {
    showToast(error.message);
    setButtonBusy(button, false);
  } finally {
    hideBusy();
  }
}

function clearMemoryBook() {
  openConfirm({
    title: "清空记忆本？",
    text: "已经整理出的长期记忆会被删除，之后只会从新的聊天和日记重新形成。日记和聊天本身不会被删除。",
    confirmLabel: "清空记忆",
    onConfirm: async () => {
      showBusy("正在清空记忆本…");
      try {
        const data = await request("/memory", { method: "DELETE" });
        renderMemoryBook(data.memory);
        if (state.currentPage === "profile") {
          await loadProfile(true);
        }
        showToast("记忆本已清空");
      } catch (error) {
        if (error.status !== 401) showToast(error.message);
      } finally {
        hideBusy();
      }
    },
  });
}

/* AI connection */

function aiProviders() {
  const source = state.aiConfig.providers.length
    ? state.aiConfig.providers
    : AI_PROVIDER_FALLBACKS;
  return source.map((item) => ({
    id: String(item.id || item.provider_id || item.provider || "custom"),
    label: String(item.label || item.name || item.provider || "自定义"),
    base_url: String(item.base_url || item.default_base_url || ""),
    chat_model: String(item.chat_model || item.default_chat_model || ""),
    summary_model: String(
      item.summary_model || item.default_summary_model || item.chat_model || ""
    ),
  }));
}

function aiProviderById(providerId) {
  const id = String(providerId || "").trim();
  return aiProviders().find((item) => item.id === id) || null;
}

function normaliseAIStatus(value) {
  const source = value && typeof value === "object" ? value : {};
  const sourceKind = ["user", "server"].includes(source.source)
    ? source.source
    : source.configured
      ? "server"
      : "none";
  return {
    configured: sourceKind !== "none",
    source: sourceKind,
    provider: String(source.provider || "DeepSeek"),
    provider_id: String(source.provider_id || "deepseek"),
    base_url: String(source.base_url || ""),
    model: String(source.model || ""),
    summary_model: String(source.summary_model || source.model || ""),
    key_hint: String(source.key_hint || ""),
    last_test_at: source.last_test_at || null,
    last_test_ok:
      typeof source.last_test_ok === "boolean" ? source.last_test_ok : null,
    last_test_message: String(source.last_test_message || ""),
  };
}

function renderAIProviderOptions(selectedId) {
  const providers = aiProviders();
  const fallback = providers[0]?.id || "deepseek";
  const selected = providers.some((item) => item.id === selectedId)
    ? selectedId
    : fallback;
  els.aiProvider.innerHTML = providers
    .map(
      (item) =>
        `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label || item.id)}</option>`
    )
    .join("");
  els.aiProvider.value = selected;
}

function applyAIProviderPreset(providerId) {
  const preset = aiProviderById(providerId);
  if (!preset) return;
  els.aiBaseUrl.value = preset.base_url || "";
  els.aiChatModel.value = preset.chat_model || "";
  els.aiSummaryModel.value = preset.summary_model || preset.chat_model || "";
}

function renderAIConnectionStatus(status) {
  const ai = normaliseAIStatus(status);
  const sourceLabel =
    ai.source === "user"
      ? "正在使用我的 AI"
      : ai.source === "server"
        ? "正在使用服务端 AI"
        : "还没有可用的 AI";
  const description =
    ai.source === "user"
      ? `${ai.provider} · ${ai.model}${ai.key_hint ? ` · ${ai.key_hint}` : ""}`
      : ai.source === "server"
        ? `${ai.provider} · ${ai.model}。保存自己的 Key 后会优先使用。`
        : "填入 API Key 后，聊天、日记和记忆本都会使用你的配置。";
  const testNote =
    ai.last_test_ok === true
      ? "最近一次连接测试成功"
      : ai.last_test_ok === false
        ? "最近一次连接测试失败，可重新测试"
        : "";
  els.aiConnectionStatus.className = `ai-connection-card is-${ai.source}`;
  els.aiConnectionStatus.innerHTML = `
    <span class="ai-connection-mark">
      <svg class="icon" aria-hidden="true"><use href="#i-key"></use></svg>
    </span>
    <div>
      <strong>${escapeHtml(sourceLabel)}</strong>
      <p>${escapeHtml(description)}</p>
      ${
        testNote
          ? `<small class="${ai.last_test_ok ? "is-ok" : "is-error"}">${escapeHtml(testNote)}</small>`
          : ""
      }
    </div>
  `;
}

function showAITestResult(tone, message) {
  if (!els.aiTestResult) return;
  if (!message) {
    els.aiTestResult.hidden = true;
    els.aiTestResult.textContent = "";
    return;
  }
  els.aiTestResult.hidden = false;
  els.aiTestResult.className = `ai-test-result is-${tone}`;
  els.aiTestResult.textContent = message;
}

function fillAIForm(status) {
  const ai = normaliseAIStatus(status);
  const providerId =
    ai.source === "user" && aiProviderById(ai.provider_id)
      ? ai.provider_id
      : "deepseek";
  renderAIProviderOptions(providerId);
  const preset = aiProviderById(providerId) || AI_PROVIDER_FALLBACKS[0];
  els.aiBaseUrl.value =
    ai.source === "user" ? ai.base_url || preset.base_url : preset.base_url;
  els.aiChatModel.value =
    ai.source === "user" ? ai.model || preset.chat_model : preset.chat_model;
  els.aiSummaryModel.value =
    ai.source === "user"
      ? ai.summary_model || ai.model || preset.summary_model
      : preset.summary_model;
  els.aiApiKey.value = "";
  els.aiApiKey.type = "password";
  els.aiKeyHint.textContent =
    ai.source === "user" && ai.key_hint
      ? `已保存 ${ai.key_hint} · 留空保留`
      : "首次接入需要填写";
  els.aiResetButton.hidden = ai.source !== "user";
  renderAIConnectionStatus(ai);
  showAITestResult("", "");
  if (ai.last_test_message && ai.last_test_ok === false) {
    showAITestResult("error", ai.last_test_message);
  } else if (ai.last_test_ok === true) {
    showAITestResult("success", "连接正常，可以保存或直接使用。");
  }
}

async function openAIConfig() {
  openSheet(els.aiSheet);
  const cached = state.aiConfig.status || state.profile?.ai;
  if (cached) {
    fillAIForm(cached);
  } else {
    renderAIProviderOptions("deepseek");
    applyAIProviderPreset("deepseek");
    els.aiApiKey.value = "";
    els.aiResetButton.hidden = true;
  }
  els.aiConnectionStatus.innerHTML = `
    <span class="ai-connection-mark">
      <svg class="icon" aria-hidden="true"><use href="#i-key"></use></svg>
    </span>
    <div><strong>正在读取连接状态</strong><p>请稍候…</p></div>
  `;
  state.aiConfig.loading = true;
  els.aiSaveButton.disabled = true;
  els.aiTestButton.disabled = true;
  try {
    const data = await request("/profile/ai");
    const ai = data.ai || data.status || data;
    state.aiConfig.status = normaliseAIStatus(ai);
    state.aiConfig.providers = Array.isArray(data.providers)
      ? data.providers
      : Array.isArray(ai.providers)
        ? ai.providers
        : [];
    fillAIForm(state.aiConfig.status);
    if (state.profile) state.profile.ai = state.aiConfig.status;
  } catch (error) {
    if (error.status !== 401) {
      els.aiConnectionStatus.className = "ai-connection-card is-error";
      els.aiConnectionStatus.innerHTML = `
        <span class="ai-connection-mark">
          <svg class="icon" aria-hidden="true"><use href="#i-key"></use></svg>
        </span>
        <div><strong>连接状态暂时读不到</strong><p>${escapeHtml(error.message)}</p></div>
      `;
    }
  } finally {
    state.aiConfig.loading = false;
    els.aiSaveButton.disabled = false;
    els.aiTestButton.disabled = false;
  }
}

function aiConfigPayload() {
  return {
    provider: els.aiProvider.value,
    api_key: els.aiApiKey.value.trim(),
    base_url: els.aiBaseUrl.value.trim(),
    chat_model: els.aiChatModel.value.trim(),
    summary_model: els.aiSummaryModel.value.trim() || els.aiChatModel.value.trim(),
  };
}

function validateAIForm(payload, { requireNewKey = false } = {}) {
  const hasSavedKey = state.aiConfig.status?.source === "user";
  if (!payload.api_key && (requireNewKey || !hasSavedKey)) {
    showAITestResult("error", "先填写 API Key。");
    els.aiApiKey.focus();
    return false;
  }
  if (!payload.base_url) {
    showAITestResult("error", "Base URL 不能为空。");
    els.aiBaseUrl.focus();
    return false;
  }
  if (!payload.chat_model) {
    showAITestResult("error", "聊天模型不能为空。");
    els.aiChatModel.focus();
    return false;
  }
  if (!payload.summary_model) {
    showAITestResult("error", "总结 / 日记模型不能为空。");
    els.aiSummaryModel.focus();
    return false;
  }
  return true;
}

async function saveAIConfig(event) {
  event.preventDefault();
  const payload = aiConfigPayload();
  if (!validateAIForm(payload)) return;
  setButtonBusy(els.aiSaveButton, true, "正在保存…");
  els.aiTestButton.disabled = true;
  try {
    const data = await request("/profile/ai", {
      method: "PUT",
      body: JSON.stringify(payload),
      timeout: 45000,
    });
    const ai = normaliseAIStatus(data.ai || data.status || data);
    state.aiConfig.status = ai;
    if (state.profile) state.profile.ai = ai;
    closeAllSheets();
    renderProfile();
    showToast(`已切换到 ${ai.provider} · ${ai.model}`);
  } catch (error) {
    if (error.status !== 401) {
      showAITestResult("error", error.message);
      showToast(error.message);
    }
  } finally {
    setButtonBusy(els.aiSaveButton, false);
    els.aiTestButton.disabled = false;
  }
}

async function testAIConfig() {
  const payload = aiConfigPayload();
  if (!validateAIForm(payload)) return;
  setButtonBusy(els.aiTestButton, true, "正在连接…");
  els.aiSaveButton.disabled = true;
  showAITestResult("pending", "正在向服务商发起一次极短测试，不会保存对话。");
  try {
    const data = await request("/profile/ai/test", {
      method: "POST",
      body: JSON.stringify(payload),
      timeout: 60000,
    });
    const message = data.message || (data.model ? `连接成功 · ${data.model}` : "连接成功");
    showAITestResult("success", message);
    if (state.aiConfig.status) {
      state.aiConfig.status.last_test_ok = true;
      state.aiConfig.status.last_test_message = message;
      renderAIConnectionStatus(state.aiConfig.status);
    }
    if (state.currentPage === "profile") state.profile = null;
  } catch (error) {
    if (error.status !== 401) {
      showAITestResult("error", error.message || "连接测试失败");
      if (state.aiConfig.status) {
        state.aiConfig.status.last_test_ok = false;
        state.aiConfig.status.last_test_message = error.message;
        renderAIConnectionStatus(state.aiConfig.status);
      }
    }
  } finally {
    setButtonBusy(els.aiTestButton, false);
    els.aiSaveButton.disabled = false;
  }
}

function resetAIConfig() {
  if (state.aiConfig.status?.source !== "user") return;
  openConfirm({
    title: "恢复服务端 AI？",
    text: "你的个人 API Key 会从服务器删除，之后聊天和日记改用服务端 AI。已经生成的日记不会受影响。",
    confirmLabel: "删除并恢复",
    onConfirm: async () => {
      showBusy("正在删除你的 AI 配置…");
      els.aiResetButton.disabled = true;
      try {
        const data = await request("/profile/ai", { method: "DELETE" });
        const ai = normaliseAIStatus(data.ai || data.status || data);
        state.aiConfig.status = ai;
        if (state.profile) state.profile.ai = ai;
        closeAllSheets(true);
        renderProfile();
        showToast("已删除个人 Key，恢复使用服务端 AI");
      } catch (error) {
        if (error.status !== 401) showToast(error.message);
        els.aiResetButton.disabled = false;
      } finally {
        hideBusy();
      }
    },
  });
}

/* Persona */

function updatePersonaRangeOutputs() {
  const input = els.personaDirectness;
  const output = input?.parentElement?.querySelector("output");
  if (output) output.textContent = input.value;
}

function selectedPersonaPreset() {
  return (
    els.personaPresets.querySelector("[data-persona-preset].is-selected")?.dataset
      .personaPreset || "warm"
  );
}

function updatePersonaNoteUi() {
  const custom = selectedPersonaPreset() === "custom";
  els.personaNoteLabel.textContent = custom
    ? "写下完整的自定义人设"
    : "补充偏好（可选）";
  els.personaNoteHelp.textContent = custom
    ? "可以写性格、说话方式、日常、雷点、你希望 TA 怎么回应你。越具体越像你想要的人。"
    : "例如：不用每句话都像诗；遇到问题先给结论。";
  els.personaNote.placeholder = custom
    ? "例如：她叫阿岚，说话直但心软；我吐槽时先站我这边，等我问怎么办再给建议；不喜欢被叫宝贝；周末会去打球。"
    : "例如：不用每句话都像诗；遇到问题先给结论";
  els.personaNoteCount.textContent =
    `${els.personaNote.value.length} / ${PERSONA_NOTE_LIMIT}`;
}

function selectPersonaPreset(preset) {
  els.personaPresets.querySelectorAll("[data-persona-preset]").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.personaPreset === preset);
  });
  updatePersonaNoteUi();
}

function openPersonaEditor() {
  const persona = normalisePersonaClient(
    state.profile?.persona || state.persona || DEFAULT_PERSONA
  );
  els.personaName.value = persona.name;
  els.personaNote.value = persona.note;
  els.personaDirectness.value = String(persona.directness);
  selectPersonaPreset(persona.preset);
  updatePersonaRangeOutputs();
  updatePersonaNoteUi();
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
  const selectedPreset = selectedPersonaPreset();
  const note = els.personaNote.value.trim().slice(0, PERSONA_NOTE_LIMIT);
  if (selectedPreset === "custom" && !note) {
    showToast("选自定义的话，先写几句你想要的人设");
    els.personaNote.focus();
    return;
  }
  const payload = {
    name,
    preset: selectedPreset,
    note,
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

const VOICE_SAMPLE_RATE = 16000;
const VOICE_MAX_SECONDS = 60;

function buildVoiceWav(chunks) {
  const dataLength = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const header = new DataView(new ArrayBuffer(44));
  const writeTag = (offset, tag) => {
    for (let index = 0; index < tag.length; index++) {
      header.setUint8(offset + index, tag.charCodeAt(index));
    }
  };
  writeTag(0, "RIFF");
  header.setUint32(4, 36 + dataLength, true);
  writeTag(8, "WAVE");
  writeTag(12, "fmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, VOICE_SAMPLE_RATE, true);
  header.setUint32(28, VOICE_SAMPLE_RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  writeTag(36, "data");
  header.setUint32(40, dataLength, true);
  return new Blob([header.buffer, ...chunks], { type: "audio/wav" });
}

function releaseCloudMic(recording) {
  clearTimeout(recording.timer);
  clearTimeout(recording.flushTimer);
  recording.stream?.getTracks().forEach((track) => track.stop());
  recording.node?.port.close();
  if (recording.context && recording.context.state !== "closed") {
    recording.context.close().catch(() => {});
  }
}

function cancelCloudVoice() {
  const recording = state.recording;
  if (!recording) return;
  state.recording = null;
  releaseCloudMic(recording);
  recording.resolveFlush?.();
  recording.controller.abort();
  updateComposerState();
}

async function startCloudVoice() {
  const recording = { phase: "starting", chunks: [], controller: new AbortController() };
  state.recording = recording;
  updateComposerState();
  try {
    const context = new AudioContext({ sampleRate: VOICE_SAMPLE_RATE });
    recording.context = context;
    // Resume in the click handler before waiting on microphone permission.
    await Promise.all([
      context.resume(),
      navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } }).then((stream) => {
        if (state.recording === recording) recording.stream = stream;
        else stream.getTracks().forEach((track) => track.stop());
      }),
    ]);
    if (state.recording !== recording) return;
    await context.audioWorklet.addModule("./voice-recorder.js?v=1.6.1");
    if (state.recording !== recording) return;

    const node = new AudioWorkletNode(context, "voice-recorder", {
      processorOptions: { maxSamples: VOICE_SAMPLE_RATE * VOICE_MAX_SECONDS },
    });
    recording.node = node;
    node.port.onmessage = ({ data }) => {
      if (state.recording !== recording) return;
      if (data instanceof ArrayBuffer) recording.chunks.push(data);
      if (data === "finished") {
        recording.finished = true;
        recording.resolveFlush?.();
        if (recording.phase === "recording") finishCloudVoice(recording);
      }
    };
    context.createMediaStreamSource(recording.stream).connect(node);
    // The worklet writes no output, so the microphone is never played back.
    node.connect(context.destination);
    recording.phase = "recording";
    recording.timer = setTimeout(() => finishCloudVoice(recording), VOICE_MAX_SECONDS * 1000);
    updateComposerState();
  } catch (error) {
    if (state.recording !== recording) return;
    cancelCloudVoice();
    showToast(error.name === "NotAllowedError" ? "请先允许一页使用麦克风" : "无法开始录音，请检查麦克风");
  }
}

async function finishCloudVoice(recording) {
  if (state.recording !== recording || recording.phase !== "recording") return;
  recording.phase = "transcribing";
  updateComposerState();
  try {
    if (!recording.finished) {
      await new Promise((resolve) => {
        recording.resolveFlush = resolve;
        recording.flushTimer = setTimeout(resolve, 600);
        recording.node.port.postMessage("finish");
      });
    }
    if (state.recording !== recording) return;
    releaseCloudMic(recording);
    if (!recording.chunks.length) {
      showToast("没有录到语音，请重试");
      return;
    }
    showToast("正在转写语音…");
    const data = await request("/chat/transcribe", {
      method: "POST",
      body: buildVoiceWav(recording.chunks),
      timeout: 45000,
      signal: recording.controller.signal,
    });
    if (state.recording !== recording) return;
    const text = String(data.text || "").trim();
    if (!text) {
      showToast("没有识别到文字，请重试");
      return;
    }
    applyVoiceTranscript(text);
  } catch (error) {
    if (state.recording === recording) showToast(error.message || "语音转写失败，请重试");
  } finally {
    if (state.recording === recording) cancelCloudVoice();
  }
}

function nativeSpeechPlugin() {
  if (!window.Capacitor?.isNativePlatform?.()) return null;
  return window.Capacitor.Plugins?.SpeechRecognition || null;
}

function setVoiceListening(listening) {
  state.voiceListening = listening;
  updateComposerState();
}

function applyVoiceTranscript(transcript, draft = els.chatInput.value) {
  const text = String(transcript || "").trim();
  if (!text || !state.token || state.isSending) return;
  const combined = draft && !/\s$/.test(draft) ? `${draft} ${text}` : draft + text;
  els.chatInput.value = combined.slice(0, els.chatInput.maxLength);
  if (combined.length > els.chatInput.maxLength) showToast("输入框已达到字数上限");
  persistChatDraft();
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

    state.nativeVoicePlugin = plugin;
    return true;
  } catch {
    showToast("语音输入暂时不可用，可以先用文字记录");
    return false;
  }
}

async function toggleNativeVoice(plugin) {
  if (state.voiceDraft) {
    if (!state.voiceListening) return;
    try {
      await plugin.stop();
    } catch {
      showToast("语音输入暂时无法停止");
    }
    return;
  }

  const draft = { text: els.chatInput.value };
  state.voiceDraft = draft;
  updateComposerState();
  try {
    if (!(await prepareNativeVoice(plugin)) || state.voiceDraft !== draft) return;
    setVoiceListening(true);
    showToast("正在听，请直接说话");
    const result = await plugin.start({
      language: "zh-CN",
      maxResults: 1,
      prompt: "",
      partialResults: false,
      popup: false,
    });
    if (state.voiceDraft === draft) applyVoiceTranscript(result?.matches?.[0], draft.text);
  } catch {
    if (state.voiceDraft === draft) showToast("语音输入没有完成，可以改用键盘输入");
  } finally {
    if (state.voiceDraft === draft) {
      state.voiceDraft = null;
      setVoiceListening(false);
    }
  }
}

function setupVoiceRecognition() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return null;

  const recognition = new Recognition();
  const draft = { text: els.chatInput.value };
  recognition.lang = "zh-CN";
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onstart = () => {
    if (state.voiceRecognition !== recognition) return;
    setVoiceListening(true);
    showToast("正在听，请直接说话");
  };
  recognition.onresult = (event) => {
    if (state.voiceRecognition !== recognition) return;
    const transcript = Array.from(event.results, (result) => result[0].transcript).join("");
    applyVoiceTranscript(transcript, draft.text);
  };
  recognition.onerror = (event) => {
    if (state.voiceRecognition !== recognition) return;
    if (event.error !== "aborted" && event.error !== "no-speech") {
      showToast("语音输入没有完成，可以改用键盘输入");
    }
  };
  recognition.onend = () => {
    if (state.voiceRecognition !== recognition) return;
    state.voiceRecognition = null;
    state.voiceDraft = null;
    setVoiceListening(false);
  };

  state.voiceRecognition = recognition;
  state.voiceDraft = draft;
  updateComposerState();
  return recognition;
}

async function toggleVoiceInput() {
  toggleAttachmentPanel(false);
  if (state.recording?.phase === "recording") {
    finishCloudVoice(state.recording);
    return;
  }
  if (!state.token || state.recording || state.isSending) return;
  if (state.chat.voiceInputAvailable && !state.voiceDraft &&
      navigator.mediaDevices?.getUserMedia && window.AudioContext && window.AudioWorkletNode) {
    await startCloudVoice();
    return;
  }
  const plugin = nativeSpeechPlugin();
  if (plugin) {
    await toggleNativeVoice(plugin);
    return;
  }

  if (state.voiceRecognition) {
    if (state.voiceListening) state.voiceRecognition.stop();
    return;
  }
  const recognition = setupVoiceRecognition();
  if (!recognition) {
    showToast("当前设备暂不支持语音输入，可以先用文字记录");
    return;
  }
  try {
    recognition.start();
  } catch {
    recognition.onend();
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

  els.chatInput.addEventListener("input", () => {
    persistChatDraft();
    updateComposerState();
  });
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
  els.webSearchToggle.addEventListener("pointerdown", (event) => {
    if (document.activeElement === els.chatInput) event.preventDefault();
  });
  els.webSearchToggle.addEventListener("click", () => {
    if (!state.chat.webSearchAvailable) {
      showToast("当前服务暂未开通联网搜索");
      return;
    }
    setWebSearch(els.webSearchToggle.getAttribute("aria-pressed") !== "true");
  });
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
    if (!remove || state.isSending) return;
    state.draftAttachments = state.draftAttachments.filter(
      (attachment) => attachment.local_id !== remove.dataset.removeAttachment
    );
    persistChatDraft();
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
  document.querySelector("#writeTodayDiary").addEventListener("click", () => openEditor(state.time?.logical_date));
  els.openDiarySearch.addEventListener("click", openDiarySearch);
  document.querySelector("#openDiaryExport").addEventListener("click", () => {
    if (!els.diaryExportPage.querySelector("button[data-export-format]:disabled")) {
      els.diaryExportStatus.textContent = "";
    }
    openSubpage("export");
  });
  document.querySelector("#diaryExportBack").addEventListener("click", () => requestCloseSubpage("export"));
  els.diaryExportPage.addEventListener("click", (event) => {
    const format = event.target.closest("[data-export-format]")?.dataset.exportFormat;
    if (format) downloadDiaries(format);
  });
  document.querySelector("#openWeeklyReview").addEventListener("click", openWeeklyReview);
  document.querySelector("#weeklyReviewBack").addEventListener("click", () => requestCloseSubpage("weekly"));
  els.weeklyReviewDate.addEventListener("change", () => {
    resetWeeklyReview();
    updateWeeklyReviewRange();
  });
  els.weeklyReviewForm.addEventListener("submit", generateWeeklyReview);
  els.weeklyReviewResults.addEventListener("click", (event) => {
    const entry = event.target.closest("[data-week-entry]");
    if (entry) openDiaryDetail(entry.dataset.weekDate, Number(entry.dataset.weekEntry));
  });
  els.diarySearchBack.addEventListener("click", () =>
    requestCloseSubpage("search")
  );

  els.diarySearchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    scheduleDiarySearch(0);
  });
  els.diarySearchInput.addEventListener("input", (event) => {
    if (!event.isComposing) scheduleDiarySearch();
  });
  els.diarySearchInput.addEventListener("compositionend", () => scheduleDiarySearch());
  els.diarySearchStart.addEventListener("change", () => scheduleDiarySearch(0));
  els.diarySearchEnd.addEventListener("change", () => scheduleDiarySearch(0));
  els.diarySearchClearDates.addEventListener("click", () => {
    els.diarySearchStart.value = "";
    els.diarySearchEnd.value = "";
    scheduleDiarySearch(0);
    els.diarySearchStart.focus();
  });
  els.diarySearchClear.addEventListener("click", () => {
    els.diarySearchInput.value = "";
    scheduleDiarySearch(0);
    els.diarySearchInput.focus();
  });

  els.calendarGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-calendar-day]");
    if (button && !button.disabled) selectCalendarDay(button.dataset.calendarDay);
  });

  els.diarySearchResults.addEventListener("click", (event) => {
    const entry = event.target.closest("[data-entry-id]");
    if (entry) {
      openDiaryDetail(entry.dataset.entryDate, Number(entry.dataset.entryId));
    } else if (event.target.closest("[data-retry-search]")) {
      scheduleDiarySearch(0);
    } else if (event.target.closest("[data-more-search]") && !state.search.loading && state.search.nextOffset !== null) {
      performDiarySearch(state.search.requestId, state.search.nextOffset);
    } else {
      const suggestion = event.target.closest("[data-search-suggestion]");
      if (suggestion) {
        els.diarySearchInput.value = suggestion.dataset.searchSuggestion || "";
        scheduleDiarySearch();
        els.diarySearchInput.focus();
      }
    }
  });

  els.profileContent.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry-profile]")) loadProfile(true);
    if (event.target.closest("[data-open-persona]")) openPersonaEditor();
    if (event.target.closest("[data-open-ai]")) openAIConfig();
    if (event.target.closest("[data-open-memory]")) openMemoryBook();
    if (event.target.closest("[data-android-update]")) checkAndroidUpdate(true);
  });
  els.profileContent.addEventListener("change", (event) => {
    if (event.target.matches("[data-app-lock]")) changeAppLockSetting(event.target);
  });

  els.diaryStats.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry-diary-stats]")) loadDiaryStats(true);
  });

  els.memoryBookBody?.addEventListener("click", (event) => {
    const refreshButton = event.target.closest("[data-refresh-memory]");
    if (refreshButton) {
      refreshMemoryBook(refreshButton);
      return;
    }
    if (event.target.closest("[data-clear-memory]")) {
      clearMemoryBook();
      return;
    }
    if (event.target.closest("[data-open-memory]")) openMemoryBook();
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
    persistEditorDraft();
  });

  els.editorForm.addEventListener("input", persistEditorDraft);
  els.editorForm.addEventListener("submit", saveEditor);
  els.editorSaveTop.addEventListener("click", () => els.editorForm.requestSubmit());

  els.personaPresets.addEventListener("click", (event) => {
    const button = event.target.closest("[data-persona-preset]");
    if (button) selectPersonaPreset(button.dataset.personaPreset);
  });
  els.personaDirectness.addEventListener("input", updatePersonaRangeOutputs);
  els.personaNote.addEventListener("input", updatePersonaNoteUi);
  els.personaForm.addEventListener("submit", savePersona);
  els.aiProvider.addEventListener("change", () => {
    applyAIProviderPreset(els.aiProvider.value);
    showAITestResult("", "");
  });
  els.aiKeyToggle.addEventListener("click", () => {
    const show = els.aiApiKey.type === "password";
    els.aiApiKey.type = show ? "text" : "password";
    els.aiKeyToggle.setAttribute(
      "aria-label",
      show ? "隐藏 API Key" : "显示 API Key"
    );
  });
  els.aiForm.addEventListener("submit", saveAIConfig);
  els.aiTestButton.addEventListener("click", testAIConfig);
  els.aiResetButton.addEventListener("click", resetAIConfig);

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
    activateSubpage(state.token && route?.fromSubpage ? route.fromSubpage : null);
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
    if (document.hidden) cancelCloudVoice();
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
      restoreChatDraft();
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
