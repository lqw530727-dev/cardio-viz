# Windows 公开版构建

本发行版源码来自主分支 07f1926，增加 backend/release_initializer.py 与启动入口的首次初始化分支。
保留原 prepare_and_train.py 和核心功能；前端使用指南增加数据下载说明。
当前已验证环境为 Windows x64、Python 3.13.9、requirements.txt 依赖及 PyInstaller 6.22.3。

在新源码目录创建环境、安装依赖及打包器：

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt pyinstaller==6.22.3
.\.venv\Scripts\python.exe build_public_exe.py
```

脚本只组装公开发行运行文件和说明，严禁将真实或合成记录、训练模型、私有配置从开发目录拷入发行资产。
第三方许可按具体依赖版本整理并保留；不同机器构建的二进制哈希可能不同。
完成后在干净目录完整解压，再由用户自己提供合法取得的 cardio_train.csv 做本机初始化。