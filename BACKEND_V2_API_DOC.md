# 后端 V2.0 新增与升级接口对接文档（供前端联调）

> 所有 V1.0 原有接口保持 100% 向后兼容；启动服务后可在 `http://127.0.0.1:8000/docs` 直接在线调试。
> **新增依赖**：后端需安装 `pip install reportlab -i https://pypi.tuna.tsinghua.edu.cn/simple`（打包 `.exe` 时在 `build_exe.py` 中补充 `"--collect-all", "reportlab"`）。

## 1. 数据管理页：全局筛选统计（升级 `GET /api/records`）

在原有返回字段 `total`、`page`、`page_size`、`items` 基础上，新增 **`summary`** 对象，统计范围为**当前筛选条件下的全部记录**（不再局限于当前页 15 条）：

```json
{
  "total": 4820,
  "page": 1,
  "page_size": 15,
  "summary": {
    "total": 4820,
    "disease_count": 3210,
    "healthy_count": 1610,
    "disease_rate": 66.6,
    "avg_risk_score": 64.85,
    "high_risk_count": 2540,
    "high_risk_rate": 52.7
  },
  "items": [ ... ]
}
```

## 2. Gapminder 5 维动态气泡图（`GET /api/analytics/dashboard` & `GET /api/analytics/gapminder`）

`GET /api/analytics/dashboard` 返回体中已新增 `gapminder` 字段，也可单独调用 `GET /api/analytics/gapminder`（支持相同全局筛选参数）：

```json
{
  "ages": [39, 40, 41, "..."],
  "groups": [
    { "key": "nosmoke_active", "name": "不吸烟+规律运动", "smoke": 0, "active": 1, "color": "#0284c7" },
    { "key": "nosmoke_inactive", "name": "不吸烟+久坐", "smoke": 0, "active": 0, "color": "#d97706" },
    { "key": "smoke_active", "name": "吸烟+规律运动", "smoke": 1, "active": 1, "color": "#ea580c" },
    { "key": "smoke_inactive", "name": "吸烟+久坐", "smoke": 1, "active": 0, "color": "#dc2626" }
  ],
  "frames": [
    {
      "age": 45,
      "points": [
        [121.4, 26.2, 1850, 31.5, "不吸烟+规律运动", 45]
      ]
    }
  ],
  "trails": {
    "不吸烟+规律运动": [[118.2, 25.4, 920, 22.1, "不吸烟+规律运动", 39], "..."]
  }
}
```
每个点数组下标含义：`[0: 平均收缩压, 1: 平均BMI, 2: 亚群样本数(气泡大小), 3: 患病率%, 4: 生活方式分组名, 5: 年龄]`。

## 3. What-If 健康干预模拟（`POST /api/predict/simulate`）

- 原有 `POST /api/predict` 的 `shap_contributions` 每项已新增 `mutable: true | false`（`age_years`、`gender`、`height` 为 `false`，前端据此显示小锁图标）。
- 拖拽滑块或切换开关时（建议前端做 200ms 防抖），调用 `POST /api/predict/simulate`：

**请求体**：
```json
{
  "baseline": { "age_years": 58, "gender": 2, "height": 172, "weight": 90, "ap_hi": 156, "ap_lo": 96, "cholesterol": 2, "gluc": 1, "smoke": 1, "alco": 0, "active": 0 },
  "simulated": { "age_years": 58, "gender": 2, "height": 172, "weight": 75, "ap_hi": 128, "ap_lo": 82, "cholesterol": 2, "gluc": 1, "smoke": 0, "alco": 0, "active": 1 }
}
```

**返回体**：
```json
{
  "baseline": { "risk_probability": 82.4, "risk_level": "高风险", "..." : "..." },
  "simulated": { "risk_probability": 46.1, "risk_level": "中风险", "..." : "..." },
  "risk_delta": -36.3,
  "risk_reduction": 36.3,
  "level_transition": "高风险 → 中风险",
  "shap_comparison": [
    {
      "feature": "ap_hi",
      "label": "收缩压（mmHg）",
      "mutable": true,
      "baseline_value": 156,
      "simulated_value": 128,
      "baseline_shap": 0.92,
      "simulated_shap": 0.18,
      "shap_delta": -0.74
    }
  ]
}
```

## 4. AI 反事实最优降险路径推荐（`POST /api/predict/counterfactual`）

**请求体**：
```json
{
  "patient": { "age_years": 58, "gender": 2, "height": 172, "weight": 90, "ap_hi": 156, "ap_lo": 96, "cholesterol": 2, "gluc": 1, "smoke": 1, "alco": 0, "active": 0 },
  "target_risk": 40.0,
  "max_plans": 3
}
```

**返回体**：
```json
{
  "current_risk": 82.4,
  "target_risk": 40.0,
  "already_achieved": false,
  "reached_target": true,
  "message": "已为您规划 3 套达成目标（≤40.0%）的最小代价降险方案，点击方案可一键预览效果。",
  "plans": [
    {
      "plan_id": 1,
      "title": "方案 A（最小改动推荐）",
      "strategy_tag": "生活+血压协同",
      "changes": ["收缩压降低 22 mmHg（156 → 134 mmHg，舒张压同步至 86）", "戒烟（吸烟 → 不吸烟）", "建立规律运动习惯（久坐 → 规律运动）"],
      "new_risk": 38.6,
      "risk_reduction": 43.8,
      "new_risk_level": "中风险",
      "effort_score": 4.91,
      "target_params": { "age_years": 58, "gender": 2, "height": 172, "weight": 90, "ap_hi": 134, "ap_lo": 86, "cholesterol": 2, "gluc": 1, "smoke": 0, "alco": 0, "active": 1 }
    }
  ]
}
```
前端点击任意方案卡片后，直接用 `plan.target_params` 填充滑块和开关并触发一次模拟即可。

## 5. PDF 报告直接下载（非网页打印）

提供两个风格统一的后端 PDF 文件流接口：
- 风险预测页：`POST /api/export/predict-pdf`（传 `patient`、`prediction`、可选 `simulation`、`counterfactuals`、`charts`、`filename`）
- 大屏分析页：`POST /api/export/dashboard-pdf`（传 `filters`、`overview`、`charts`、`filename`）

其中 `charts` 为数组：`[{ "title": "风险评估仪表盘", "data_url": chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff" }) }]`。

**前端通用直接下载代码片段（复制即用）**：
```js
async function downloadPdfReport(apiPath, payload, defaultFilename = "cardio_report.pdf") {
  const res = await fetch(`${API_BASE}${apiPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("PDF 导出失败");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = payload.filename || defaultFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
```
