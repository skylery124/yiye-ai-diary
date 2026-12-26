(function () {
  const params = new URLSearchParams(window.location.search);
  const override = params.get("api");
  const local =
    ["127.0.0.1", "localhost"].includes(window.location.hostname) &&
    ["4173", "5173", "5500", "8080"].includes(window.location.port);
  const defaultApi = local
    ? "http://127.0.0.1:8000/v1"
    : "https://47.118.55.141/ai-diary/api/v1";

  window.YIYE_CONFIG = {
    apiBase: (override || defaultApi).replace(/\/+$/, ""),
    appVersion: "1.6.0",
    buildChannel: local ? "local" : "production",
    showMemorySummary: true,
    showMemoryBook: true,
  };
})();
