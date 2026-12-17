import os
import sqlite3
from datetime import datetime
import joblib
import numpy as np
import pandas as pd
import shap
from lightgbm import LGBMClassifier
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score
from sklearn.model_selection import train_test_split

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RAW_CSV = os.path.join(BASE_DIR, "data", "cardio_train.csv")
CLEAN_CSV = os.path.join(BASE_DIR, "data", "cardio_cleaned.csv")
DB_PATH = os.path.join(BASE_DIR, "data", "cardio.db")
MODEL_DIR = os.path.join(BASE_DIR, "models")
MODEL_PATH = os.path.join(MODEL_DIR, "cardio_model.joblib")

REQUIRED_COLS = [
    "age", "gender", "height", "weight",
    "ap_hi", "ap_lo", "cholesterol", "gluc",
    "smoke", "alco", "active", "cardio"
]

FEATURE_COLS = [
    "age_years", "gender", "height", "weight",
    "ap_hi", "ap_lo", "cholesterol", "gluc",
    "smoke", "alco", "active", "bmi", "pulse_pressure"
]


def classify_bp(ap_hi: int, ap_lo: int) -> str:
    if ap_hi < 120 and ap_lo < 80:
        return "正常"
    if ap_hi < 140 and ap_lo < 90:
        return "正常高值"
    if ap_hi < 160 and ap_lo < 100:
        return "1级高血压"
    if ap_hi < 180 and ap_lo < 110:
        return "2级高血压"
    return "3级高血压"


def classify_age_group(age_years: float) -> str:
    if age_years < 40:
        return "<40岁"
    if age_years < 50:
        return "40-49岁"
    if age_years < 55:
        return "50-54岁"
    if age_years < 60:
        return "55-59岁"
    return "60岁及以上"


def load_and_clean_data() -> pd.DataFrame:
    if not os.path.exists(RAW_CSV):
        raise FileNotFoundError(f"未找到原始数据文件：{RAW_CSV}")

    # 自动识别分号(;)或逗号(,)分隔符
    df = pd.read_csv(RAW_CSV, sep=None, engine="python")
    df.columns = [c.strip().lower() for c in df.columns]

    missing = [c for c in REQUIRED_COLS if c not in df.columns]
    if missing:
        raise ValueError(f"数据缺少必要字段 {missing}，当前字段为：{list(df.columns)}")

    raw_count = len(df)
    df = df[REQUIRED_COLS].dropna().copy()

    # 去重
    df = df.drop_duplicates().copy()

    # 年龄字段兼容处理（Kaggle 原数据为天数，若中位数 > 150 则转为岁数）
    if df["age"].median() > 150:
        df["age_years"] = (df["age"] / 365.25).round(1)
    else:
        df["age_years"] = df["age"].astype(float).round(1)

    # 过滤不合理的生理异常值
    valid_mask = (
        df["ap_hi"].between(70, 240)
        & df["ap_lo"].between(40, 150)
        & (df["ap_hi"] > df["ap_lo"])
        & df["height"].between(120, 220)
        & df["weight"].between(30, 200)
        & df["age_years"].between(18, 100)
    )
    df = df[valid_mask].reset_index(drop=True)

    # 构造衍生特征（用于高维可视化与模型预测）
    df["bmi"] = (df["weight"] / ((df["height"] / 100.0) ** 2)).round(2)
    df["pulse_pressure"] = (df["ap_hi"] - df["ap_lo"]).astype(int)
    df["bp_level"] = [classify_bp(hi, lo) for hi, lo in zip(df["ap_hi"], df["ap_lo"])]
    df["age_group"] = [classify_age_group(a) for a in df["age_years"]]

    # 统一整型字段类型
    int_cols = ["gender", "height", "ap_hi", "ap_lo", "cholesterol", "gluc", "smoke", "alco", "active", "cardio"]
    for col in int_cols:
        df[col] = df[col].astype(int)
    df["weight"] = df["weight"].astype(float).round(1)

    print(f"[1/4] 数据清洗完成：原始 {raw_count} 条 -> 有效 {len(df)} 条（患病占比 {df['cardio'].mean()*100:.2f}%）")
    return df


def train_and_save_model(df: pd.DataFrame):
    os.makedirs(MODEL_DIR, exist_ok=True)
    X = df[FEATURE_COLS]
    y = df["cardio"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    model = LGBMClassifier(
        n_estimators=300,
        learning_rate=0.05,
        num_leaves=31,
        subsample=0.8,
        colsample_bytree=0.8,
        random_state=42,
        verbose=-1,
    )
    model.fit(X_train, y_train)

    y_pred = model.predict(X_test)
    y_prob = model.predict_proba(X_test)[:, 1]

    metrics = {
        "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "roc_auc": round(float(roc_auc_score(y_test, y_prob)), 4),
        "f1_score": round(float(f1_score(y_test, y_pred)), 4),
        "train_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "trained_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }

    # 校验 SHAP 解释器能否正常运行
    explainer = shap.TreeExplainer(model)
    _ = explainer.shap_values(X_test.iloc[:1])

    joblib.dump({"model": model, "features": FEATURE_COLS, "metrics": metrics}, MODEL_PATH)
    print(
        f"[2/4] LightGBM 模型训练完成：Accuracy={metrics['accuracy']}, "
        f"ROC-AUC={metrics['roc_auc']}, F1={metrics['f1_score']}"
    )
    return model


def export_csv_and_sqlite(df: pd.DataFrame, model):
    # 为全量样本计算模型风险评分（0-100%）
    df["risk_score"] = (model.predict_proba(df[FEATURE_COLS])[:, 1] * 100).round(2)
    df["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    db_cols = [
        "age_years", "gender", "height", "weight", "bmi",
        "ap_hi", "ap_lo", "pulse_pressure", "bp_level", "age_group",
        "cholesterol", "gluc", "smoke", "alco", "active",
        "cardio", "risk_score", "updated_at"
    ]
    df_out = df[db_cols]

    # 导出清洗后的 CSV（保留 >= 1MB 的规范数据文件）
    df_out.to_csv(CLEAN_CSV, index=False, encoding="utf-8-sig")
    csv_size_mb = os.path.getsize(CLEAN_CSV) / (1024 * 1024)
    print(f"[3/4] 清洗后 CSV 已保存：{CLEAN_CSV}（大小：{csv_size_mb:.2f} MB）")

    # 初始化 SQLite 数据库
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE patients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            age_years REAL NOT NULL,
            gender INTEGER NOT NULL,
            height INTEGER NOT NULL,
            weight REAL NOT NULL,
            bmi REAL NOT NULL,
            ap_hi INTEGER NOT NULL,
            ap_lo INTEGER NOT NULL,
            pulse_pressure INTEGER NOT NULL,
            bp_level TEXT NOT NULL,
            age_group TEXT NOT NULL,
            cholesterol INTEGER NOT NULL,
            gluc INTEGER NOT NULL,
            smoke INTEGER NOT NULL,
            alco INTEGER NOT NULL,
            active INTEGER NOT NULL,
            cardio INTEGER NOT NULL,
            risk_score REAL NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)

    df_out.to_sql("patients", conn, if_exists="append", index=False)

    # 为高频筛选字段建立索引，保证 7 万级数据实时聚合秒开
    cursor.execute("CREATE INDEX idx_cardio ON patients(cardio)")
    cursor.execute("CREATE INDEX idx_gender ON patients(gender)")
    cursor.execute("CREATE INDEX idx_age_group ON patients(age_group)")
    cursor.execute("CREATE INDEX idx_bp_level ON patients(bp_level)")
    cursor.execute("CREATE INDEX idx_cholesterol ON patients(cholesterol)")
    conn.commit()
    conn.close()

    db_size_mb = os.path.getsize(DB_PATH) / (1024 * 1024)
    print(f"[4/4] SQLite 数据库初始化完成：{DB_PATH}（大小：{db_size_mb:.2f} MB）")


if __name__ == "__main__":
    cleaned_df = load_and_clean_data()
    trained_model = train_and_save_model(cleaned_df)
    export_csv_and_sqlite(cleaned_df, trained_model)
    print("\n全部准备就绪，可以开始阶段二（FastAPI 后端服务开发）！")
