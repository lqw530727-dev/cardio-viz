# CardioViz 3.8 | 公开发行源码快照

本快照对应主分支功能提交 `07f1926`，在独立发行构建中增加了首次本地数据初始化逻辑。
主分支不变。本快照及 Windows 发行资产均不包含原始数据、患者数据库、预训练模型、课程 PPT 或 API Key。

## 推荐：Windows 64 位免安装版

在 [Releases](https://github.com/lqw530727-dev/cardio-viz/releases) 下载 **CardioViz-3.8-Windows-x64.zip**。
完整解压，用户自行从[原始数据来源（Kaggle）](https://www.kaggle.com/datasets/sulianova/cardiovascular-disease-dataset)下载并解压出
`cardio_train.csv`，放在 `CardioViz/data/cardio_train.csv`。双击 `CardioViz/CardioViz.exe`。
首次自动清洗训练并建立本地数据库，可能需要数分钟；之后直接运行。无需安装 Python 或 Git。

## 此源码快照的运行方式

如已通过 Release 下载并解压源码，在含 backend、frontend 和 requirements.txt 的目录中：
1. 安装 Windows x64 Python 3.13.9。
2. 从原始数据来源自行获取原始 CSV，将其放置于 `backend/data/cardio_train.csv`。
3. 在 PowerShell 中运行：

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe backend\run_app.py
```

初次启动与独立 EXE 相同：在本机生成清洗 CSV、SQLite 数据库及 LightGBM 模型。
不需要向外部服务上传 CSV。请遵循原数据来源授权条件。

## 功能

- 八组多维可视化、多图联动、三档自由对照及独立全量/分层抽样
- 患者记录管理、CSV 导入导出及实时更新
- LightGBM 风险预测、SHAP 解释、干预模拟及最小代价方案
- 本机报告导出与可选在线 AI 健康顾问（自行配置 API Key）

## 源码结构与公开构建

`backend/release_initializer.py` 为仅公开发行版新增的首次本地初始化入口；
`backend/run_app.py` 调用该入口；`backend/prepare_and_train.py` 保留原项目清洗及训练实现。
前端与主分支功能一致，使用指南补充公开发行版数据准备步骤。
构建指令见 `BUILD_PUBLIC.md`。生成的演示/分析文件均在本机，软件不打包记录和密钥。
系统用于学习、研究与健康数据辅助分析，不用于临床诊断或治疗。