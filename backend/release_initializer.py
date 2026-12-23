"""Release-only first-run initialization; no bundled user data or model.
The original prepare_and_train functions remain unchanged.
"""
from pathlib import Path
import os
import sqlite3
import tempfile
from contextlib import closing
import msvcrt
from paths import DB_PATH, MODEL_PATH, DATA_DIR, MODEL_DIR
DATASET_URL = "https://www.kaggle.com/datasets/sulianova/cardiovascular-disease-dataset"

def first_run_initialize():
    db = Path(DB_PATH)
    model = Path(MODEL_PATH)
    data = Path(DATA_DIR)
    models = Path(MODEL_DIR)
    raw = data / "cardio_train.csv"
    if db.is_file() and model.is_file():
        return True
    if db.exists() or model.exists():
        print("\n[初始化未执行] 数据库和模型只有其中一个存在，已保留现有文件。")
        print("请备份现有数据，使用全新解压目录完成首次初始化，不要覆盖已有数据库。")
        return False
    print("\n[首次初始化] 本公开版不附带数据集和模型。")
    if not raw.is_file():
        print("1. 请从数据来源页面自行下载并解压 cardiovascular disease dataset：")
        print("   " + DATASET_URL)
        print("2. 将原始 cardio_train.csv 放入 EXE 同目录的 data 文件夹：")
        print("   " + str(raw))
        print("3. 再次双击 CardioViz.exe，程序会在本机清洗数据、训练模型并生成数据库。")
        print("请在遵循数据来源授权条件的前提下使用数据。无需安装 Python 或 Git。")
        return False
    root = db.parent.parent
    lock = root / ".cardioviz-initialize.lock"
    try:
        with lock.open("a+b") as fd:
            fd.seek(0, 2)
            if fd.tell() == 0:
                fd.write(b"\0")
                fd.flush()
            fd.seek(0)
            try:
                msvcrt.locking(fd.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError:
                print("[提示] 另一个 CardioViz 进程正在初始化，请等待其完成。")
                return False
            try:
                if db.is_file() and model.is_file():
                    return True
                if db.exists() or model.exists():
                    print("[初始化未执行] 检测到部分已存在文件，已保留，不覆盖。")
                    return False
                # Import only after a user-supplied raw file is present.
                import prepare_and_train as pipeline
                data.mkdir(parents=True, exist_ok=True)
                models.mkdir(parents=True, exist_ok=True)
                print("[初始化] 正在读取用户自行取得的原始 CSV，初次运行可能需要数分钟。", flush=True)
                installed = []
                with tempfile.TemporaryDirectory(prefix=".cardioviz-init-", dir=root) as td:
                    stage = Path(td)
                    staged_model = stage / "models"
                    staged_db = stage / "cardio.db"
                    staged_clean = stage / "cardio_cleaned.csv"
                    pipeline.RAW_CSV = str(raw)
                    pipeline.CLEAN_CSV = str(staged_clean)
                    pipeline.DB_PATH = str(staged_db)
                    pipeline.MODEL_DIR = str(staged_model)
                    pipeline.MODEL_PATH = str(staged_model / "cardio_model.joblib")
                    cleaned = pipeline.load_and_clean_data()
                    if len(cleaned) < 10 or set(cleaned["cardio"].unique()) != {0, 1}:
                        raise ValueError("至少需要若干有效记录，且患病标签须同时包含 0 和 1")
                    trained = pipeline.train_and_save_model(cleaned)
                    pipeline.export_csv_and_sqlite(cleaned, trained)
                    with closing(sqlite3.connect(staged_db)) as con:
                        if con.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                            raise RuntimeError("新数据库完整性检查失败")
                        if con.execute("SELECT COUNT(*) FROM patients").fetchone()[0] != len(cleaned):
                            raise RuntimeError("新数据库记录数检查失败")
                    # Never replace existing user data. Windows os.rename fails if a destination exists.
                    pairs = [(Path(pipeline.MODEL_PATH), model), (staged_db, db)]
                    if not (data / "cardio_cleaned.csv").exists():
                        pairs.append((staged_clean, data / "cardio_cleaned.csv"))
                    try:
                        for from_, to_ in pairs:
                            os.rename(from_, to_)
                            installed.append(to_)
                    except Exception:
                        # Roll back only files created by this initialization.
                        for p in reversed(installed):
                            p.unlink(missing_ok=True)
                        raise
                print("[初始化完成] 本地数据库及 LightGBM 模型已经生成，正在启动系统。", flush=True)
                return True
            finally:
                fd.seek(0)
                msvcrt.locking(fd.fileno(), msvcrt.LK_UNLCK, 1)
    except Exception as exc:
        print("\n[初始化失败] " + str(exc))
        print("原始 CSV 与任何已有数据库均未覆盖。请检查 CSV 的文件名、字段与内容后再试。")
        return False
