import os
import shutil
import subprocess
import sys

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
FRONTEND_DIR = os.path.join(ROOT_DIR, "frontend")
DIST_APP_DIR = os.path.join(ROOT_DIR, "dist", "CardioViz")


def run_cmd(cmd: list):
    print(">>", " ".join(cmd))
    subprocess.run(cmd, cwd=ROOT_DIR, check=True)


def main():
    py = sys.executable
    print(f"[1/4] 当前 Python 解释器：{py}")

    # 1. 检查并安装 PyInstaller
    check = subprocess.run([py, "-m", "PyInstaller", "--version"], capture_output=True)
    if check.returncode != 0:
        print("[2/4] 未检测到 PyInstaller，正在安装...")
        run_cmd([
            py, "-m", "pip", "install", "pyinstaller",
            "-i", "https://pypi.tuna.tsinghua.edu.cn/simple",
        ])
    else:
        print(f"[2/4] 已检测到 PyInstaller：{check.stdout.decode(errors='ignore').strip()}")

    # 2. 执行 PyInstaller 打包（--onedir 绿色免安装版）
    print("[3/4] 正在编译打包 CardioViz.exe（约需 1~3 分钟，请耐心等待）...")
    pyinstaller_cmd = [
        py, "-m", "PyInstaller",
        "--onedir",
        "--name", "CardioViz",
        "--noconfirm",
        "--clean",
        "--paths", BACKEND_DIR,
        "--collect-all", "lightgbm",
        "--collect-all", "shap",
        "--collect-data", "sklearn",
        "--hidden-import", "uvicorn.logging",
        "--hidden-import", "uvicorn.loops",
        "--hidden-import", "uvicorn.loops.auto",
        "--hidden-import", "uvicorn.protocols",
        "--hidden-import", "uvicorn.protocols.http",
        "--hidden-import", "uvicorn.protocols.http.auto",
        "--hidden-import", "uvicorn.protocols.websockets",
        "--hidden-import", "uvicorn.protocols.websockets.auto",
        "--hidden-import", "uvicorn.lifespan",
        "--hidden-import", "uvicorn.lifespan.on",
        "--hidden-import", "websockets",
        "--hidden-import", "websockets.legacy",
        "--hidden-import", "websockets.legacy.server",
        "--hidden-import", "sqlalchemy.sql.default_comparator",
        "--hidden-import", "sklearn.utils._typedefs",
        "--hidden-import", "sklearn.neighbors._partition_nodes",
        os.path.join(BACKEND_DIR, "run_app.py"),
    ]
    run_cmd(pyinstaller_cmd)

    # 3. 拷贝数据库、模型与前端页面到 dist/CardioViz
    print("[4/4] 正在拷贝数据、模型与前端文件到发布目录...")
    out_data = os.path.join(DIST_APP_DIR, "data")
    out_models = os.path.join(DIST_APP_DIR, "models")
    out_frontend = os.path.join(DIST_APP_DIR, "frontend")

    os.makedirs(out_data, exist_ok=True)
    os.makedirs(out_models, exist_ok=True)

    shutil.copy2(os.path.join(BACKEND_DIR, "data", "cardio.db"), os.path.join(out_data, "cardio.db"))
    cleaned_csv = os.path.join(BACKEND_DIR, "data", "cardio_cleaned.csv")
    if os.path.exists(cleaned_csv):
        shutil.copy2(cleaned_csv, os.path.join(out_data, "cardio_cleaned.csv"))
    shutil.copy2(
        os.path.join(BACKEND_DIR, "models", "cardio_model.joblib"),
        os.path.join(out_models, "cardio_model.joblib"),
    )

    if os.path.exists(out_frontend):
        shutil.rmtree(out_frontend)
    shutil.copytree(FRONTEND_DIR, out_frontend)

    print("\n" + "=" * 56)
    print(f"打包成功！独立软件已生成在：{DIST_APP_DIR}")
    print("1. 双击 dist\\CardioViz\\CardioViz.exe 即可运行测试")
    print("2. 将整个 dist\\CardioViz 文件夹压缩为 .zip 即可发给他人免安装运行")
    print("=" * 56)


if __name__ == "__main__":
    main()