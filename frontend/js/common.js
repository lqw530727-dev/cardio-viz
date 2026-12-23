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

async function request(path,options={}){
  const res=await fetch(API_BASE+path,{cache:"no-store",...options});
  if(res.ok)return res;
  const detail=(await res.json().catch(()=>({}))).detail;
  const message=Array.isArray(detail)?detail.map(d=>d.msg).join("，"):detail;
  const err=Error(res.status===404?"当前服务没有此接口，请启动组员的 V2 后端。":message||"请求失败，HTTP "+res.status);
  err.status=res.status;
  throw err;
}
async function apiFetch(path, options) {
  return (await request(path,options)).json();
}
function jsonBody(data,signal) {
  return {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),signal};
}
function chartImage(title,chart) {
  return {title,data_url:chart.getDataURL({type:"png",pixelRatio:2,backgroundColor:panelColor()})};
}
async function exportPdf(path,body,filename,valid=()=>true) {
  const response=await request("/api/export/"+path+"-pdf",jsonBody({...body,filename}));
  const file=await response.blob();
  if(await file.slice(0,5).text()!=="%PDF-")throw Error("后台未返回有效的 PDF 文件");
  if(!valid())return showToast("内容已更改，本次报告已取消，请重新导出。");
  downloadBlob(file,filename);
  showToast("已生成 "+filename,"success");
}

function connectLiveUpdates(onDataChanged) {
  const dot = document.getElementById("ws-dot");
  const text = document.getElementById("ws-text");

  let offline=false;
  function connect() {
    let ws;
    try {
      ws = new WebSocket(`${WS_BASE}/ws/updates`);
    } catch (_) {
      return;
    }

    ws.onopen = () => {
      if (dot) dot.classList.add("connected");
      if (text) text.textContent = "实时同步已连接";
      if(offline)onDataChanged?.({action:"reconnect"});
      offline=false;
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
      offline=true;
      if (dot) dot.classList.remove("connected");
      if (text) text.textContent = "同步重连中";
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
  const isDarkDashboard = isDark();
  const url = chartInstance.getDataURL({
    type: "png",
    pixelRatio: 2,
    backgroundColor: isDarkDashboard ? "#0b1220" : "#ffffff",
  });
  const bytes = Uint8Array.from(atob(url.split(",")[1]), c=>c.charCodeAt(0));
  downloadBlob(new Blob([bytes],{type:"image/png"}),filename+".png");
  showToast("已生成高清图表 "+filename+".png","success");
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
  const key = "cardioviz_welcome_seen_v30";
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

const $ = id=>document.getElementById(id);
const isDark = ()=>document.documentElement.dataset.theme==="dark";
const ink = ()=>isDark()?"#c5d7e9":"#40556c";
const gridColor = ()=> isDark()?"rgba(138,177,209,.18)":"rgba(66,103,138,.34)";
const panelColor = ()=>isDark()?"#112036":"#ffffff";
function plotLabelSize(width, compact = 12) {
  if (width < 390) return compact;
  return width >= 530 && window.innerWidth >= 1721 ? 16 : 14;
}
function downloadBlob(blob,name) {
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob); a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
let themeFrame;
function setTheme(value) {
  const root=document.documentElement;
  root.classList.add("theme-switching");
  root.dataset.theme=value==="light"?"light":"dark";
  cancelAnimationFrame(themeFrame);
  themeFrame=requestAnimationFrame(()=>{
    themeFrame=requestAnimationFrame(()=>root.classList.remove("theme-switching"));
  });
  $("theme-switch").innerHTML=isDark()?"☼　浅色":"☾　深色";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content",panelColor());
  window.dispatchEvent(new Event("themechange"));
}
setTheme(document.documentElement.dataset.theme);
$("theme-switch").onclick=()=>{
  setTheme(isDark()?"light":"dark");
  try{localStorage.setItem("cv-theme",document.documentElement.dataset.theme)}catch{}
};
window.addEventListener("storage",e=>{
  if(e.key==="cv-theme"||e.key===null)setTheme(e.newValue);
});

window.addEventListener("pageshow",e=>{
  if(!e.persisted)return;
  try { setTheme(localStorage.getItem("cv-theme")) } catch {}
});
