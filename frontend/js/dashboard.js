const charts = {
  scatter3d: null,
  parallel: null,
  bubble: null,
  radar: null,
  heatmap: null,
  sankey: null,
};

let autoRotate3D = true;

const SANKEY_NODE_COLORS = {
  女性: "#ec4899",
  男性: "#2563eb",
  不吸烟: "#0d9488",
  吸烟: "#ea580c",
  胆固醇正常: "#059669",
  胆固醇偏高: "#d97706",
  胆固醇很高: "#b91c1c",
  规律运动: "#0284c7",
  缺乏运动: "#7c3aed",
  未患病: "#10b981",
  患心血管疾病: "#dc2626",
};

function initCharts() {
  charts.scatter3d = echarts.init(document.getElementById("chart-3d"));
  charts.parallel = echarts.init(document.getElementById("chart-parallel"));
  charts.bubble = echarts.init(document.getElementById("chart-bubble"));
  charts.radar = echarts.init(document.getElementById("chart-radar"));
  charts.heatmap = echarts.init(document.getElementById("chart-heatmap"));
  charts.sankey = echarts.init(document.getElementById("chart-sankey"));

  // 热力图点击联动全局筛选
  charts.heatmap.on("click", (params) => {
    if (!params.data) return;
    const xLabels = charts.heatmap.getOption().xAxis[0].data;
    const yLabels = charts.heatmap.getOption().yAxis[0].data;
    const ageGroup = xLabels[params.data[0]];
    const bpLevel = yLabels[params.data[1]];
    document.getElementById("f-age-group").value = ageGroup;
    document.getElementById("f-bp-level").value = bpLevel;
    showToast(`已联动筛选：${ageGroup} × ${bpLevel}`, "info");
    loadDashboard();
  });

  window.addEventListener("resize", () => {
    Object.values(charts).forEach((c) => c && c.resize());
  });
}

function getFilterQuery() {
  const params = new URLSearchParams();
  const map = {
    gender: "f-gender",
    age_group: "f-age-group",
    bp_level: "f-bp-level",
    cholesterol: "f-chol",
    smoke: "f-smoke",
    cardio: "f-cardio",
  };
  Object.entries(map).forEach(([key, id]) => {
    const val = document.getElementById(id).value;
    if (val !== "") params.set(key, val);
  });
  params.set("sample_size", "1200");
  return params.toString();
}

async function loadDashboard() {
  try {
    const qs = getFilterQuery();
    const data = await apiFetch(`/api/analytics/dashboard?${qs}`);
    renderKPIs(data.overview, data.data_version);
    renderScatter3D(data.scatter_3d);
    renderParallel(data.parallel);
    renderBubble(data.bubble);
    renderRadar(data.radar);
    renderHeatmap(data.heatmap);
    renderSankey(data.sankey);
  } catch (err) {
    showToast(`加载大屏数据失败：${err.message}`, "error");
  }
}

function renderKPIs(ov, version) {
  document.getElementById("kpi-total").textContent = ov.total_count.toLocaleString();
  document.getElementById("kpi-version").textContent = `实时同步版本 v${version || 1}`;
  document.getElementById("kpi-disease-rate").textContent = `${ov.disease_rate}%`;
  document.getElementById("kpi-disease-count").textContent = `患病样本：${ov.disease_count.toLocaleString()} 人`;
  document.getElementById("kpi-ap-hi").textContent = `${ov.avg_ap_hi} mmHg`;
  document.getElementById("kpi-age-bmi").textContent = `平均年龄 ${ov.avg_age} 岁 | 平均 BMI ${ov.avg_bmi}`;
  document.getElementById("kpi-high-risk-rate").textContent = `${ov.high_risk_rate}%`;
  document.getElementById("kpi-high-risk-count").textContent = `高风险样本：${ov.high_risk_count.toLocaleString()} 人`;
}

function renderScatter3D(rows) {
  const healthy = rows.filter((r) => r[3] === 0);
  const disease = rows.filter((r) => r[3] === 1);
  const cholText = { 1: "正常", 2: "偏高", 3: "远高于正常" };

  charts.scatter3d.setOption({
    tooltip: {
      formatter: (p) => {
        const d = p.value;
        return `
          <b>${p.seriesName}</b>（ID: ${d[6]}）<br/>
          年龄：${d[0]} 岁<br/>
          收缩压：${d[1]} mmHg<br/>
          BMI：${d[2]}<br/>
          胆固醇：${cholText[d[4]] || d[4]}<br/>
          模型风险分：<b>${d[5]}%</b>
        `;
      },
    },
    legend: {
      top: 4,
      data: ["未患病", "患心血管疾病"],
      textStyle: { fontWeight: 600, color: "#0f172a" },
    },
    xAxis3D: { name: "年龄(岁)", type: "value", min: 25, max: 70 },
    yAxis3D: { name: "收缩压", type: "value", min: 80, max: 210 },
    zAxis3D: { name: "BMI", type: "value", min: 15, max: 45 },
    grid3D: {
      boxWidth: 105,
      boxDepth: 85,
      boxHeight: 75,
      axisLine: { lineStyle: { color: "#475569" } },
      axisPointer: { lineStyle: { color: "#2563eb" } },
      viewControl: {
        autoRotate: autoRotate3D,
        autoRotateSpeed: 8,
        distance: 215,
      },
    },
    series: [
      {
        name: "未患病",
        type: "scatter3D",
        data: healthy,
        symbolSize: (val) => 4 + val[4] * 2.6,
        itemStyle: { color: "#0284c7", opacity: 0.78 },
      },
      {
        name: "患心血管疾病",
        type: "scatter3D",
        data: disease,
        symbolSize: (val) => 4 + val[4] * 2.6,
        itemStyle: { color: "#dc2626", opacity: 0.82 },
      },
    ],
  }, true);
}

function renderParallel(rows) {
  const healthy = rows.filter((r) => r[7] === 0);
  const disease = rows.filter((r) => r[7] === 1);

  charts.parallel.setOption({
    legend: {
      top: 4,
      data: ["未患病", "患心血管疾病"],
      textStyle: { fontWeight: 600, color: "#0f172a" },
    },
    parallelAxis: [
      { dim: 0, name: "年龄(岁)", min: 28, max: 68 },
      { dim: 1, name: "BMI", min: 15, max: 45 },
      { dim: 2, name: "收缩压", min: 80, max: 210 },
      { dim: 3, name: "舒张压", min: 50, max: 130 },
      { dim: 4, name: "胆固醇", type: "category", data: [1, 2, 3] },
      { dim: 5, name: "血糖", type: "category", data: [1, 2, 3] },
      { dim: 6, name: "运动(0/1)", type: "category", data: [0, 1] },
    ],
    parallel: {
      left: "6%",
      right: "8%",
      bottom: "10%",
      top: "18%",
      parallelAxisDefault: {
        nameTextStyle: { fontSize: 12, fontWeight: 700, color: "#1e293b" },
        axisLine: { lineStyle: { color: "#64748b" } },
      },
    },
    series: [
      {
        name: "未患病",
        type: "parallel",
        lineStyle: { width: 1.2, opacity: 0.28, color: "#0284c7" },
        data: healthy,
      },
      {
        name: "患心血管疾病",
        type: "parallel",
        lineStyle: { width: 1.2, opacity: 0.3, color: "#dc2626" },
        data: disease,
      },
    ],
  }, true);
}

function renderBubble(rows) {
  const healthy = rows.filter((r) => r[3] === 0);
  const disease = rows.filter((r) => r[3] === 1);
  const cholText = { 1: "正常", 2: "偏高", 3: "远高于正常" };
  const shapeMap = { 1: "circle", 2: "triangle", 3: "diamond" };

  const formatData = (list) =>
    list.map((d) => ({
      value: d,
      symbol: shapeMap[d[4]] || "circle",
    }));

  charts.bubble.setOption({
    tooltip: {
      formatter: (p) => {
        const d = p.value;
        return `
          <b>${p.seriesName}</b>（ID: ${d[6]}）<br/>
          血压：${d[0]} / ${d[1]} mmHg<br/>
          BMI：${d[2]}<br/>
          年龄：${d[5]} 岁<br/>
          胆固醇：${cholText[d[4]] || d[4]}
        `;
      },
    },
    legend: {
      top: 4,
      data: ["未患病", "患心血管疾病"],
      textStyle: { fontWeight: 600, color: "#0f172a" },
    },
    grid: { left: 54, right: 24, top: 44, bottom: 52 },
    dataZoom: [
      { type: "inside" },
      { type: "slider", height: 18, bottom: 8 },
    ],
    xAxis: {
      name: "收缩压(mmHg)",
      nameLocation: "middle",
      nameGap: 24,
      min: 80,
      max: 210,
      splitLine: { lineStyle: { color: "#e2e8f0" } },
    },
    yAxis: {
      name: "舒张压(mmHg)",
      min: 45,
      max: 135,
      splitLine: { lineStyle: { color: "#e2e8f0" } },
    },
    series: [
      {
        name: "未患病",
        type: "scatter",
        data: formatData(healthy),
        symbolSize: (val) => Math.max(6, Math.min(24, (val[2] - 14) * 0.85)),
        itemStyle: { color: "rgba(2, 132, 199, 0.65)", borderColor: "#0369a1", borderWidth: 1 },
      },
      {
        name: "患心血管疾病",
        type: "scatter",
        data: formatData(disease),
        symbolSize: (val) => Math.max(6, Math.min(24, (val[2] - 14) * 0.85)),
        itemStyle: { color: "rgba(220, 38, 38, 0.65)", borderColor: "#991b1b", borderWidth: 1 },
      },
    ],
  }, true);
}

function renderRadar(radar) {
  charts.radar.setOption({
    tooltip: { trigger: "item" },
    legend: {
      top: 4,
      data: ["健康群体均值", "患病群体均值"],
      textStyle: { fontWeight: 600, color: "#0f172a" },
    },
    radar: {
      radius: "66%",
      center: ["50%", "55%"],
      indicator: radar.indicators,
      axisName: { color: "#1e293b", fontWeight: 700, fontSize: 12 },
      splitArea: { areaStyle: { color: ["#f8fafc", "#ffffff"] } },
    },
    series: [
      {
        type: "radar",
        data: [
          {
            name: "健康群体均值",
            value: radar.healthy,
            lineStyle: { color: "#0284c7", width: 2.5 },
            itemStyle: { color: "#0284c7" },
            areaStyle: { color: "rgba(2, 132, 199, 0.22)" },
          },
          {
            name: "患病群体均值",
            value: radar.disease,
            lineStyle: { color: "#dc2626", width: 2.5 },
            itemStyle: { color: "#dc2626" },
            areaStyle: { color: "rgba(220, 38, 38, 0.22)" },
          },
        ],
      },
    ],
  }, true);
}

function renderHeatmap(hm) {
  charts.heatmap.setOption({
    tooltip: {
      formatter: (p) => {
        const d = p.value;
        return `
          <b>${hm.x_labels[d[0]]} × ${hm.y_labels[d[1]]}</b><br/>
          患病率：<b>${d[2]}%</b><br/>
          样本人数：${d[3].toLocaleString()} 人<br/>
          平均 BMI：${d[4]}<br/>
          <span style="color:#64748b;font-size:11px;">点击此格可联动筛选全局</span>
        `;
      },
    },
    grid: { left: 86, right: 20, top: 20, bottom: 56 },
    xAxis: {
      type: "category",
      data: hm.x_labels,
      splitArea: { show: true },
      axisLabel: { color: "#1e293b", fontWeight: 600 },
    },
    yAxis: {
      type: "category",
      data: hm.y_labels,
      splitArea: { show: true },
      axisLabel: { color: "#1e293b", fontWeight: 600 },
    },
    visualMap: {
      min: 0,
      max: 100,
      calculable: true,
      orient: "horizontal",
      left: "center",
      bottom: 4,
      text: ["高患病率(100%)", "低患病率(0%)"],
      inRange: {
        color: ["#eff6ff", "#93c5fd", "#fde047", "#fb923c", "#dc2626"],
      },
    },
    series: [
      {
        name: "患病率",
        type: "heatmap",
        data: hm.data,
        label: {
          show: true,
          formatter: (p) => `${p.value[2]}%`,
          color: "#0f172a",
          fontWeight: 700,
          fontSize: 12,
        },
        emphasis: {
          itemStyle: { shadowBlur: 10, shadowColor: "rgba(15,23,42,0.4)" },
        },
      },
    ],
  }, true);
}

function renderSankey(sk) {
  const coloredNodes = sk.nodes.map((n) => ({
    name: n.name,
    itemStyle: {
      color: SANKEY_NODE_COLORS[n.name] || "#2563eb",
      borderColor: "#ffffff",
      borderWidth: 1,
    },
  }));

  charts.sankey.setOption({
    tooltip: {
      trigger: "item",
      formatter: (p) => {
        if (p.dataType === "edge") {
          return `${p.data.source} → ${p.data.target}<br/>人群数量：<b>${p.data.value.toLocaleString()} 人</b>`;
        }
        return `<b>${p.name}</b>：${(p.value || 0).toLocaleString()} 人`;
      },
    },
    series: [
      {
        type: "sankey",
        left: 16,
        right: 90,
        top: 16,
        bottom: 16,
        nodeWidth: 18,
        nodeGap: 14,
        emphasis: { focus: "adjacency" },
        data: coloredNodes,
        links: sk.links,
        lineStyle: { color: "gradient", curveness: 0.5, opacity: 0.45 },
        label: { color: "#0f172a", fontWeight: 700, fontSize: 12 },
      },
    ],
  }, true);
}

document.addEventListener("DOMContentLoaded", () => {
  initCharts();
  loadDashboard();

  document.getElementById("btn-apply-filter").addEventListener("click", loadDashboard);
  document.getElementById("btn-refresh").addEventListener("click", () => {
    loadDashboard();
    showToast("已重新拉取后台最新数据", "success");
  });

  document.getElementById("btn-reset-filter").addEventListener("click", () => {
    ["f-gender", "f-age-group", "f-bp-level", "f-chol", "f-smoke", "f-cardio"].forEach(
      (id) => (document.getElementById(id).value = "")
    );
    loadDashboard();
  });

  document.getElementById("btn-toggle-rotate").addEventListener("click", (e) => {
    autoRotate3D = !autoRotate3D;
    e.target.textContent = autoRotate3D ? "暂停旋转" : "开启旋转";
    charts.scatter3d.setOption({ grid3D: { viewControl: { autoRotate: autoRotate3D } } });
  });

  // WebSocket 监听后台变更，自动更新大屏全部图表
  connectLiveUpdates((msg) => {
    showToast(`后台数据已变更（${msg.detail || msg.action}），大屏图表自动刷新中...`, "success");
    loadDashboard();
  });
});
