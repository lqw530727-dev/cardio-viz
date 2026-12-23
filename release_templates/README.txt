CardioViz 3.8｜心血管疾病风险预测与可视化系统
Windows x64 免安装公开版 · 首次自行准备数据

一、首次使用（无需 Python 或 Git）

1. 完整解压 CardioViz-3.8-Windows-x64.zip 至可写目录。
2. 从原始数据来源自行下载数据（登录 Kaggle 后按其页面提示操作，并遵守数据来源的授权条件）：
   https://www.kaggle.com/datasets/sulianova/cardiovascular-disease-dataset
3. 将下载到的数据集压缩文件解压，找到 cardio_train.csv，只需将原始 CSV 放在：

   CardioViz\data\cardio_train.csv

   请勿将 Kaggle 的整个压缩文件或其他名称的文件直接放入 data 文件夹。
4. 双击 CardioViz\CardioViz.exe。程序会读取原始 CSV，在本机自动清洗、
   计算派生特征、训练 LightGBM、生成数据库和模型。首次可能需要数分钟，
   请保持启动窗口运行，直至自动打开浏览器；点击“进入分析平台”。
5. 后续打开同一个 CardioViz.exe 即可直接使用，无需再次初始化或下载数据。
   如果浏览器没有自动打开，请访问启动窗口显示的本机地址。
   通常为 http://127.0.0.1:8000/，端口占用时会自动选择其他端口。

本公开软件包不包含原始数据、清洗数据、患者数据库、预训练模型或 API Key。
所有数据和模型均在用户自己的计算机上生成，不上传至其他服务。
如果已有数据库或模型，程序不会擅自覆盖不完整的现有文件。
需要重新初始化时，建议保留原目录作为备份，并使用全新解压的文件夹操作。

二、文件位置（相对于 CardioViz 文件夹）

CardioViz.exe          双击启动软件
data\                  第一次使用时放置 cardio_train.csv；本机生成数据库和清洗 CSV
models\                本机首次初始化生成 LightGBM 模型
frontend\              数据分析大屏、患者数据管理、风险预测、系统使用指南
docs\                  依赖清单及首次初始化源码说明
llm_config.example.json 可选在线 AI 配置模板（不含 API Key）
THIRD_PARTY_LICENSES\  第三方组件许可说明

三、功能

完成首次初始化后，支持多维数据可视化、三档胆固醇自由对照、独立全量或
分层抽样、数据管理与自动同步、风险预测、SHAP、干预模拟和报告导出。
基础功能可离线运行；在线 AI 健康顾问需要网络和用户自己的 API 配置，
未配置时提供本地规则解读。配置方法见系统顶部“使用指南”。

请保留整个文件夹，不要单独移动 EXE。使用过程中保持启动窗口运行。
系统用于学习、研究与健康数据辅助分析，不用于临床诊断或治疗。

项目源码：https://github.com/lqw530727-dev/cardio-viz