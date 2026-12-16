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

        if risk_pct < 35:
            risk_level = "低风险"
        elif risk_pct < 65:
            risk_level = "中风险"
        else:
            risk_level = "高风险"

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
