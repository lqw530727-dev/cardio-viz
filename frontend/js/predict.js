const pCharts = {
  gauge: null,
  shap: null,
  radar: null,
};

let cohortRadar = null;

function initPredictCharts() {
  pCharts.gauge = echarts.init(document.getElementById("chart-gauge"));
  // 首次进入页面展示 0.00% 的仪表盘占位，不代表真实预测结果。
  pCharts.gauge.setOption({
    series: [{
      type: "gauge",
      startAngle: 200,
      endAngle: -20,
      min: 0,
      max: 100,
      progress: { show: true, width: 16 },
      axisLine: {
        lineStyle: {
          width: 16,
          color: [
            [0.35, "#0d9488"],
            [0.65, "#d97706"],
            [1, "#dc2626"],
          ],
        },
      },
      pointer: { itemStyle: { color: "#0f172a" } },
      axisTick: { show: false },
      splitLine: { length: 10, lineStyle: { width: 2, color: "#64748b" } },
      axisLabel: { distance: 20, color: "#475569", fontSize: 11 },
      detail: {
        valueAnimation: false,
        formatter: () => "0.00%",
        color: "#0d9488",
        fontSize: 28,
        fontWeight: 800,
        offsetCenter: [0, "55%"],
      },
      data: [{ value: 0, name: "患病概率" }],
      title: { offsetCenter: [0, "82%"], fontSize: 13, color: "#475569", fontWeight: 600 },
    }],
  });
  pCharts.shap = echarts.init(document.getElementById("chart-shap"));
  pCharts.radar = echarts.init(document.getElementById("chart-user-radar"));
  window.addEventListener("resize", () => {
    Object.values(pCharts).forEach((c) => c && c.resize());
  });
}

async function loadCohortBaseline() {
  try {
    const data = await apiFetch("/api/analytics/dashboard?sample_size=200");
    cohortRadar = data.radar;
  } catch (_) {}
}

function setPreset(type) {
  if (type === "low") {
    document.getElementById("p-age").value = 34;
    document.getElementById("p-gender").value = 1;
    document.getElementById("p-height").value = 165;
    document.getElementById("p-weight").value = 56;
    document.getElementById("p-ap-hi").value = 112;
    document.getElementById("p-ap-lo").value = 72;
    document.getElementById("p-chol").value = 1;
    document.getElementById("p-gluc").value = 1;
    document.getElementById("p-smoke").value = 0;
    document.getElementById("p-alco").value = 0;
    document.getElementById("p-active").value = 1;
  } else {
    document.getElementById("p-age").value = 62;
    document.getElementById("p-gender").value = 2;
    document.getElementById("p-height").value = 170;
    document.getElementById("p-weight").value = 92;
    document.getElementById("p-ap-hi").value = 168;
    document.getElementById("p-ap-lo").value = 104;
    document.getElementById("p-chol").value = 3;
    document.getElementById("p-gluc").value = 2;
    document.getElementById("p-smoke").value = 1;
    document.getElementById("p-alco").value = 1;
    document.getElementById("p-active").value = 0;
  }
  runPrediction();
}

async function runPrediction(evt) {
  if (evt) evt.preventDefault();

  const payload = {
    age_years: Number(document.getElementById("p-age").value),
    gender: Number(document.getElementById("p-gender").value),
    height: Number(document.getElementById("p-height").value),
    weight: Number(document.getElementById("p-weight").value),
    ap_hi: Number(document.getElementById("p-ap-hi").value),
    ap_lo: Number(document.getElementById("p-ap-lo").value),
    cholesterol: Number(document.getElementById("p-chol").value),
    gluc: Number(document.getElementById("p-gluc").value),
    smoke: Number(document.getElementById("p-smoke").value),
    alco: Number(document.getElementById("p-alco").value),
    active: Number(document.getElementById("p-active").value),
    save_to_db: document.getElementById("p-save-db").checked,
  };

  if (payload.ap_hi <= payload.ap_lo) {
    showToast("收缩压（高压）必须大于舒张压（低压）！", "error");
    return;
  }

  const btn = document.getElementById("btn-predict");
  btn.disabled = true;
  btn.textContent = "模型分析中，请稍候...";

  try {
    const res = await apiFetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderPredictResult(res);
    if (res.saved_record_id) {
      showToast(`预测完成并已入库（ID #${res.saved_record_id}），大屏已实时刷新`, "success");
    }
  } catch (err) {
    showToast(`预测失败：${err.message}`, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span aria-hidden="true">⌁</span> 开始风险预测';
  }
}

function renderPredictResult(res) {
  const prob = res.risk_probability;
  const dm = res.derived_metrics;

  const levelEl = document.getElementById("res-level");
  const levelClass = prob < 35 ? "badge-teal" : prob < 65 ? "badge-warn" : "badge-danger";
  levelEl.innerHTML = `<span class="badge ${levelClass}" style="font-size:15px; padding:4px 12px;">${res.risk_level} (${prob}%)</span>`;

  document.getElementById("res-bp").innerHTML = `<span class="badge ${bpBadgeClass(dm.bp_level)}" style="font-size:14px;">${dm.bp_level}</span>`;
  document.getElementById("res-bmi").textContent = `${dm.bmi} (${dm.bmi_status})`;
  document.getElementById("res-pp").textContent = `${dm.pulse_pressure} mmHg`;

  document.getElementById("saved-tip").textContent = res.saved_record_id
    ? `本次记录已存入数据库（ID #${res.saved_record_id}），大屏可视化已自动更新`
    : "当前为实时试算模式（勾选左侧选项可一键入库并联动更新大屏）";

  // 1. 风险概率仪表盘
  pCharts.gauge.setOption({
    series: [
      {
        type: "gauge",
        startAngle: 200,
        endAngle: -20,
        min: 0,
        max: 100,
        progress: { show: true, width: 16 },
        axisLine: {
          lineStyle: {
            width: 16,
            color: [
              [0.35, "#0d9488"],
              [0.65, "#d97706"],
              [1, "#dc2626"],
            ],
          },
        },
        pointer: { itemStyle: { color: "#0f172a" } },
        axisTick: { show: false },
        splitLine: { length: 10, lineStyle: { width: 2, color: "#64748b" } },
        axisLabel: { distance: 20, color: "#475569", fontSize: 11 },
        detail: {
          valueAnimation: true,
          formatter: (value) => `${Number(value).toFixed(2)}%`,
          color: prob < 35 ? "#0d9488" : prob < 65 ? "#d97706" : "#dc2626",
          fontSize: 28,
          fontWeight: 800,
          offsetCenter: [0, "55%"],
        },
        data: [{ value: prob, name: "患病概率" }],
        title: { offsetCenter: [0, "82%"], fontSize: 13, color: "#475569", fontWeight: 600 },
      },
    ],
  }, true);

  // 2. SHAP 特征贡献正负条形图
  const items = [...res.shap_contributions].reverse();
  pCharts.shap.setOption({
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (arr) => {
        const idx = arr[0].dataIndex;
        const it = items[idx];
        return `<b>${it.label}</b>（当前值：${it.value}）<br/>SHAP 贡献：<b>${it.shap_value > 0 ? "+" : ""}${it.shap_value}</b>（${it.direction}）`;
      },
    },
    grid: { left: 115, right: 32, top: 16, bottom: 28 },
    xAxis: {
      type: "value",
      name: "SHAP 贡献值",
      nameLocation: "middle",
      nameGap: 18,
      splitLine: { lineStyle: { color: "#e2e8f0" } },
    },
    yAxis: {
      type: "category",
      data: items.map((x) => x.label),
      axisLabel: { color: "#1e293b", fontWeight: 600, fontSize: 12 },
    },
    series: [
      {
        type: "bar",
        barWidth: 18,
        data: items.map((x) => ({
          value: x.shap_value,
          itemStyle: {
            color: x.shap_value >= 0 ? "#dc2626" : "#0d9488",
            borderRadius: x.shap_value >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4],
          },
        })),
        label: {
          show: true,
          position: "right",
          formatter: (p) => (p.value > 0 ? `+${p.value}` : `${p.value}`),
          fontSize: 11,
          fontWeight: 700,
          color: "#0f172a",
        },
      },
    ],
  }, true);

  // 3. 个人 vs 人群均值 6 维对比雷达图
  const indicators = cohortRadar
    ? cohortRadar.indicators
    : [
        { name: "年龄(岁)", max: 75 },
        { name: "BMI", max: 40 },
        { name: "收缩压", max: 180 },
        { name: "舒张压", max: 110 },
        { name: "胆固醇等级", max: 3 },
        { name: "血糖等级", max: 3 },
      ];

  const radarData = [
    {
      name: "当前预测个体",
      value: res.radar_profile,
      lineStyle: { color: "#7c3aed", width: 3 },
      itemStyle: { color: "#7c3aed" },
      areaStyle: { color: "rgba(124, 58, 237, 0.25)" },
    },
  ];
  if (cohortRadar) {
    radarData.push(
      {
        name: "健康群体均值",
        value: cohortRadar.healthy,
        lineStyle: { color: "#0284c7", width: 2, type: "dashed" },
        itemStyle: { color: "#0284c7" },
      },
      {
        name: "患病群体均值",
        value: cohortRadar.disease,
        lineStyle: { color: "#dc2626", width: 2, type: "dashed" },
        itemStyle: { color: "#dc2626" },
      }
    );
  }

  pCharts.radar.setOption({
    tooltip: { trigger: "item" },
    legend: { top: 4, textStyle: { fontWeight: 600, color: "#0f172a" } },
    radar: {
      radius: "64%",
      center: ["50%", "56%"],
      indicator: indicators,
      axisName: { color: "#1e293b", fontWeight: 700, fontSize: 12 },
    },
    series: [{ type: "radar", data: radarData }],
  }, true);

  // 4. 个性化建议列表
  const listEl = document.getElementById("advice-list");
  listEl.innerHTML = res.advice
    .map(
      (tip, i) =>
        `<li style="border-left-color:${i === 0 && prob >= 65 ? "#dc2626" : "#2563eb"}">${tip}</li>`
    )
    .join("");
}

function updateLiveBmi() {
  const height = Number(document.getElementById("p-height").value) / 100;
  const weight = Number(document.getElementById("p-weight").value);
  const target = document.getElementById("bmi-live");
  if (!height || !weight || height <= 0) { target.textContent = "BMI 实时估算：--"; return; }
  const bmi = (weight / (height * height)).toFixed(1);
  target.textContent = `BMI 实时估算：${bmi} kg/m²`;
}

document.addEventListener("DOMContentLoaded", async () => {
  initPredictCharts();
  await loadCohortBaseline();
  document.getElementById("predict-form").addEventListener("submit", runPrediction);
  document.getElementById("btn-preset-low").addEventListener("click", () => setPreset("low"));
  document.getElementById("btn-preset-high").addEventListener("click", () => setPreset("high"));
  ["p-height","p-weight"].forEach((id)=>document.getElementById(id).addEventListener("input",updateLiveBmi));
  updateLiveBmi();
  connectLiveUpdates(loadCohortBaseline);
  // 首次进入页面保持空白状态；仅在用户提交表单或主动选择示例后执行预测。
});
