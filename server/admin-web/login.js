const API_BASE = (() => {
  if (window.YIYE_ADMIN_API_BASE) return window.YIYE_ADMIN_API_BASE;
  if (location.pathname.startsWith("/ai-diary/admin")) return "/ai-diary/api/admin-api";
  if (location.pathname.startsWith("/admin-ui")) return "/admin-api";
  return "/ai-diary/api/admin-api";
})();

const els = {
  form: document.querySelector("#loginForm"),
  button: document.querySelector("#loginButton"),
  error: document.querySelector("#loginError"),
  username: document.querySelector("#adminUsername"),
  password: document.querySelector("#adminPassword"),
  togglePassword: document.querySelector("#togglePassword"),
};

function clearStoredAuth() {
  sessionStorage.removeItem("yiye_admin_token");
  sessionStorage.removeItem("yiye_admin_name");
}

async function redirectIfLoggedIn() {
  const token = sessionStorage.getItem("yiye_admin_token");
  if (!token) return;
  try {
    const response = await fetch(`${API_BASE}/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.ok) {
      location.replace("./dashboard.html");
      return;
    }
  } catch {
    // Keep the login form available while the API is temporarily unreachable.
  }
  clearStoredAuth();
}

els.togglePassword.addEventListener("click", () => {
  const showing = els.password.type === "text";
  els.password.type = showing ? "password" : "text";
  els.togglePassword.textContent = showing ? "显示" : "隐藏";
});

els.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  els.error.textContent = "";
  els.button.disabled = true;
  els.button.firstChild.textContent = "正在验证… ";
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

    sessionStorage.setItem("yiye_admin_token", data.token);
    sessionStorage.setItem("yiye_admin_name", data.name);
    location.assign("./dashboard.html");
  } catch (error) {
    els.error.textContent = error.message;
    els.password.select();
  } finally {
    els.button.disabled = false;
    els.button.firstChild.textContent = "进入运营后台 ";
  }
});

redirectIfLoggedIn();
