import sqlite3
from typing import Optional
import pandas as pd
from database import DB_PATH

AGE_GROUP_ORDER = ["<40岁", "40-49岁", "50-54岁", "55-59岁", "60岁及以上"]
BP_LEVEL_ORDER = ["正常", "正常高值", "1级高血压", "2级高血压", "3级高血压"]
SYSTOLIC_BOUNDS = (None, 120, 140, 160, 180, None)
RISK_PP_EDGES = (float("-inf"), 35, 45, 55, 65, 75, 85, float("inf"))
RISK_BMI_EDGES = tuple(18 + 2.5 * i for i in range(9))
RISK_CHOLESTEROL = {1: "正常", 2: "偏高", 3: "很高"}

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
    systolic_bin: Optional[int] = None,
    min_bmi: Optional[float] = None,
    max_bmi: Optional[float] = None,
    min_pulse_pressure: Optional[float] = None,
    max_pulse_pressure: Optional[float] = None,
    min_age: Optional[float] = None,
    max_age_exclusive: Optional[float] = None,
    min_risk_score: Optional[float] = None,
    max_risk_score: Optional[float] = None,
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
    if systolic_bin is not None:
        lower, upper = SYSTOLIC_BOUNDS[systolic_bin:systolic_bin + 2]
        if lower is not None:
            conditions.append("ap_hi >= ?")
            params.append(lower)
        if upper is not None:
            conditions.append("ap_hi < ?")
            params.append(upper)
    if cholesterol is not None:
        conditions.append("cholesterol = ?")
        params.append(cholesterol)
    if smoke is not None:
        conditions.append("smoke = ?")
        params.append(smoke)
    if cardio is not None:
        conditions.append("cardio = ?")
        params.append(cardio)
    for condition, value in (
        ("bmi >= ?", min_bmi),
        ("bmi < ?", max_bmi),
        ("ap_hi - ap_lo >= ?", min_pulse_pressure),
        ("ap_hi - ap_lo < ?", max_pulse_pressure),
        ("age_years >= ?", min_age),
        ("age_years < ?", max_age_exclusive),
        ("risk_score >= ?", min_risk_score),
        ("risk_score <= ?" if max_risk_score == 100 else "risk_score < ?", max_risk_score),
    ):
        if value is not None:
            conditions.append(condition)
            params.append(value)

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = f"""
        SELECT id, age_years, gender, height, weight, bmi,
               ap_hi, ap_lo, pulse_pressure, bp_level, age_group,
               cholesterol, gluc, smoke, alco, active, cardio, risk_score
        FROM patients
        {where_sql}
        ORDER BY id
    """

    conn = sqlite3.connect(DB_PATH)
    df = pd.read_sql_query(query, conn, params=params)
    conn.close()
    return df


def _risk_axis(edges):
    bins = []
    for lower, upper in zip(edges, edges[1:]):
        if lower == float("-inf"):
            bins.append({"min": None, "max": upper, "label": f"<{upper:g}"})
        elif upper == float("inf"):
            bins.append({"min": lower, "max": None, "label": f"≥{lower:g}"})
        else:
            bins.append({"min": lower, "max": upper, "label": f"{lower:g}–<{upper:g}"})
    return bins


def build_risk_bins(
    gender: Optional[int] = None,
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    smoke: Optional[int] = None,
    cardio: Optional[int] = None,
    systolic_bin: Optional[int] = None,
) -> dict:
    df = _query_filtered_df(gender=gender, age_group=age_group, bp_level=bp_level,
                            smoke=smoke, cardio=cardio, systolic_bin=systolic_bin)
    pp_bins = _risk_axis(RISK_PP_EDGES)
    bmi_bins = _risk_axis(RISK_BMI_EDGES)
    grouped = (
        df.assign(
            x=pd.cut(df["ap_hi"] - df["ap_lo"], RISK_PP_EDGES, right=False, labels=False),
            y=pd.cut(df["bmi"], RISK_BMI_EDGES, right=False, labels=False),
        )
        .groupby(["cholesterol", "x", "y"])
        .agg(n=("cardio", "size"), cases=("cardio", "sum"), score=("risk_score", "mean"))
    )
    cells = {(level, int(x), int(y)): (int(n), int(cases), float(score))
             for (level, x, y), (n, cases, score) in grouped.iterrows()}
    totals = df["cholesterol"].value_counts()
    layers = []
    for level, label in RISK_CHOLESTEROL.items():
        layer_cells = []
        total = 0
        for y in range(len(bmi_bins)):
            for x in range(len(pp_bins)):
                n, cases, score = cells.get((level, x, y), (0, 0, None))
                total += n
                layer_cells.append({
                    "x": x, "y": y, "n": n, "cases": cases,
                    "score": round(score, 2) if n else None,
                    "prevalence": round(cases * 100 / n, 2) if n else None,
                })
        layers.append({"level": level, "label": label, "total": total,
                       "outside": int(totals.get(level, 0)) - total, "cells": layer_cells})
    return {"pp_bins": pp_bins, "bmi_bins": bmi_bins, "layers": layers, "anchor": {"x": 1, "y": 3}}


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


# Shared with the browser fallback: proportional quotas by disease × cholesterol,
# then a fixed-seed partial Fisher–Yates shuffle within each non-empty stratum.
def _sampling_uint32(seed=42):
    mask = 0xFFFFFFFF
    state = seed & mask
    while True:
        state = (state + 0x6D2B79F5) & mask
        t = ((state ^ (state >> 15)) * (state | 1)) & mask
        t = (t ^ ((t + ((t ^ (t >> 7)) * (t | 61) & mask)) & mask)) & mask
        yield (t ^ (t >> 14)) & mask


def _stratified_sample(df, size):
    if size >= len(df):
        return df
    groups = [group.index.tolist() for _, group in df.groupby(["cardio", "cholesterol"], sort=True)]
    minimum = int(size >= len(groups))
    remaining = size - minimum * len(groups)
    capacity = [len(group) - minimum for group in groups]
    denom = sum(capacity)
    quotas = [minimum + remaining * cap // denom for cap in capacity]
    remainders = [remaining * cap % denom for cap in capacity]
    missing = size - sum(quotas)
    for i in sorted(range(len(groups)), key=lambda i: (-remainders[i], i)):
        if missing and quotas[i] < len(groups[i]):
            quotas[i] += 1
            missing -= 1
    rng = _sampling_uint32()
    indices = []
    for group, quota in zip(groups, quotas):
        for i in range(quota):
            j = i + (next(rng) * (len(group) - i) >> 32)
            group[i], group[j] = group[j], group[i]
        indices.extend(group[:quota])
    return df.loc[indices]


def build_dashboard_data(
    gender: Optional[int] = None,
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    cholesterol: Optional[int] = None,
    smoke: Optional[int] = None,
    cardio: Optional[int] = None,
    sample_size: int = 1200,
    systolic_bin: Optional[int] = None,
    min_bmi: Optional[float] = None,
    max_bmi: Optional[float] = None,
    min_pulse_pressure: Optional[float] = None,
    max_pulse_pressure: Optional[float] = None,
    min_age: Optional[float] = None,
    max_age_exclusive: Optional[float] = None,
    min_risk_score: Optional[float] = None,
    max_risk_score: Optional[float] = None,
    point_mode: str = "sample",
    bubble_mode: Optional[str] = None,
    bubble_sample_size: Optional[int] = None,
    explorer_mode: Optional[str] = None,
    explorer_sample_size: Optional[int] = None,
) -> dict:
    df = _query_filtered_df(
        gender, age_group, bp_level, cholesterol, smoke, cardio, systolic_bin,
        min_bmi, max_bmi, min_pulse_pressure, max_pulse_pressure,
        min_age, max_age_exclusive, min_risk_score, max_risk_score,
    )
    total = int(len(df))
    # Full filtered population for aggregate statistics; only point-level rendering is capped.
    def sampling_for(mode, limit):
        mode = mode or point_mode
        limit = max(1, limit if limit is not None else sample_size)
        count = total if mode == "full" else min(total, limit)
        return {
            "population_count": total, "display_count": count,
            "mode": mode, "limit": limit if mode == "sample" else None,
            "method": "stratified_without_replacement" if total > count else "all",
            "strata": ["cardio", "cholesterol"] if total > count else [],
            "seed": 42 if total > count else None,
        }

    point_sampling = {
        "bubble": sampling_for(bubble_mode, bubble_sample_size),
        "scatter_3d": sampling_for(explorer_mode, explorer_sample_size),
    }
    # Legacy metadata describes the explorer array; default calls still use
    # identical settings. New clients consume the explicit per-array metadata.
    sampling = point_sampling["scatter_3d"]
    if total == 0:
        return {
            "overview": {
                "total_count": 0, "disease_count": 0, "disease_rate": 0.0,
                "avg_age": 0.0, "avg_bmi": 0.0, "avg_ap_hi": 0.0,
                "high_risk_count": 0, "high_risk_rate": 0.0,
            },
            "sampling": sampling,
            "point_sampling": point_sampling,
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

    # Compute a single filtered population and reuse the exact selected sample
    # when the independently requested point counts are equal.
    selected = {}
    def display_rows(key):
        size = point_sampling[key]["display_count"]
        if size not in selected:
            selected[size] = _stratified_sample(df, size) if size < total else df
        return selected[size]

    explorer_df = display_rows("scatter_3d")
    bubble_df = display_rows("bubble")

    scatter_3d = [
        [
            float(r.age_years), int(r.ap_hi), float(r.bmi),
            int(r.cardio), int(r.cholesterol), float(r.risk_score), int(r.id)
        ]
        for r in explorer_df.itertuples(index=False)
    ]

    parallel_df = explorer_df.head(min(len(explorer_df), 600))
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
        for r in bubble_df.itertuples(index=False)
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
        "sampling": sampling,
        "point_sampling": point_sampling,
        "scatter_3d": scatter_3d,
        "parallel": parallel,
        "bubble": bubble,
        "radar": radar,
        "heatmap": heatmap,
        "sankey": sankey,
        "gapminder": gapminder,
    }
