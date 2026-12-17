import sqlite3
from typing import Optional
import pandas as pd
from database import DB_PATH

AGE_GROUP_ORDER = ["<40岁", "40-49岁", "50-54岁", "55-59岁", "60岁及以上"]
BP_LEVEL_ORDER = ["正常", "正常高值", "1级高血压", "2级高血压", "3级高血压"]

LIFESTYLE_GROUPS = [
    {"key": "nosmoke_active", "name": "不吸烟+规律运动", "smoke": 0, "active": 1, "color": "#0284c7"},
    {"key": "nosmoke_inactive", "name": "不吸烟+久坐", "smoke": 0, "active": 0, "color": "#d97706"},
    {"key": "smoke_active", "name": "吸烟+规律运动", "smoke": 1, "active": 1, "color": "#ea580c"},
    {"key": "smoke_inactive", "name": "吸烟+久坐", "smoke": 1, "active": 0, "color": "#dc2626"},
]


def _query_filtered_df(
    gender: Optional[int] = None,
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    cholesterol: Optional[int] = None,
    smoke: Optional[int] = None,
    cardio: Optional[int] = None,
) -> pd.DataFrame:
    conditions = []
    params = []

    if gender is not None:
        conditions.append("gender = ?")
        params.append(gender)
    if age_group:
        conditions.append("age_group = ?")
        params.append(age_group)
    if bp_level:
        conditions.append("bp_level = ?")
        params.append(bp_level)
    if cholesterol is not None:
        conditions.append("cholesterol = ?")
        params.append(cholesterol)
    if smoke is not None:
        conditions.append("smoke = ?")
        params.append(smoke)
    if cardio is not None:
        conditions.append("cardio = ?")
        params.append(cardio)

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = f"""
        SELECT id, age_years, gender, height, weight, bmi,
               ap_hi, ap_lo, pulse_pressure, bp_level, age_group,
               cholesterol, gluc, smoke, alco, active, cardio, risk_score
        FROM patients
        {where_sql}
    """

    conn = sqlite3.connect(DB_PATH)
    df = pd.read_sql_query(query, conn, params=params)
    conn.close()
    return df


def build_gapminder_data(df: pd.DataFrame) -> dict:
    """
    构建 Gapminder 风格 5 维动态气泡图数据：
    X=平均收缩压(mmHg), Y=平均BMI, 大小=亚群样本数, 颜色=4种生活方式组合, 时间轴=年龄(30-65岁)。
    采用 ±2 岁滑动窗口平滑，保证轨迹连贯且无极端抖动。
    """
    if df.empty:
        return {"ages": [], "groups": LIFESTYLE_GROUPS, "frames": [], "trails": {}}

    min_age = max(30, int(df["age_years"].min()))
    max_age = min(65, int(df["age_years"].max()))
    if min_age > max_age:
        return {"ages": [], "groups": LIFESTYLE_GROUPS, "frames": [], "trails": {}}

    ages = []
    frames = []
    trails = {g["name"]: [] for g in LIFESTYLE_GROUPS}

    for age in range(min_age, max_age + 1):
        win_df = df[(df["age_years"] >= age - 2) & (df["age_years"] <= age + 2)]
        if len(win_df) < 5:
            continue

        points = []
        for g in LIFESTYLE_GROUPS:
            sub = win_df[(win_df["smoke"] == g["smoke"]) & (win_df["active"] == g["active"])]
            if len(sub) == 0:
                continue
            avg_sbp = round(float(sub["ap_hi"].mean()), 2)
            avg_bmi = round(float(sub["bmi"].mean()), 2)
            cnt = int(len(sub))
            rate = round(float(sub["cardio"].mean()) * 100, 2)
            pt = [avg_sbp, avg_bmi, cnt, rate, g["name"], age]
            points.append(pt)
            trails[g["name"]].append(pt)

        if points:
            ages.append(age)
            frames.append({"age": age, "points": points})

    return {
        "ages": ages,
        "groups": LIFESTYLE_GROUPS,
        "frames": frames,
        "trails": trails,
    }


def get_gapminder_only(
    gender: Optional[int] = None,
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    cholesterol: Optional[int] = None,
    smoke: Optional[int] = None,
    cardio: Optional[int] = None,
) -> dict:
    df = _query_filtered_df(gender, age_group, bp_level, cholesterol, smoke, cardio)
    return build_gapminder_data(df)


def build_dashboard_data(
    gender: Optional[int] = None,
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    cholesterol: Optional[int] = None,
    smoke: Optional[int] = None,
    cardio: Optional[int] = None,
    sample_size: int = 1200,
) -> dict:
    df = _query_filtered_df(gender, age_group, bp_level, cholesterol, smoke, cardio)
    total = int(len(df))
    if total == 0:
        return {
            "overview": {
                "total_count": 0, "disease_count": 0, "disease_rate": 0.0,
                "avg_age": 0.0, "avg_bmi": 0.0, "avg_ap_hi": 0.0,
                "high_risk_count": 0, "high_risk_rate": 0.0,
            },
            "scatter_3d": [],
            "parallel": [],
            "bubble": [],
            "radar": {"indicators": [], "healthy": [], "disease": []},
            "heatmap": {"x_labels": AGE_GROUP_ORDER, "y_labels": BP_LEVEL_ORDER, "data": []},
            "sankey": {"nodes": [], "links": []},
            "gapminder": {"ages": [], "groups": LIFESTYLE_GROUPS, "frames": [], "trails": {}},
        }

    disease_count = int(df["cardio"].sum())
    high_risk_count = int((df["risk_score"] >= 65).sum())
    overview = {
        "total_count": total,
        "disease_count": disease_count,
        "disease_rate": round(disease_count / total * 100, 2),
        "avg_age": round(float(df["age_years"].mean()), 1),
        "avg_bmi": round(float(df["bmi"].mean()), 2),
        "avg_ap_hi": round(float(df["ap_hi"].mean()), 1),
        "high_risk_count": high_risk_count,
        "high_risk_rate": round(high_risk_count / total * 100, 2),
    }

    sample_n = min(total, max(100, sample_size))
    sample_df = df.sample(n=sample_n, random_state=42) if total > sample_n else df

    scatter_3d = [
        [
            float(r.age_years), int(r.ap_hi), float(r.bmi),
            int(r.cardio), int(r.cholesterol), float(r.risk_score), int(r.id)
        ]
        for r in sample_df.itertuples(index=False)
    ]

    parallel_df = sample_df.head(min(len(sample_df), 600))
    parallel = [
        [
            float(r.age_years), float(r.bmi), int(r.ap_hi), int(r.ap_lo),
            int(r.cholesterol), int(r.gluc), int(r.active), int(r.cardio)
        ]
        for r in parallel_df.itertuples(index=False)
    ]

    bubble = [
        [
            int(r.ap_hi), int(r.ap_lo), float(r.bmi),
            int(r.cardio), int(r.cholesterol), float(r.age_years), int(r.id)
        ]
        for r in sample_df.itertuples(index=False)
    ]

    radar_cols = ["age_years", "bmi", "ap_hi", "ap_lo", "cholesterol", "gluc"]
    healthy_df = df[df["cardio"] == 0]
    disease_df = df[df["cardio"] == 1]

    def mean_profile(sub: pd.DataFrame):
        if len(sub) == 0:
            return [0, 0, 0, 0, 0, 0]
        return [round(float(sub[c].mean()), 2) for c in radar_cols]

    radar = {
        "indicators": [
            {"name": "年龄(岁)", "max": 75},
            {"name": "BMI", "max": 40},
            {"name": "收缩压", "max": 180},
            {"name": "舒张压", "max": 110},
            {"name": "胆固醇等级", "max": 3},
            {"name": "血糖等级", "max": 3},
        ],
        "healthy": mean_profile(healthy_df),
        "disease": mean_profile(disease_df),
    }

    grouped = df.groupby(["age_group", "bp_level"]).agg(
        count=("cardio", "count"),
        disease_rate=("cardio", "mean"),
        avg_bmi=("bmi", "mean"),
    ).reset_index()

    heatmap_data = []
    for r in grouped.itertuples(index=False):
        if r.age_group in AGE_GROUP_ORDER and r.bp_level in BP_LEVEL_ORDER:
            x_idx = AGE_GROUP_ORDER.index(r.age_group)
            y_idx = BP_LEVEL_ORDER.index(r.bp_level)
            heatmap_data.append([
                x_idx, y_idx,
                round(float(r.disease_rate) * 100, 2),
                int(r.count),
                round(float(r.avg_bmi), 2),
            ])

    heatmap = {
        "x_labels": AGE_GROUP_ORDER,
        "y_labels": BP_LEVEL_ORDER,
        "data": heatmap_data,
    }

    s_df = pd.DataFrame({
        "s1": df["gender"].map({1: "女性", 2: "男性"}),
        "s2": df["smoke"].map({0: "不吸烟", 1: "吸烟"}),
        "s3": df["cholesterol"].map({1: "胆固醇正常", 2: "胆固醇偏高", 3: "胆固醇很高"}),
        "s4": df["active"].map({1: "规律运动", 0: "缺乏运动"}),
        "s5": df["cardio"].map({0: "未患病", 1: "患心血管疾病"}),
    })

    pairs = [("s1", "s2"), ("s2", "s3"), ("s3", "s4"), ("s4", "s5")]
    node_set = set()
    links = []
    for src_col, tgt_col in pairs:
        agg = s_df.groupby([src_col, tgt_col]).size().reset_index(name="value")
        for r in agg.itertuples(index=False):
            src, tgt, val = str(getattr(r, src_col)), str(getattr(r, tgt_col)), int(r.value)
            if val > 0:
                node_set.add(src)
                node_set.add(tgt)
                links.append({"source": src, "target": tgt, "value": val})

    sankey = {
        "nodes": [{"name": n} for n in sorted(node_set)],
        "links": links,
    }

    gapminder = build_gapminder_data(df)

    return {
        "overview": overview,
        "scatter_3d": scatter_3d,
        "parallel": parallel,
        "bubble": bubble,
        "radar": radar,
        "heatmap": heatmap,
        "sankey": sankey,
        "gapminder": gapminder,
    }
