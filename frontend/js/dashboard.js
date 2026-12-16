const charts = {
  scatter3d: null,
  parallel: null,
  bubble: null,
  radar: null,
  heatmap: null,
  heatmapTrend: null,
  sankey: null,
  explorer: null,
};

let explorerRows = [];
let preserveTrendOnNextDashboardLoad = false;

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
  const darkTheme = {
    backgroundColor: "transparent",
    textStyle: { color: "#cbd5e1" },
    tooltip: { backgroundColor: "#101d2e", borderColor: "#334155", textStyle: { color: "#e5edf7" } },
  };
  charts.scatter3d = echarts.init(document.getElementById("chart-3d"), darkTheme);
  charts.parallel = echarts.init(document.getElementById("chart-parallel"), darkTheme);
  charts.bubble = echarts.init(document.getElementById("chart-bubble"), darkTheme);
  charts.radar = echarts.init(document.getElementById("chart-radar"), darkTheme);
  charts.heatmap = echarts.init(document.getElementById("chart-heatmap"), darkTheme);
  charts.heatmapTrend = echarts.init(document.getElementById("chart-heatmap-trend"), darkTheme);
  charts.sankey = echarts.init(document.getElementById("chart-sankey"), darkTheme);
  charts.explorer = echarts.init(document.getElementById("chart-explorer"), darkTheme);

  // 热力矩阵点击后联动其他分析图表；趋势折线图保持当前显示，不随热力矩阵点击刷新。
  charts.heatmap.on("click", (params) => {
    const cell = params && (params.value || (params.data && params.data.value) || params.data);
    if (!Array.isArray(cell) || cell.length < 2) return;

    const xLabels = charts.heatmap.getOption().xAxis[0].data;
    const yLabels = charts.heatmap.getOption().yAxis[0].data;
    const ageGroup = xLabels[Number(cell[0])];
    const bpLevel = yLabels[Number(cell[1])];
    if (!ageGroup || !bpLevel) return;

    document.getElementById("f-age-group").value = ageGroup;
    document.getElementById("f-bp-level").value = bpLevel;
    preserveTrendOnNextDashboardLoad = true;
    showToast(`已联动其他图表：${ageGroup} × ${bpLevel}（趋势折线图保持不变）`, "info");
    loadDashboard();
  });

  // 趋势折线图不绑定点击筛选事件。

  // 3D 散点和气泡图点击后按患病状态联动全局筛选
  const linkDiseaseFilter = (params) => {
    const row = params && params.value;
    if (!Array.isArray(row)) return;
    const cardio = Number(row[3]);
    if (![0, 1].includes(cardio)) return;
    document.getElementById("f-cardio").value = String(cardio);
    showToast(`已按散点患病状态筛选：${cardio ? "患病" : "未患病"}人群`, "info");
    loadDashboard();
  };
  charts.scatter3d.on("click", linkDiseaseFilter);
  charts.bubble.on("click", linkDiseaseFilter);
  charts.explorer.on("click", (params) => {
    const row = params && params.value;
    if (!Array.isArray(row)) return;
    document.getElementById("f-cardio").value = String(Number(row[2]));
    showToast(`自定义探索已联动：${Number(row[2]) ? "患病" : "未患病"}人群`, "info");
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
    renderFilterSummary();
    renderScatter3D(data.scatter_3d);
    renderParallel(data.parallel);
    renderBubble(data.bubble);
    renderRadar(data.radar);
    renderHeatmap(data.heatmap);
    if (preserveTrendOnNextDashboardLoad) {
      preserveTrendOnNextDashboardLoad = false;
    } else {
      renderHeatmapTrend(data.heatmap);
    }
    renderSankey(data.sankey);
    explorerRows = data.scatter_3d || [];
    renderExplorer();
    document.getElementById("explore-count").textContent = `当前抽样 ${explorerRows.length.toLocaleString()} 条`;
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




function renderFilterSummary() {
  const labels = {
    "f-gender": { "1": "女性", "2": "男性" },
    "f-age-group": {},
    "f-bp-level": {},
    "f-chol": { "1": "胆固醇正常", "2": "胆固醇偏高", "3": "胆固醇远高于正常" },
    "f-smoke": { "0": "不吸烟", "1": "吸烟" },
    "f-cardio": { "0": "未患病", "1": "患心血管疾病" },
  };
  const ids = ["f-gender", "f-age-group", "f-bp-level", "f-chol", "f-smoke", "f-cardio"];
  const names = {
    "f-gender": "性别", "f-age-group": "年龄段", "f-bp-level": "血压",
    "f-chol": "胆固醇", "f-smoke": "吸烟史", "f-cardio": "患病状态",
  };
  const active = ids.map((id) => {
    const el = document.getElementById(id);
    if (!el.value) return null;
    const valueLabel = labels[id][el.value] || el.options[el.selectedIndex]?.text || el.value;
    return `${names[id]}：${valueLabel}`;
  }).filter(Boolean);
  const container = document.getElementById("filter-summary");
  container.replaceChildren();
  const label = document.createElement("span");
  label.className = "filter-summary-label";
  label.textContent = "当前范围";
  container.appendChild(label);
  if (!active.length) {
    const chip = document.createElement("span");
    chip.className = "filter-chip is-default";
    chip.textContent = "全部样本";
    container.appendChild(chip);
    return;
  }
  active.forEach((item) => {
    const chip = document.createElement("span");
    chip.className = "filter-chip";
    chip.textContent = item;
    container.appendChild(chip);
  });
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
      textStyle: { fontWeight: 600, color: "#e5edf7" },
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
      textStyle: { fontWeight: 600, color: "#e5edf7" },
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
        nameTextStyle: { fontSize: 12, fontWeight: 700, color: "#cbd5e1" },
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
      textStyle: { fontWeight: 600, color: "#e5edf7" },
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
      splitLine: { lineStyle: { color: "rgba(148,163,184,.16)" } },
    },
    yAxis: {
      name: "舒张压(mmHg)",
      min: 45,
      max: 135,
      splitLine: { lineStyle: { color: "rgba(148,163,184,.16)" } },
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
      textStyle: { fontWeight: 600, color: "#e5edf7" },
    },
    radar: {
      radius: "66%",
      center: ["50%", "55%"],
      indicator: radar.indicators,
      axisName: { color: "#cbd5e1", fontWeight: 700, fontSize: 12 },
      splitArea: { areaStyle: { color: ["#1b2a40", "#142135"] } },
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
  const rates = (hm.data || []).map((d) => Number(d[2])).filter((v) => Number.isFinite(v));
  const minRate = rates.length ? Math.min(...rates) : 0;
  const maxRate = rates.length ? Math.max(...rates) : 100;
  const scaleMin = Math.max(0, Math.floor(minRate / 5) * 5 - 5);
  const scaleMax = Math.min(100, Math.max(scaleMin + 10, Math.ceil(maxRate / 5) * 5 + 5));
  const palette = ["#123b5d", "#176f91", "#20a99c", "#a8c94b", "#f2c14e", "#f28b36", "#d9485f"];

  const colorAt = (value) => {
    const ratio = Math.max(0, Math.min(1, (Number(value) - scaleMin) / (scaleMax - scaleMin || 1)));
    const position = ratio * (palette.length - 1);
    const index = Math.min(palette.length - 2, Math.floor(position));
    const mix = position - index;
    const a = palette[index].match(/[a-f\d]{2}/gi).map((v) => parseInt(v, 16));
    const b = palette[index + 1].match(/[a-f\d]{2}/gi).map((v) => parseInt(v, 16));
    const rgb = a.map((v, i) => Math.round(v + (b[i] - v) * mix));
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  };

  // 直接为每个格子着色；不创建 visualMap，因此不会再出现覆盖图表的控制条。
  const coloredData = (hm.data || []).map((d) => ({
    value: d,
    itemStyle: { color: colorAt(d[2]) },
  }));

  charts.heatmap.setOption({
    animationDuration: 550,
    tooltip: {
      confine: true,
      backgroundColor: "#0b1b2d",
      borderColor: "#3c6685",
      textStyle: { color: "#f2f8ff" },
      formatter: (p) => {
        const d = p.value;
        return `
          <div style="font-weight:800;margin-bottom:6px;">${hm.x_labels[d[0]]} × ${hm.y_labels[d[1]]}</div>
          <div>患病率：<b style="color:#ffbd66;font-size:16px;">${d[2]}%</b></div>
          <div>样本人数：${Number(d[3]).toLocaleString()} 人</div>
          <div>平均 BMI：${d[4]}</div>
        `;
      },
    },
    grid: { left: 86, right: 24, top: 22, bottom: 48 },
    xAxis: {
      type: "category",
      data: hm.x_labels,
      splitArea: { show: false },
      axisLine: { lineStyle: { color: "#45617d" } },
      axisTick: { show: false },
      axisLabel: { color: "#d6e5f3", fontWeight: 700, fontSize: 11, margin: 12 },
    },
    yAxis: {
      type: "category",
      data: hm.y_labels,
      splitArea: { show: false },
      axisLine: { lineStyle: { color: "#45617d" } },
      axisTick: { show: false },
      axisLabel: { color: "#d6e5f3", fontWeight: 700, fontSize: 11, margin: 12 },
    },
    // No visualMap: no draggable slider or floating color controller.
    series: [{
      name: "患病率",
      type: "heatmap",
      data: coloredData,
      progressive: 0,
      itemStyle: { borderColor: "#0b1728", borderWidth: 2, borderRadius: 3 },
      label: {
        show: true,
        formatter: (p) => `${p.value[2]}%`,
        color: "#ffffff",
        fontWeight: 800,
        fontSize: 12,
        textBorderColor: "rgba(4,13,24,.78)",
        textBorderWidth: 2,
      },
      emphasis: {
        itemStyle: {
          borderColor: "#ffffff",
          borderWidth: 2,
          shadowBlur: 14,
          shadowColor: "rgba(56,189,248,.55)",
        },
        label: { fontSize: 14, fontWeight: 900 },
      },
    }],
  }, true);

  const minEl = document.getElementById("heatmap-legend-min");
  const maxEl = document.getElementById("heatmap-legend-max");
  if (minEl) minEl.textContent = `${scaleMin}%`;
  if (maxEl) maxEl.textContent = `${scaleMax}%`;
}

function renderHeatmapTrend(hm) {
  if (!charts.heatmapTrend || !hm || !Array.isArray(hm.data)) return;
  const palette = ["#42c8f5", "#36d6ae", "#f5c451", "#fb8b52", "#f16b86", "#a78bfa"];
  const series = (hm.y_labels || []).map((bpLevel, bpIndex) => {
    const rows = hm.x_labels.map((ageGroup, ageIndex) => {
      const cell = hm.data.find((d) => Number(d[0]) === ageIndex && Number(d[1]) === bpIndex);
      return {
        value: cell ? Number(cell[2]) : null,
        ageGroup,
        bpLevel,
        sampleCount: cell ? Number(cell[3]) : 0,
      };
    });
    return {
      name: bpLevel,
      type: "line",
      smooth: 0.28,
      connectNulls: false,
      showSymbol: true,
      symbol: "circle",
      symbolSize: 9,
      data: rows,
      lineStyle: { width: 3, color: palette[bpIndex % palette.length], shadowBlur: 8, shadowColor: palette[bpIndex % palette.length] },
      itemStyle: { color: palette[bpIndex % palette.length], borderColor: "#0b1728", borderWidth: 2 },
      emphasis: { focus: "series", scale: 1.35, itemStyle: { borderColor: "#fff", borderWidth: 2 } },
    };
  });

  charts.heatmapTrend.setOption({
    animationDuration: 550,
    color: palette,
    tooltip: {
      trigger: "axis",
      confine: true,
      backgroundColor: "#0b1b2d",
      borderColor: "#3c6685",
      textStyle: { color: "#f2f8ff" },
      axisPointer: { type: "line", lineStyle: { color: "rgba(148,196,225,.55)", type: "dashed" } },
      formatter: (params) => {
        const ageGroup = params[0] && params[0].axisValue;
        const lines = params.map((p) => {
          const d = p.data || {};
          return `${p.marker}${p.seriesName}：<b>${d.value == null ? "--" : `${d.value}%`}</b> <span style="color:#9bb5ca">(${Number(d.sampleCount || 0).toLocaleString()}人)</span>`;
        });
        return `<b>${ageGroup}</b><br/>${lines.join("<br/>")}<div style="color:#8fb1cb;font-size:11px;margin-top:6px;">点击数据点联动年龄段与血压分级</div>`;
      },
    },
    legend: {
      top: 4,
      type: "scroll",
      textStyle: { color: "#c8d9e9", fontSize: 10 },
      pageTextStyle: { color: "#c8d9e9" },
    },
    grid: { left: 58, right: 24, top: 48, bottom: 54 },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: hm.x_labels,
      axisLine: { lineStyle: { color: "#45617d" } },
      axisTick: { show: false },
      axisLabel: { color: "#c4d6e7", fontSize: 10, interval: 0 },
    },
    yAxis: {
      type: "value",
      name: "患病率（%）",
      min: 0,
      max: 100,
      nameTextStyle: { color: "#9fb6ca", fontSize: 10, padding: [0, 0, 5, 0] },
      axisLabel: { color: "#9fb6ca", formatter: "{value}%" },
      splitLine: { lineStyle: { color: "rgba(148,163,184,.13)", type: "dashed" } },
      axisLine: { show: false },
    },
    series,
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
        label: { color: "#e5edf7", fontWeight: 700, fontSize: 12 },
      },
    ],
  }, true);
}

const EXPLORE_FIELDS = {
  0: { name: "年龄（岁）", value: (r) => r[0] },
  1: { name: "收缩压（mmHg）", value: (r) => r[1] },
  2: { name: "BMI", value: (r) => r[2] },
  3: { name: "患病状态", value: (r) => r[3] },
  4: { name: "胆固醇等级", value: (r) => r[4] },
  5: { name: "模型风险分（%）", value: (r) => r[5] },
};

function renderExplorer() {
  if (!charts.explorer || !explorerRows.length) return;
  const xKey = Number(document.getElementById("explore-x").value);
  const yKey = Number(document.getElementById("explore-y").value);
  const colorKey = Number(document.getElementById("explore-color").value);
  const sizeKey = Number(document.getElementById("explore-size").value);
  const diseaseColors = colorKey === 3;
  const colorValues = [...new Set(explorerRows.map((r) => EXPLORE_FIELDS[colorKey].value(r)))].sort((a,b)=>a-b);
  const palette = diseaseColors ? {0:"#38bdf8",1:"#fb7185"} : {1:"#38bdf8",2:"#fbbf24",3:"#fb7185"};
  const series = colorValues.map((groupValue) => ({
    name: colorKey === 3 ? (groupValue ? "患病" : "未患病") : `胆固醇等级 ${groupValue}`,
    type: "scatter",
    data: explorerRows.filter((r) => EXPLORE_FIELDS[colorKey].value(r) === groupValue).map((r) => ({
      value: [EXPLORE_FIELDS[xKey].value(r), EXPLORE_FIELDS[yKey].value(r), r[3], r[4], r[5], r[6]],
      symbolSize: Math.max(6, Math.min(22, sizeKey === 4 ? 5 + r[4] * 3 : sizeKey === 2 ? r[2] * .45 : 5 + r[5] * .12)),
    })),
    itemStyle: { color: palette[groupValue] || "#a78bfa", opacity: .72, borderColor: "rgba(255,255,255,.45)", borderWidth: .5 },
    emphasis: { focus: "series", itemStyle: { opacity: 1, borderColor: "#fff", borderWidth: 1.5 } },
  }));
  charts.explorer.setOption({
    animationDuration: 450,
    tooltip: { trigger: "item", formatter: (p) => {
      const v=p.value;
      return `<b>${p.seriesName}</b><br/>${EXPLORE_FIELDS[xKey].name}：${v[0]}<br/>${EXPLORE_FIELDS[yKey].name}：${v[1]}<br/>状态：${v[2] ? "患病" : "未患病"}<br/>胆固醇等级：${v[3]}<br/>模型风险分：${v[4]}%<br/>记录 ID：${v[5]}<br/><span style="color:#94a3b8">点击散点可筛选患病状态</span>`;
    }},
    legend: { top: 4, textStyle: { color: "#cbd5e1" } },
    grid: { left: 68, right: 28, top: 48, bottom: 58 },
    xAxis: { name: EXPLORE_FIELDS[xKey].name, nameLocation: "middle", nameGap: 30, axisLabel: {color:"#94a3b8"}, nameTextStyle:{color:"#cbd5e1"}, splitLine:{lineStyle:{color:"rgba(148,163,184,.12)"}}, axisLine:{lineStyle:{color:"#475569"}} },
    yAxis: { name: EXPLORE_FIELDS[yKey].name, nameLocation: "middle", nameGap: 48, axisLabel: {color:"#94a3b8"}, nameTextStyle:{color:"#cbd5e1"}, splitLine:{lineStyle:{color:"rgba(148,163,184,.12)"}}, axisLine:{lineStyle:{color:"#475569"}} },
    dataZoom: [{type:"inside"},{type:"slider",height:14,bottom:8,borderColor:"#334155",textStyle:{color:"#94a3b8"},backgroundColor:"#172338",fillerColor:"rgba(56,189,248,.16)"}],
    series,
  }, true);
}

function exportDashboardReport() {
  const chartIds = ["scatter3d","parallel","bubble","radar","heatmap","heatmapTrend","sankey","explorer"];
  const images = chartIds.map((key) => {
    const chart = charts[key];
    if (!chart) return "";
    const title = ({scatter3d:"3D 生理风险空间分布",parallel:"多因素平行坐标",bubble:"血压-体型气泡图",radar:"人群画像雷达图",heatmap:"年龄与血压患病率热力图",heatmapTrend:"年龄段与血压分级患病率趋势图",sankey:"生活方式与患病流向",explorer:"自定义多维探索"})[key];
    return `<section><h2>${title}</h2><img src="${chart.getDataURL({type:"png",pixelRatio:2,backgroundColor:"#0b1220"})}" /></section>`;
  }).join("");
  const stats = [
    ["筛选样本总量", document.getElementById("kpi-total").textContent],
    ["患病率", document.getElementById("kpi-disease-rate").textContent],
    ["平均收缩压", document.getElementById("kpi-ap-hi").textContent],
    ["高风险样本占比", document.getElementById("kpi-high-risk-rate").textContent],
  ];
  const chips = [...document.querySelectorAll("#filter-summary .filter-chip")].map((e)=>e.textContent).join("；");
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>CardioViz 数据分析报告</title><style>body{font-family:Arial,'Microsoft YaHei',sans-serif;margin:32px;color:#17263b}h1{margin-bottom:4px}p{color:#64748b}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:24px 0}.stat{padding:16px;border:1px solid #dbe5ef;border-radius:12px}.stat b{display:block;font-size:24px;margin-top:8px;color:#1676ad}section{page-break-inside:avoid;margin:28px 0}section img{width:100%;background:#0b1220;border-radius:10px}h2{font-size:18px}@media print{body{margin:15mm}.stats{grid-template-columns:repeat(4,1fr)}}</style><h1>CardioViz 心血管数据分析报告</h1><p>生成时间：${new Date().toLocaleString("zh-CN")}　|　筛选条件：${chips || "全部样本"}</p><div class="stats">${stats.map(([k,v])=>`<div class="stat">${k}<b>${v}</b></div>`).join("")}</div><p>说明：报告内容来自当前页面已加载的后台统计结果和图表。模型风险分仅用于课程项目展示，不构成医学诊断。</p>${images}<script>window.onload=()=>setTimeout(()=>window.print(),500)<\/script></html>`;
  const blob = new Blob([html], {type:"text/html;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href=url; a.download=`CardioViz分析报告_${new Date().toISOString().slice(0,10)}.html`; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
  showToast("分析报告已生成，可用浏览器打开后打印或另存为 PDF", "success", 4500);
}

document.addEventListener("DOMContentLoaded", () => {
  initCharts();
  loadDashboard();

  document.getElementById("btn-apply-filter").addEventListener("click", loadDashboard);
  document.getElementById("btn-explore-update").addEventListener("click", renderExplorer);
  ["explore-x","explore-y","explore-color","explore-size"].forEach((id)=>document.getElementById(id).addEventListener("change",renderExplorer));
  document.getElementById("btn-export-report").addEventListener("click", exportDashboardReport);
  document.getElementById("btn-refresh").addEventListener("click", () => {
    loadDashboard();
    showToast("已重新拉取后台最新数据", "success");
  });

  document.getElementById("btn-reset-filter").addEventListener("click", () => {
    ["f-gender", "f-age-group", "f-bp-level", "f-chol", "f-smoke", "f-cardio"].forEach(
      (id) => (document.getElementById(id).value = "")
    );
    renderFilterSummary();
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
