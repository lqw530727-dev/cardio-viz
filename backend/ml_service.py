import itertools
import os
import warnings
import joblib
import numpy as np
import pandas as pd
import shap
from paths import MODEL_PATH

FEATURE_LABELS = {
    "age_years": "年龄（岁）",
    "gender": "性别",
    "height": "身高（cm）",
    "weight": "体重（kg）",
    "ap_hi": "收缩压（mmHg）",
    "ap_lo": "舒张压（mmHg）",
    "cholesterol": "胆固醇等级",
    "gluc": "血糖等级",
    "smoke": "吸烟史",
    "alco": "饮酒史",
    "active": "规律运动",
    "bmi": "体质指数 BMI",
    "pulse_pressure": "脉压差（mmHg）",
}

IMMUTABLE_FEATURES = {"age_years", "gender", "height"}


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


def classify_bmi(bmi: float) -> str:
    if bmi < 18.5:
        return "偏瘦"
    if bmi < 24.0:
        return "正常"
    if bmi < 28.0:
        return "超重"
    return "肥胖"


def classify_risk_level(risk_pct: float) -> str:
    if risk_pct < 35:
        return "低风险"
    if risk_pct < 65:
        return "中风险"
    return "高风险"


def compute_derived_fields(data: dict) -> dict:
    bmi = round(float(data["weight"]) / ((float(data["height"]) / 100.0) ** 2), 2)
    pulse_pressure = int(data["ap_hi"]) - int(data["ap_lo"])
    return {
        "bmi": bmi,
        "bmi_status": classify_bmi(bmi),
        "pulse_pressure": pulse_pressure,
        "bp_level": classify_bp(int(data["ap_hi"]), int(data["ap_lo"])),
        "age_group": classify_age_group(float(data["age_years"])),
    }


class CardioPredictor:
    def __init__(self):
        if not os.path.exists(MODEL_PATH):
            raise FileNotFoundError(f"未找到模型文件：{MODEL_PATH}，请确认 models 文件夹与程序位于同一目录")
        bundle = joblib.load(MODEL_PATH)
        self.model = bundle["model"]
        self.features = bundle["features"]
        self.metrics = bundle["metrics"]
        self.explainer = shap.TreeExplainer(self.model)

    def predict_score(self, record: dict) -> float:
        row = {f: record[f] for f in self.features}
        X_df = pd.DataFrame([row], columns=self.features)
        prob = float(self.model.predict_proba(X_df)[0, 1])
        return round(prob * 100, 2)

    def predict_batch(self, df: pd.DataFrame) -> np.ndarray:
        probs = self.model.predict_proba(df[self.features])[:, 1]
        return np.round(probs * 100, 2)

    def predict_with_explanation(self, data: dict) -> dict:
        derived = compute_derived_fields(data)
        full_record = {**data, **derived}
        X_df = pd.DataFrame([{f: full_record[f] for f in self.features}], columns=self.features)

        prob = float(self.model.predict_proba(X_df)[0, 1])
        risk_pct = round(prob * 100, 2)
        risk_level = classify_risk_level(risk_pct)

        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            raw_shap = self.explainer.shap_values(X_df)

        if isinstance(raw_shap, list):
            sv = np.asarray(raw_shap[1] if len(raw_shap) > 1 else raw_shap[0])[0]
        else:
            arr = np.asarray(raw_shap)
            if arr.ndim == 3:
                sv = arr[0, :, 1]
            elif arr.ndim == 2:
                sv = arr[0]
            else:
                sv = arr

        contributions = []
        for feat, val in zip(self.features, sv):
            contributions.append({
                "feature": feat,
                "label": FEATURE_LABELS.get(feat, feat),
                "value": full_record[feat],
                "shap_value": round(float(val), 4),
                "direction": "推高风险" if float(val) > 0 else "降低风险",
                "mutable": feat not in IMMUTABLE_FEATURES,
            })
        contributions.sort(key=lambda x: abs(x["shap_value"]), reverse=True)

        advice = self._generate_advice(full_record, risk_level)

        return {
            "risk_probability": risk_pct,
            "risk_level": risk_level,
            "derived_metrics": derived,
            "shap_contributions": contributions[:8],
            "radar_profile": [
                round(float(full_record["age_years"]), 1),
                round(float(full_record["bmi"]), 2),
                int(full_record["ap_hi"]),
                int(full_record["ap_lo"]),
                int(full_record["cholesterol"]),
                int(full_record["gluc"]),
            ],
            "advice": advice,
        }

    def simulate_intervention(self, baseline: dict, simulated: dict) -> dict:
        """What-If 健康干预模拟：返回干预前后双态风险概率、降幅与 SHAP 动态对比。"""
        base_res = self.predict_with_explanation(baseline)
        sim_res = self.predict_with_explanation(simulated)

        risk_delta = round(sim_res["risk_probability"] - base_res["risk_probability"], 2)
        risk_reduction = round(-risk_delta, 2)

        base_map = {c["feature"]: c for c in base_res["shap_contributions"]}
        sim_map = {c["feature"]: c for c in sim_res["shap_contributions"]}
        all_feats = list(dict.fromkeys([c["feature"] for c in sim_res["shap_contributions"]] + list(base_map.keys())))

        shap_comparison = []
        for feat in all_feats[:8]:
            b = base_map.get(feat, {})
            s = sim_map.get(feat, {})
            b_sv = float(b.get("shap_value", 0.0))
            s_sv = float(s.get("shap_value", 0.0))
            shap_comparison.append({
                "feature": feat,
                "label": FEATURE_LABELS.get(feat, feat),
                "mutable": feat not in IMMUTABLE_FEATURES,
                "baseline_value": b.get("value", baseline.get(feat)),
                "simulated_value": s.get("value", simulated.get(feat)),
                "baseline_shap": round(b_sv, 4),
                "simulated_shap": round(s_sv, 4),
                "shap_delta": round(s_sv - b_sv, 4),
            })

        return {
            "baseline": base_res,
            "simulated": sim_res,
            "risk_delta": risk_delta,
            "risk_reduction": risk_reduction,
            "level_transition": f"{base_res['risk_level']} → {sim_res['risk_level']}",
            "shap_comparison": shap_comparison,
            "lifestyle_comparison": {
                "baseline": {k: int(baseline[k]) for k in ("smoke", "alco", "active")},
                "simulated": {k: int(simulated[k]) for k in ("smoke", "alco", "active")},
            },
        }

    def recommend_counterfactuals(self, data: dict, target_risk: float = 40.0, max_plans: int = 3) -> dict:
        """
        反事实最优降险路径推荐（Actionable Recourse）：
        锁定年龄、性别、身高，在临床合理区间内搜索改动代价最小的多样化降险方案。
        """
        base_res = self.predict_with_explanation(data)
        current_risk = base_res["risk_probability"]

        if current_risk <= target_risk:
            return {
                "current_risk": current_risk,
                "target_risk": target_risk,
                "already_achieved": True,
                "reached_target": True,
                "message": f"当前风险（{current_risk}%）已低于目标阈值（{target_risk}%），建议继续保持良好习惯。",
                "plans": [],
            }

        height_m = float(data["height"]) / 100.0
        min_healthy_weight = max(45.0, round(19.5 * (height_m ** 2), 1))
        cur_w = float(data["weight"])
        cur_hi = int(data["ap_hi"])
        cur_lo = int(data["ap_lo"])
        cur_chol = int(data["cholesterol"])
        cur_gluc = int(data["gluc"])
        cur_smoke = int(data["smoke"])
        cur_alco = int(data["alco"])
        cur_active = int(data["active"])

        # 构造临床可行的离散候选干预空间
        weight_opts = sorted(set([
            cur_w,
            *[max(min_healthy_weight, round(cur_w - d, 1)) for d in (4, 8, 12, 18) if cur_w - d >= min_healthy_weight - 0.1]
        ]), reverse=True)
        sbp_opts = sorted(set([
            cur_hi,
            *[max(112, cur_hi - d) for d in (8, 15, 22, 30, 40) if cur_hi > 115]
        ]), reverse=True)
        smoke_opts = [cur_smoke, 0] if cur_smoke == 1 else [0]
        alco_opts = [cur_alco, 0] if cur_alco == 1 else [0]
        active_opts = [cur_active, 1] if cur_active == 0 else [1]
        chol_opts = list(range(cur_chol, 0, -1))
        gluc_opts = [cur_gluc, max(1, cur_gluc - 1)] if cur_gluc > 1 else [cur_gluc]

        candidates = []
        meta_list = []

        for w, hi, sm, al, ac, ch, gl in itertools.product(
            weight_opts, sbp_opts, smoke_opts, alco_opts, active_opts, chol_opts, gluc_opts
        ):
            # 跳过无任何改动的原状态
            if (w == cur_w and hi == cur_hi and sm == cur_smoke
                    and al == cur_alco and ac == cur_active and ch == cur_chol and gl == cur_gluc):
                continue

            # 舒张压随收缩压联动下降，保持合理脉压差
            sbp_drop = cur_hi - hi
            lo = max(68, min(cur_lo, cur_lo - int(round(sbp_drop * 0.45))))
            if hi <= lo + 12:
                lo = max(60, hi - 15)

            bmi = round(w / (height_m ** 2), 2)
            pp = hi - lo

            # 用人工设定的相对代价对模型候选排序（并非临床代价量表）
            w_drop = round(cur_w - w, 1)
            cost = (
                (w_drop / 5.0) * 1.0
                + (sbp_drop / 10.0) * 1.05
                + (1.1 if sm != cur_smoke else 0.0)
                + (1.1 if al != cur_alco else 0.0)
                + (0.75 if ac != cur_active else 0.0)
                + (cur_chol - ch) * 1.15
                + (cur_gluc - gl) * 1.0
            )
            # 略微惩罚同时改太多项的复杂方案，鼓励简洁可执行方案
            changed_keys = []
            changes_text = []
            if w_drop >= 1.0:
                changed_keys.append("weight")
                changes_text.append(f"体重减轻 {w_drop} kg（{cur_w} → {w} kg）")
            if sbp_drop >= 5:
                changed_keys.append("bp")
                changes_text.append(f"收缩压降低 {sbp_drop} mmHg（{cur_hi} → {hi} mmHg，舒张压同步至 {lo}）")
            if sm != cur_smoke:
                changed_keys.append("smoke")
                changes_text.append("戒烟（吸烟 → 不吸烟）")
            if al != cur_alco:
                changed_keys.append("alco")
                changes_text.append("戒酒（饮酒 → 不饮酒）")
            if ac != cur_active:
                changed_keys.append("active")
                changes_text.append("建立规律运动习惯（久坐 → 规律运动）")
            if ch < cur_chol:
                changed_keys.append("cholesterol")
                lvl = {1: "正常", 2: "偏高", 3: "很高"}
                changes_text.append(f"胆固醇控制改善（{lvl[cur_chol]} → {lvl[ch]}）")
            if gl < cur_gluc:
                changed_keys.append("gluc")
                lvl = {1: "正常", 2: "偏高", 3: "很高"}
                changes_text.append(f"血糖控制改善（{lvl[cur_gluc]} → {lvl[gl]}）")

            cost += 0.25 * len(changed_keys)

            rec = {
                "age_years": data["age_years"],
                "gender": data["gender"],
                "height": data["height"],
                "weight": w,
                "ap_hi": hi,
                "ap_lo": lo,
                "cholesterol": ch,
                "gluc": gl,
                "smoke": sm,
                "alco": al,
                "active": ac,
                "bmi": bmi,
                "pulse_pressure": pp,
            }
            candidates.append(rec)
            meta_list.append({
                "cost": round(cost, 2),
                "changed_sig": tuple(sorted(changed_keys)),
                "changes": changes_text,
                "target_params": {k: rec[k] for k in (
                    "age_years", "gender", "height", "weight",
                    "ap_hi", "ap_lo", "cholesterol", "gluc",
                    "smoke", "alco", "active"
                )},
            })

        if not candidates:
            return {
                "current_risk": current_risk,
                "target_risk": target_risk,
                "already_achieved": False,
                "reached_target": False,
                "message": "当前可干预空间有限，建议结合临床医生面诊制定个体化方案。",
                "plans": [],
            }

        cand_df = pd.DataFrame(candidates, columns=self.features)
        scores = self.predict_batch(cand_df)

        qualified = []
        all_scored = []
        for meta, sc in zip(meta_list, scores):
            item = {**meta, "new_risk": float(sc), "risk_reduction": round(current_risk - float(sc), 2)}
            all_scored.append(item)
            if float(sc) <= target_risk:
                qualified.append(item)

        reached_target = len(qualified) > 0
        pool = qualified if reached_target else all_scored

        # 达标时按改动代价升序排；未达标时按新风险升序、代价升序排
        if reached_target:
            pool.sort(key=lambda x: (x["cost"], x["new_risk"]))
        else:
            pool.sort(key=lambda x: (x["new_risk"], x["cost"]))

        # 选择策略差异化明显的 Top N 方案
        selected = []
        seen_sigs = set()
        for item in pool:
            if item["changed_sig"] not in seen_sigs:
                selected.append(item)
                seen_sigs.add(item["changed_sig"])
            if len(selected) >= max_plans:
                break

        # 若去重后不足 max_plans，补齐最优方案
        if len(selected) < max_plans:
            for item in pool:
                if item not in selected:
                    selected.append(item)
                if len(selected) >= max_plans:
                    break

        plans = []
        labels = ["方案 A（最小改动推荐）", "方案 B（均衡生活方式）", "方案 C（综合深度降险）", "方案 D", "方案 E"]
        for idx, p in enumerate(selected):
            sig = set(p["changed_sig"])
            if "smoke" in sig or "alco" in sig or "active" in sig:
                tag = "生活方式干预" if "bp" not in sig else "生活+血压协同"
            elif "cholesterol" in sig or "gluc" in sig:
                tag = "代谢指标管理"
            else:
                tag = "减重降压路线"

            plans.append({
                "plan_id": idx + 1,
                "title": labels[idx] if idx < len(labels) else f"方案 {idx + 1}",
                "strategy_tag": tag,
                "changes": p["changes"],
                "new_risk": p["new_risk"],
                "risk_reduction": p["risk_reduction"],
                "new_risk_level": classify_risk_level(p["new_risk"]),
                "effort_score": p["cost"],
                "target_params": p["target_params"],
            })

        msg = (
            f"已为您规划 {len(plans)} 套达成目标（≤{target_risk}%）的最小代价降险方案，点击方案可一键预览效果。"
            if reached_target
            else f"受年龄等不可变因素影响，常规干预较难直接降至 {target_risk}% 以下，以下为可实现的最大幅度降险方案："
        )

        return {
            "current_risk": current_risk,
            "target_risk": target_risk,
            "already_achieved": False,
            "reached_target": reached_target,
            "message": msg,
            "plans": plans,
        }

    @staticmethod
    def _generate_advice(rec: dict, risk_level: str) -> list:
        tips = []
        if rec["ap_hi"] >= 140 or rec["ap_lo"] >= 90:
            tips.append(f"当前血压处于「{rec['bp_level']}」范围（{rec['ap_hi']}/{rec['ap_lo']} mmHg），建议低盐饮食并定期监测血压，必要时咨询心内科医生。")
        elif rec["ap_hi"] >= 120 or rec["ap_lo"] >= 80:
            tips.append("血压处于正常高值区间，建议减少高钠饮食、保持规律作息以预防高血压进展。")
        if rec["bmi"] >= 28:
            tips.append(f"BMI 为 {rec['bmi']}（肥胖），建议结合有氧运动与饮食热量管理逐步减重。")
        elif rec["bmi"] >= 24:
            tips.append(f"BMI 为 {rec['bmi']}（超重），建议每周保持 150 分钟以上中等强度运动。")
        if rec["cholesterol"] >= 2:
            tips.append("胆固醇水平偏高，建议减少反式脂肪与高胆固醇食物摄入，并定期复查血脂。")
        if rec["gluc"] >= 2:
            tips.append("血糖水平偏高，建议控制精制碳水与含糖饮料摄入，关注空腹血糖变化。")
        if rec["smoke"] == 1:
            tips.append("吸烟会显著损伤血管内皮，强烈建议制定戒烟计划。")
        if rec["active"] == 0:
            tips.append("当前缺乏规律运动，建议从每日快走 30 分钟开始逐步提升心肺耐力。")
        if not tips:
            tips.append("各项核心指标整体良好，建议继续保持均衡饮食、规律运动与年度常规体检。")
        if risk_level == "高风险":
            tips.insert(0, "综合模型评估提示心血管疾病风险较高（仅供数据可视化与辅助参考，不能替代临床诊断），建议尽快前往医院进行专业心血管评估。")
        return tips


predictor = CardioPredictor()
