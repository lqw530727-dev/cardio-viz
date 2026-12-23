<p align="center">
  <img src="docs/assets/cardioviz-readme.svg" alt="CardioViz：心血管疾病风险预测与多维可视化（项目示意图）" width="100%">
</p>

<h1 align="center">CardioViz · 心血管疾病风险预测与可视化系统</h1>

<p align="center">多维可视化 · 可解释风险预测 · 个体干预模拟</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#核心功能">核心功能</a> ·
  <a href="#数据与模型">数据与模型</a> ·
  <a href="docs/CardioViz_3.8_用户手册.pdf">用户手册 PDF</a>
</p>

CardioViz 是面向心血管健康数据的交互式分析系统，将群体数据探索、个体风险评估与健康管理辅助分析整合在同一本地平台。系统支持深浅主题、实时数据同步、全屏图表与报告导出，并可选接入在线 DeepSeek 健康顾问。

## 核心功能

| 系统界面 | 主要功能 |
| --- | --- |
| **数据分析大屏** | 8 组多维可视化、组合筛选、多图联动、三档胆固醇自由对照、独立全量或抽样点图、图表与分析 PDF 导出 |
| **患者数据管理** | 查询、新增、编辑、删除、CSV 预览及批量导入导出；记录变更后大屏自动更新 |
| **风险预测** | LightGBM 风险评分、SHAP 特征归因、What-If 干预试算、最小代价方案搜索、AI 健康顾问、评估 PDF |
| **使用指南** | 安装启动、字段说明、图表操作、模型及 AI 配置、报告导出和常见问题 |

### 三个设计亮点

- **多图联动探索**：从热力矩阵、3D 柱体及散点等图表发起筛选，跨图更新当前人群统计；两张点图可独立选择全量展示或自定义分层抽样，统计口径始终为全部符合条件的记录。抽样按患病状态 × 胆固醇等级分层，固定种子 42，不放回抽取。
- **干预模拟与低代价规划**：调整体重、血压、胆固醇、血糖、吸烟、饮酒和运动等因素，对照原始评估与模拟结果；在有限候选中按相对调整代价搜索风险目标方案，不修改原始评估。代价分是任务定义的相对评分，不是金额或医学标准。
- **AI 健康顾问**：将模型风险结果、SHAP 归因、模拟及备选方案作为上下文，调用 DeepSeek API 进行流式个体化解读；未配置在线服务或连接失败时提供本地规则解读。

### 多维可视化

| 图表 | 数据维度与分析视角 |
| --- | --- |
| 01 脉压差 × BMI 风险分布 | X 脉压差、Y BMI、Z 平均模型评分、色 实测患病率、层 胆固醇等级；任意选格比较三档样本量、评分与患病率 |
| 02 患病率热力矩阵 | 年龄段 × 综合血压分级，色阶表示组内患病率，点击联动筛选 |
| 03 血压–体型气泡图 | 收缩压、舒张压、BMI、患病状态、胆固醇等级 |
| 04 人群画像雷达图 | 对比未患病与患病人群的六项指标均值 |
| 05 自定义多维探索 | 自主设置 X、Y、颜色、点大小，探索各指标间的联合分布 |
| 06 多指标分布对比 | 分裂小提琴图与 100% 堆叠条形图，对比分布和不同等级构成 |
| 07 生活方式演进动态气泡图 | 平均收缩压、平均 BMI、样本人数、吸烟与运动分组、年龄动效；比较不同年龄人群，而非个人随访 |
| 08 生活方式与患病流向桑基图 | 性别、吸烟、胆固醇、运动、患病状态的组合流向，流宽表示人数 |

> 对照模式在同一脉压差 × BMI 格内比较三个胆固醇等级，不改变全局筛选。低样本及空格明确标记。可视化与模拟均为描述性分析和模型情景试算，不代表因果关系。

## 数据与模型

数据来源：[Cardiovascular Disease Dataset（Kaggle · Svetlana Ulianova）](https://www.kaggle.com/datasets/sulianova/cardiovascular-disease-dataset)。

| 数据处理与评估 | 数量 / 结果 |
| --- | ---: |
| 原始记录 | 70,000 |
| 必要字段缺失 | 0 |
| 去重后 | 69,976 |
| 年龄单位转换、身高、体重、血压关系等范围校验后 | **68,586** |
| 训练 / 测试（分层 80% / 20%，随机种子 42） | 54,868 / 13,718 |
| Accuracy | 73.17% |
| ROC-AUC | 0.7986 |
| F1-score | 0.7203 |

输入包括年龄、性别、身高、体重、收缩压、舒张压、胆固醇、血糖、吸烟、饮酒、运动 11 个基础特征，另计算 BMI 与脉压差两个派生特征，共 13 个模型输入；`cardio` 为患病标签。上述指标是现有 LightGBM 模型在该数据集内部留出测试集上的结果，并非外部临床验证。大屏患病率根据记录标签计算，模型评分与实测患病率应分别解读。保存个人预测记录时，新增标签由模型阈值生成，不应当作实际确诊标签。

```mermaid
flowchart LR
    A["原始 CSV"] --> B["清洗 · 派生特征"]
    B --> C["SQLite 数据库"]
    B --> D["LightGBM 训练"]
    D --> E["风险评分 · SHAP"]
    C --> F["FastAPI 数据服务"]
    E --> F
    F --> G["ECharts / WebGL 多维可视化"]
    F --> H["个体预测与干预模拟"]
    H --> I["可选 DeepSeek 解读"]
    J["记录新增 / 编辑 / 导入"] --> C
    J -. WebSocket 通知 .-> G
```

## 快速开始

**运行环境：** Windows 64 位，建议使用支持 WebGL 的 Edge 或 Chrome。源码运行需要 Python 3.13.9（本项目已验证）及首次联网安装依赖；Windows 免安装版无需安装 Python 或 Git。完成数据准备后，数据分析、风险模型、干预模拟和报告导出均可本地使用。

### 方式 A · GitHub 源码运行

在 PowerShell 中依次执行：

```powershell
git clone https://github.com/lqw530727-dev/cardio-viz.git
cd cardio-viz

py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe backend\run_app.py
```

没有 Git 时，可在仓库主页点击 **Code → Download ZIP** 下载并完整解压源码。进入包含 `backend`、`frontend`、`requirements.txt` 的项目目录，再执行环境创建、依赖安装和启动命令。若没有 `py` 命令，确认 `python --version` 为 3.13.9 后，可使用 `python -m venv .venv`。

也可下载 [v3.8.0 公开发行源码快照](https://github.com/lqw530727-dev/cardio-viz/archive/refs/tags/v3.8.0.zip)，其中不附带原始数据、数据库或预训练模型。完整解压后，先从 [Kaggle 原始数据页面](https://www.kaggle.com/datasets/sulianova/cardiovascular-disease-dataset) 获取并解压出 `cardio_train.csv`，放在项目根目录下的 `backend/data/cardio_train.csv`，再执行上述环境创建、依赖安装和启动命令；首次启动会在本机完成数据清洗、模型训练及数据库初始化。该快照与主分支核心功能一致，并包含公开发行版的首次初始化及构建说明。

启动后会自动打开默认浏览器，访问本机地址 `http://127.0.0.1:8000/`（端口占用时自动尝试其他端口，以启动窗口显示的地址为准）。使用期间保持程序窗口运行。

### 方式 B · Windows 免安装 EXE（推荐）

**[下载 CardioViz 3.8 · Windows 64 位免安装版](https://github.com/lqw530727-dev/cardio-viz/releases/download/v3.8.0/CardioViz-3.8-Windows-x64.zip)**　|　[发行详情与源码](https://github.com/lqw530727-dev/cardio-viz/releases/tag/v3.8.0)

公开发行包不附带原始数据、患者数据库、预训练模型及 API Key。只需准备一次数据，无需安装 Python 或 Git：

1. 下载 `CardioViz-3.8-Windows-x64.zip`，完整解压到可写目录。
2. 从 [Kaggle · Cardiovascular Disease Dataset](https://www.kaggle.com/datasets/sulianova/cardiovascular-disease-dataset) 自行下载原始数据，解压出 `cardio_train.csv`。
3. 将 CSV 放入解压后软件目录的 `CardioViz/data/cardio_train.csv`。保留 `CardioViz.exe` 与 `_internal`、`data`、`models`、`frontend` 文件夹的原有相对位置。
4. 双击 `CardioViz/CardioViz.exe`。首次启动自动在本机清洗数据、训练 LightGBM 模型并初始化 SQLite 数据库，可能需要数分钟；随后自动打开浏览器。数据无须上传，初始化不依赖外部服务。
5. 以后直接双击同一个 `CardioViz.exe` 即可运行，保留本机生成的数据和模型，无须重复下载 CSV 或训练。

解压后的首次启动目录（省略其余文件）：

```text
CardioViz/
├── CardioViz.exe
├── README.txt
├── _internal/
├── frontend/
├── data/
│   └── cardio_train.csv  # 自行下载后放在这里
└── models/
```

在线 AI 顾问为可选功能，按下方说明配置自己的 API Key。数据来源与使用条件以原始数据页面为准。

### 可选 · 在线 AI 顾问

在源码版的 `backend/llm_config.json`，或 EXE 同目录的 `llm_config.json` 中创建自己的 UTF-8 配置文件：

```json
{
  "API_KEY": "YOUR_API_KEY",
  "BASE_URL": "https://api.deepseek.com",
  "MODEL_NAME": "YOUR_MODEL_NAME",
  "TIMEOUT_SECONDS": 45
}
```

将占位值替换为自己获得的 API Key 与模型服务实际支持的模型名称。配置仅由本地后端读取，前端不直接持有密钥。也可通过 `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL_NAME` 环境变量设置。不要提交或分享包含真实密钥的配置文件。

在线问答需要网络及有效模型配置；离线时仍可查看本地规则建议，但不提供大模型自由问答。调用前需确认本次发送的评估上下文。

## 项目结构

```text
cardio-viz/
├── backend/
│   ├── data/                  # CSV 与 SQLite 数据
│   ├── models/                # LightGBM 模型
│   ├── main.py                # API 与 WebSocket
│   ├── analytics_service.py   # 筛选、统计、分箱与抽样
│   ├── ml_service.py          # 预测、SHAP 与干预方案
│   ├── llm_service.py         # 可选在线 AI 与本地规则解读
│   ├── prepare_and_train.py   # 数据清洗与模型训练
│   └── run_app.py             # 本机服务启动入口
├── frontend/                  # 页面、图表、JavaScript、样式
├── docs/                      # 用户手册
├── requirements.txt           # 已验证依赖版本
└── build_exe.py               # Windows 独立程序打包脚本
```

主要技术：**Python · FastAPI · SQLite · Pandas · LightGBM · SHAP · ECharts / ECharts GL · WebSocket · DeepSeek API**。

如需重现数据清洗和训练，可在独立项目副本中运行 `backend/prepare_and_train.py`。该脚本会重新生成清洗 CSV、模型文件与 SQLite 数据库，运行前备份个人数据。

## 文档

- [完整用户手册（PDF）](docs/CardioViz_3.8_用户手册.pdf)
- [用户手册（可编辑 Word）](docs/CardioViz_3.8_用户手册.docx)
- [V2 后端接口说明](BACKEND_V2_API_DOC.md)
- [AI 健康顾问接口说明](AI_ADVISOR_DOC.md)

启动系统后，可直接查看“使用指南”页面及本机 `/docs` API 文档。

---

CardioViz 为学习、研究与健康数据辅助分析项目，不用于临床诊断或治疗。仓库尚未声明独立代码许可证；原数据集的再分发许可未核实，请遵循数据来源及相应授权条件。
