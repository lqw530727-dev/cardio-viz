import os
import socket
import threading
import time
import traceback
import webbrowser

import uvicorn
from paths import DB_PATH, FRONTEND_DIR, MODEL_PATH


def find_free_port(start_port: int = 8000, max_tries: int = 20) -> int:
    for port in range(start_port, start_port + max_tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    return start_port


def open_browser_later(url: str):
    time.sleep(1.8)
    webbrowser.open(url)


def main():
    print("=" * 56)
    print("   心血管疾病风险预测与可视化系统（独立桌面版）")
    print("=" * 56)

    # The public release requires the user's own legally obtained raw CSV
    # and builds local data/model files only on a fresh first run.
    if os.path.isdir(FRONTEND_DIR) and (not os.path.isfile(DB_PATH) or not os.path.isfile(MODEL_PATH)):
        from release_initializer import first_run_initialize
        if not first_run_initialize():
            input("\nPress Enter to exit...")
            return

    missing = []
    if not os.path.exists(DB_PATH):
        missing.append(f"数据库文件：{DB_PATH}")
    if not os.path.exists(MODEL_PATH):
        missing.append(f"预测模型文件：{MODEL_PATH}")
    if not os.path.exists(os.path.join(FRONTEND_DIR, "index.html")):
        missing.append(f"前端页面目录：{FRONTEND_DIR}")

    if missing:
        print("\n[启动失败] 缺少以下必要文件，请确认已完整解压软件压缩包：")
        for m in missing:
            print("  -", m)
        input("\n按回车键退出...")
        return

    try:
        from main import app  # noqa: E402

        port = find_free_port(8000)
        url = f"http://127.0.0.1:{port}"
        print(f"\n[信息] 正在启动本地服务：{url}")
        print("[提示] 浏览器将自动打开系统界面；使用完毕后直接关闭本窗口即可退出。\n")

        threading.Thread(target=open_browser_later, args=(url,), daemon=True).start()
        uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
    except Exception:
        print("\n[运行异常] 启动过程中发生错误：")
        traceback.print_exc()
        input("\n按回车键退出...")


if __name__ == "__main__":
    main()
