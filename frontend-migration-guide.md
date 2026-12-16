# 参考 `v2_demo.html` 改造正式前端页面的操作指南

> **使用方法**：先将 `v2_demo.html` 放入 `cardio_viz/frontend/`，启动后端后访问 `http://127.0.0.1:8000/v2_demo.html` 查看完整交互效果。确认无误后，按下面 4 步将对应模块代码平滑移植到你和队友的正式页面中，**无需重写现有样式**。

## 一、改造 `manage.html` + `manage.js`（全局筛选统计卡片）

**目标**：把顶部 4 张 KPI 卡片从“仅统计当前页 15 条”升级为“当前筛选条件下的全库统计”。

1. **参考 `v2_demo.html` 位置**：`loadGlobalSummary()` 函数。
2. **改造 `manage.js`**：
   * 找到原本请求 `/api/records` 并渲染顶部统计卡片的代码（原来通常是对 `res.items` 做 `.filter(r => r.cardio === 1).length`）。
   * 直接改为读取后端新返回的 **`res.summary`**：
     * 筛选总人数：`res.summary.total`
     * 患病人数 / 未患病人数：`res.summary.disease_count` / `res.summary.healthy_count`
     * 群体患病率：`res.summary.disease_rate + "%"`
     * 平均风险分：`res.summary.avg_risk_score + "%"`
     * 高风险人数 / 占比：`res.summary.high_risk_count` / `res.summary.high_risk_rate + "%"`
3. **改造 `manage.html`**：把卡片副标题里的“仅统计当前页记录”文案删掉，改为“当前筛选条件全局统计”。

## 二、改造 `index.html` + `dashboard.js`（新增 Gapminder 5 维动态气泡图）

**目标**：在大屏新增“年龄演进 5 维动态气泡图（含轨迹尾迹与自动播放）”，顺便补齐视觉通道标注。

1. **参考 `v2_demo.html` 位置**：`loadGapminder()` 与 `renderGapminder()` 函数。
2. **改造 `index.html`**：
   * 在图表网格中新增一张宽卡片容器（`<div id="chart-gapminder" style="height:440px;"></div>`），卡片头部放一个勾选框 `<input type="checkbox" id="chk-trail" checked /> 显示历史轨迹尾迹`。
   * 副标题显式标注 5 个视觉通道：`X:平均收缩压 | Y:平均BMI | 大小:亚群人数 | 颜色:4种生活方式 | 时间轴:年龄(30–65岁)`。
3. **改造 `dashboard.js`**：
   * `GET /api/analytics/dashboard` 返回体中**已经自带 `data.gapminder`**（无需多发一次请求！），直接在 `loadDashboard()` 中调用 `renderGapminder(data.gapminder)` 即可跟随全局筛选和 WebSocket 实时自动刷新。
   * 若正式大屏采用深色主题，把 `renderGapminder` 中居中年龄水印的颜色从 `rgba(15, 23, 42, 0.08)` 改为 `rgba(255, 255, 255, 0.12)`，坐标轴文字改为浅灰 `#cbd5e1` 即可完美融入。

## 三、改造 `predict.html` + `predict.js`（What-If 干预模拟 + AI 反事实推荐）

**目标**：在现有风险评估基础上，增加「基础评估 / 干预模拟模式」切换、双指针仪表盘、不可变特征小锁 🔒 与一键反事实降险方案。

1. **参考 `v2_demo.html` 位置**：`onSliderChange()`、`runSimulation()`、`runCounterfactual()`、`applyPlan()`。
2. **改造 `predict.html`**：
   * 顶部增加分段切换按钮 `[ 基础评估 | 干预模拟模式 ]`。
   * 模拟模式下，把左侧体重/收缩压表单替换为带原值锚点的 `<input type="range">` 滑块，把吸烟/运动替换为拨动开关，下方增加“目标风险输入框 + 一键规划最小代价方案按钮”。
   * 底部新增 `<div id="cf-list"></div>` 渲染 2–3 张反事实方案卡片。
3. **改造 `predict.js`**：
   * 首次点“立即预测”成功后，把用户输入的原始 11 项参数存为全局变量 `baselineParams`。
   * 切到“干预模拟模式”后，拖动滑块或切开关时用 **180ms 防抖**调用 `POST /api/predict/simulate`，拿到 `res.baseline.risk_probability`（灰针）与 `res.simulated.risk_probability`（黑针）直接套用 `v2_demo.html` 里的双 `gauge` 配置。
   * 渲染 SHAP 条形图时，根据后端返回的 `c.mutable` 判断：为 `false` 时在 Y 轴名称后拼上 `🔒`（即 `age_years`、`gender`、`height`）。
   * 点击反事实方案卡片时，直接用 `plan.target_params` 同步更新滑块和开关值并调用 `runSimulation(plan.target_params)`。

## 四、全站统一改造：直接导出下载 PDF（替换 `window.print()`）

**目标**：风险预测页、大屏页等所有含“导出 PDF”按钮的页面，点击后**直接下载 `.pdf` 文件**，不弹出浏览器打印预览框。

1. **参考 `v2_demo.html` 位置**：`downloadPdf()`、`exportPredictPdfDemo()`、`exportDashboardPdfDemo()`。
2. **统一放到 `frontend/js/common.js`**：
   * 把 `downloadPdf(apiPath, payload, defaultName)` 复制进 `common.js`，供所有页面复用。
3. **各页面按钮绑定**：
   * **风险预测页 (`predict.html`)**：按钮绑定调用 `POST /api/export/predict-pdf`，把当前仪表盘、SHAP 图、雷达图通过 `chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff" })` 放进 `charts` 数组一并传给后端。
   * **可视化大屏页 (`index.html`)**：按钮绑定调用 `POST /api/export/dashboard-pdf`，把当前筛选条件、`overview` 以及各张图的 `getDataURL()` 传给后端即可。
   * *(小提示：深色主题大屏导出 PDF 时，传 `backgroundColor: "#0f172a"` 可以保留深色酷炫卡片效果，或传 `"#ffffff"` 适配打印白底。)*

## 五、防冲突协作建议

* 推荐把 `v2_demo.html` 和本指南一起 `git push` 上去，让前端队友在自己电脑 `git pull` 后，一边打开 `v2_demo.html` 看实际效果，一边把对应 JS 函数搬进他的美化版页面。
* 全部移植完成并测试通过后，删除 `frontend/v2_demo.html`（或保留作内部测试页）再重新打包最终版 `.exe` 即可。