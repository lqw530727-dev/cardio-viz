import os
import sys


def get_runtime_dirs():
    """兼容直接 Python 运行与 PyInstaller 打包后的 .exe 运行路径。"""
    if getattr(sys, "frozen", False):
        app_dir = os.path.dirname(sys.executable)
        data_dir = os.path.join(app_dir, "data")
        model_dir = os.path.join(app_dir, "models")
        frontend_dir = os.path.join(app_dir, "frontend")
        llm_config_path = os.path.join(app_dir, "llm_config.json")
    else:
        backend_dir = os.path.dirname(os.path.abspath(__file__))
        project_dir = os.path.dirname(backend_dir)
        data_dir = os.path.join(backend_dir, "data")
        model_dir = os.path.join(backend_dir, "models")
        frontend_dir = os.path.join(project_dir, "frontend")
        llm_config_path = os.path.join(backend_dir, "llm_config.json")
    return data_dir, model_dir, frontend_dir, llm_config_path


DATA_DIR, MODEL_DIR, FRONTEND_DIR, LLM_CONFIG_PATH = get_runtime_dirs()
DB_PATH = os.path.join(DATA_DIR, "cardio.db")
MODEL_PATH = os.path.join(MODEL_DIR, "cardio_model.joblib")
