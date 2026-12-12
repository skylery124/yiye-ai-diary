const phone = document.querySelector("#phone");
const screens = [...document.querySelectorAll(".screen[data-view]")];
const screenLinks = [...document.querySelectorAll(".screen-link")];
const authScreen = document.querySelector('[data-view="auth"]');
const authPanels = [...document.querySelectorAll("[data-auth-panel]")];
const authTabs = [...document.querySelectorAll(".auth-tab")];
const bottomNav = document.querySelector("#bottomNav");
const navItems = [...document.querySelectorAll(".nav-item")];
const toast = document.querySelector("#appToast");
const chatScroll = document.querySelector("#chatScroll");
const chatForm = document.querySelector("#chatForm");
const chatInput = document.querySelector("#chatInput");
const summaryCard = document.querySelector(".summary-card");
const phoneWrap = document.querySelector(".phone-wrap");

const diaryBackdrop = document.querySelector("#diaryBackdrop");
const diaryDetail = document.querySelector("#diaryDetail");
const closeDiary = document.querySelector("#closeDiary");

const apiBackdrop = document.querySelector("#apiBackdrop");
const apiSheet = document.querySelector("#apiSheet");
const closeApi = document.querySelector("#closeApi");
const saveApi = document.querySelector("#saveApi");
const testApi = document.querySelector("#testApi");

let currentView = "auth";
let currentAuthMode = "login";
let toastTimer;

const authCopy = {
  login: {
    headline: "把一天，<br /><em>说给一页听。</em>",
    subtitle: "聊几句，剩下的交给 AI。听懂情绪，梳理片段，把今天留成只属于你的一页。",
  },
  register: {
    headline: "从今天起，<br /><em>把日子留在这里。</em>",
    subtitle: "你的故事只属于你。我们会用你选择的 AI，帮你整理每一天，也帮你重新看见自己。",
  },
};

function syncNavVisibility() {
  const sheetIsOpen = Boolean(document.querySelector(".sheet-backdrop.is-open"));
  const shouldHide = currentView === "auth" || sheetIsOpen;
  bottomNav.classList.toggle("is-hidden", shouldHide);
}

function syncReviewNav() {
  screenLinks.forEach((link) => {
    const matchesScreen = link.dataset.screen === currentView;
    const matchesAuth =
      currentView !== "auth" || link.dataset.authTarget === currentAuthMode;
    link.classList.toggle("is-active", matchesScreen && matchesAuth);
  });
}

function setAuthMode(mode) {
  currentAuthMode = mode;
  authScreen.dataset.authMode = mode;

  authPanels.forEach((panel) => {
    panel.hidden = panel.dataset.authPanel !== mode;
  });

  authTabs.forEach((tab) => {
    tab.classList.toggle("is-active", tab.dataset.authTarget === mode);
  });

  const headline = document.querySelector("#authHeadline");
  const subtitle = document.querySelector("#authSubtitle");
  headline.innerHTML = authCopy[mode].headline;
  subtitle.textContent = authCopy[mode].subtitle;

  syncReviewNav();
}

function showScreen(view, authMode = currentAuthMode) {
  closeAllSheets(true);
  currentView = view;

  screens.forEach((screen) => {
    screen.classList.toggle("is-active", screen.dataset.view === view);
  });

  navItems.forEach((item) => {
    item.classList.toggle("is-active", item.dataset.screen === view);
  });

  phone.classList.toggle("is-dark", view === "auth");

  if (view === "auth") {
    setAuthMode(authMode);
  } else {
    syncReviewNav();
  }

  syncNavVisibility();
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 2200);
}

function fitDesktopPreview() {
  if (window.innerWidth < 900) {
    phoneWrap.style.removeProperty("--phone-scale");
    return;
  }

  const stage = document.querySelector(".preview-stage");
  const stageWidth = stage.clientWidth;
  const widthScale = (stageWidth - 54) / 434;
  const heightScale = (window.innerHeight - 100) / 888;
  const scale = Math.min(1, widthScale, heightScale);
  phoneWrap.style.setProperty("--phone-scale", Math.max(0.58, scale).toFixed(3));
}

function openSheet(backdrop, sheet) {
  closeAllSheets(true);
  backdrop.hidden = false;
  sheet.setAttribute("aria-hidden", "false");

  window.requestAnimationFrame(() => {
    backdrop.classList.add("is-open");
    sheet.classList.add("is-open");
    syncNavVisibility();
  });
}

function closeSheet(backdrop, sheet, immediate = false) {
  backdrop.classList.remove("is-open");
  sheet.classList.remove("is-open");
  sheet.setAttribute("aria-hidden", "true");
  syncNavVisibility();

  if (immediate) {
    backdrop.hidden = true;
    return;
  }

  window.setTimeout(() => {
    if (!backdrop.classList.contains("is-open")) {
      backdrop.hidden = true;
    }
  }, 360);
}

function closeAllSheets(immediate = false) {
  closeSheet(diaryBackdrop, diaryDetail, immediate);
  closeSheet(apiBackdrop, apiSheet, immediate);
}

function buildMessageRow(role, text, time = "刚刚") {
  const row = document.createElement("div");
  row.className = `message-row ${role}`;

  if (role === "ai") {
    const mark = document.createElement("span");
    mark.className = "ai-mark";
    mark.innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#i-leaf"></use></svg>';
    row.appendChild(mark);
  }

  const stack = document.createElement("div");
  stack.className = "message-stack";

  const bubble = document.createElement("div");
  bubble.className = `bubble ${role === "ai" ? "bubble-ai" : "bubble-user"}`;

  if (role === "ai") {
    const kicker = document.createElement("p");
    kicker.className = "message-kicker";
    kicker.textContent = "一页";
    bubble.appendChild(kicker);
  }

  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  bubble.appendChild(paragraph);

  const timestamp = document.createElement("span");
  timestamp.className = "message-time";
  timestamp.textContent = time;

  stack.append(bubble, timestamp);
  row.appendChild(stack);
  return row;
}

function insertChatNode(node) {
  chatScroll.insertBefore(node, summaryCard);
  window.requestAnimationFrame(() => {
    chatScroll.scrollTop = chatScroll.scrollHeight;
  });
}

document.addEventListener("click", (event) => {
  const authTrigger = event.target.closest("[data-auth-target]");
  if (authTrigger) {
    showScreen("auth", authTrigger.dataset.authTarget);
    return;
  }

  const screenTrigger = event.target.closest("[data-screen]");
  if (screenTrigger) {
    showScreen(screenTrigger.dataset.screen);
    return;
  }

  const fillTrigger = event.target.closest("[data-fill]");
  if (fillTrigger) {
    chatInput.value = fillTrigger.dataset.fill;
    chatInput.focus();
    return;
  }

  const diaryTrigger = event.target.closest("[data-open-diary]");
  if (diaryTrigger) {
    openSheet(diaryBackdrop, diaryDetail);
    return;
  }

  const apiTrigger = event.target.closest(".js-open-api");
  if (apiTrigger) {
    openSheet(apiBackdrop, apiSheet);
    return;
  }

  const soonTrigger = event.target.closest("[data-soon]");
  if (soonTrigger) {
    showToast(`${soonTrigger.dataset.soon}：设计预览中，暂未接入功能`);
  }
});

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = chatInput.value.trim();

  if (!text) {
    chatInput.focus();
    showToast("先写下一件今天发生的小事吧");
    return;
  }

  insertChatNode(buildMessageRow("user", text));
  chatInput.value = "";

  const typingRow = document.createElement("div");
  typingRow.className = "message-row ai";
  typingRow.innerHTML = `
    <span class="ai-mark" aria-hidden="true">
      <svg class="icon"><use href="#i-leaf"></use></svg>
    </span>
    <div class="message-stack">
      <div class="bubble bubble-ai typing-bubble" aria-label="正在整理">
        <i></i><i></i><i></i>
      </div>
    </div>
  `;

  window.setTimeout(() => insertChatNode(typingRow), 360);
  window.setTimeout(() => {
    typingRow.remove();
    insertChatNode(
      buildMessageRow(
        "ai",
        "我都记下了。等今天结束，我会把这些片段整理成属于你今天的一页。"
      )
    );
  }, 1450);
});

[diaryBackdrop, apiBackdrop].forEach((backdrop) => {
  backdrop.addEventListener("click", () => {
    closeAllSheets();
  });
});

closeDiary.addEventListener("click", () => closeSheet(diaryBackdrop, diaryDetail));
closeApi.addEventListener("click", () => closeSheet(apiBackdrop, apiSheet));

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeAllSheets();
  }
});

document.querySelectorAll(".provider-card").forEach((card) => {
  card.addEventListener("click", () => {
    document.querySelectorAll(".provider-card").forEach((item) => {
      item.classList.remove("is-selected");
      item.setAttribute("aria-checked", "false");
    });
    card.classList.add("is-selected");
    card.setAttribute("aria-checked", "true");
  });
});

testApi.addEventListener("click", () => {
  showToast("连接测试：设计预览不会发起真实 API 请求");
});

saveApi.addEventListener("click", () => {
  closeSheet(apiBackdrop, apiSheet);
  showToast("API 设置已保存（设计演示）");
});

document.querySelectorAll('form[data-auth-panel]').forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const isRegister = form.dataset.authPanel === "register";
    showScreen("chat");
    showToast(isRegister ? "第一页已经为你留好啦" : "欢迎回来，夏知");
  });
});

showScreen("auth", "login");
fitDesktopPreview();

window.addEventListener("resize", fitDesktopPreview);
