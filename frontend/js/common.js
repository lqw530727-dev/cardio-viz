// 自动适配后端地址：由 FastAPI 托管时直接走同源，直接双击 HTML 打开时走 127.0.0.1:8000
const API_BASE =
  window.location.protocol === "file:" || window.location.port === "5500"
    ? "http://127.0.0.1:8000"
    : window.location.origin;

const WS_BASE = API_BASE.replace(/^http/, "ws");

function showToast(message, type = "info", duration = 3200) {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.25s";
    setTimeout(() => el.remove(), 250);
  }, duration);
}

async function apiFetch(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const err = await res.json();
      if (err.detail) {
        msg = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
      }
    } catch (_) {}
    throw new Error(msg);
  }
  return res.json();
}

function connectLiveUpdates(onDataChanged) {
  const dot = document.getElementById("ws-dot");
  const text = document.getElementById("ws-text");

  function connect() {
    let ws;
    try {
      ws = new WebSocket(`${WS_BASE}/ws/updates`);
    } catch (_) {
      return;
    }

    ws.onopen = () => {
      if (dot) dot.classList.add("connected");
      if (text) text.textContent = "后台实时同步已连接";
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.event === "data_changed" && typeof onDataChanged === "function") {
          onDataChanged(msg);
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      if (dot) dot.classList.remove("connected");
      if (text) text.textContent = "实时连接断开，重连中...";
      setTimeout(connect, 3000);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  connect();
}

function exportChartPng(chartInstance, filename) {
  if (!chartInstance) return;
  const isDarkDashboard = document.body.classList.contains("dashboard-page");
  const url = chartInstance.getDataURL({
    type: "png",
    pixelRatio: 2,
    backgroundColor: isDarkDashboard ? "#0b1220" : "#ffffff",
  });
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}.png`;
  a.click();
  showToast(`已导出高清图表：${filename}.png`, "success");
}

function bpBadgeClass(bpLevel) {
  if (bpLevel === "正常") return "badge-teal";
  if (bpLevel === "正常高值") return "badge-safe";
  if (bpLevel === "1级高血压") return "badge-warn";
  return "badge-danger";
}

function riskBadgeClass(score) {
  if (score < 35) return "badge-teal";
  if (score < 65) return "badge-warn";
  return "badge-danger";
}


// CardioViz 2.1 · Welcome cover: show once per browser tab, then remember entry.
(function initWelcomeCover() {
  const cover = document.getElementById("welcome-cover");
  if (!cover) return;
  const key = "cardioviz_welcome_seen_v21";
  let alreadyEntered = false;
  try { alreadyEntered = sessionStorage.getItem(key) === "1"; } catch (_) {}
  const closeCover = () => {
    if (cover.classList.contains("is-leaving")) return;
    try { sessionStorage.setItem(key, "1"); } catch (_) {}
    cover.classList.add("is-leaving");
    window.setTimeout(() => cover.remove(), 800);
  };
  if (alreadyEntered) {
    cover.remove();
    return;
  }
  const enter = document.getElementById("welcome-enter");
  const skip = document.getElementById("welcome-skip");
  if (enter) enter.addEventListener("click", closeCover);
  if (skip) skip.addEventListener("click", closeCover);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && document.body.contains(cover)) closeCover();
  }, { once: true });
})();
