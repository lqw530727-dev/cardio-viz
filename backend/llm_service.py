import json
import os
from typing import Any, AsyncGenerator, Dict, List, Optional

import httpx
from paths import LLM_CONFIG_PATH

SYSTEM_PROMPT = """你是一名严谨、专业且富有同理心的心血管健康管理顾问，服务于「心血管疾病风险预测与可视化系统」。
请严格遵守以下要求：
1. 必须紧扣用户提供的生理指标、LightGBM 预测风险概率、SHAP 关键归因因子（推高/降低风险）以及反事实降险方案，做出有数据依据的个体化解读，避免泛泛而谈。
2. 回答结构清晰、简洁易读（建议分点列出：核心风险归因解读、可落地饮食与运动方案、日常监测与复查建议）。
3. 严禁开具具体处方药名称及用药剂量；若提示高风险或显著高血压，务必建议前往正规医院心内科面诊。
4. 在回答末尾用一句话注明：本建议仅供健康管理与数据科普参考，不能替代执业医师临床诊断。"""


def load_llm_config() -> Dict[str, Any]:
    """实时读取本地 llm_config.json（支持环境变量覆盖），修改配置无需重启后端。"""
    cfg = {
        "API_KEY": "",
        "BASE_URL": "https://api.deepseek.com",
        "MODEL_NAME": "deepseek-chat",
        "TIMEOUT_SECONDS": 45,
    }
    if os.path.exists(LLM_CONFIG_PATH):
        try:
            with open(LLM_CONFIG_PATH, "r", encoding="utf-8") as f:
                file_cfg = json.load(f)
            if isinstance(file_cfg, dict):
                cfg.update(file_cfg)
        except Exception:
            pass

    if os.getenv("LLM_API_KEY"):
        cfg["API_KEY"] = os.getenv("LLM_API_KEY", "").strip()
    if os.getenv("LLM_BASE_URL"):
        cfg["BASE_URL"] = os.getenv("LLM_BASE_URL", "").strip()
    if os.getenv("LLM_MODEL_NAME"):
        cfg["MODEL_NAME"] = os.getenv("LLM_MODEL_NAME", "").strip()

    return cfg


def is_llm_configured(cfg: Optional[Dict[str, Any]] = None) -> bool:
    c = cfg or load_llm_config()
    key = str(c.get("API_KEY", "")).strip()
    return bool(key) and "填入你的" not in key and len(key) >= 10


def _normalize_chat_url(base_url: str) -> str:
    url = base_url.strip().rstrip("/")
    if url.endswith("/chat/completions"):
        return url
    if url.endswith("/v1"):
        return f"{url}/chat/completions"
    return f"{url}/v1/chat/completions"


def build_clinical_context(
    patient: Dict[str, Any],
    prediction: Dict[str, Any],
    simulation: Optional[Dict[str, Any]] = None,
    counterfactuals: Optional[List[Dict[str, Any]]] = None,
) -> str:
    lvl = {1: "正常", 2: "偏高", 3: "远高于正常"}
    dm = prediction.get("derived_metrics", {})
    gender_txt = "男" if patient.get("gender") == 2 else "女"

    lines = [
        "【患者当前生理与生活指标】",
        f"- 年龄：{patient.get('age_years')} 岁，性别：{gender_txt}，身高：{patient.get('height')} cm，体重：{patient.get('weight')} kg（BMI：{dm.get('bmi', '--')}，{dm.get('bmi_status', '')}）",
        f"- 血压：{patient.get('ap_hi')}/{patient.get('ap_lo')} mmHg（脉压差：{dm.get('pulse_pressure', '--')} mmHg，临床分级：{dm.get('bp_level', '--')}）",
        f"- 胆固醇：{lvl.get(patient.get('cholesterol'), '--')}，血糖：{lvl.get(patient.get('gluc'), '--')}",
        f"- 生活习惯：{'吸烟' if patient.get('smoke') else '不吸烟'} / {'饮酒' if patient.get('alco') else '不饮酒'} / {'规律运动' if patient.get('active') else '缺乏运动'}",
        "",
        "【机器学习模型风险评估与 SHAP 归因】",
        f"- 预测心血管患病概率：{prediction.get('risk_probability')}%（综合等级：{prediction.get('risk_level')}）",
    ]

    shaps = prediction.get("shap_contributions") or []
    if shaps:
        top_str = "；".join(
            f"{s.get('label')}={s.get('value')}（SHAP {s.get('shap_value'):+.3f}，{s.get('direction')}{'' if s.get('mutable', True) else '，不可变'}）"
            for s in shaps[:6]
        )
        lines.append(f"- 核心 SHAP 归因因子：{top_str}")

    if simulation:
        b_p = simulation.get("baseline", {}).get("risk_probability")
        s_p = simulation.get("simulated", {}).get("risk_probability")
        red = simulation.get("risk_reduction")
        lines.append(f"- What-If 模拟对比：原风险 {b_p}% → 模拟风险 {s_p}%（降幅 {red}%）")
        habits = simulation.get("lifestyle_comparison") or {}
        before, after = habits.get("baseline", {}), habits.get("simulated", {})
        options = {"smoke": ("不吸烟", "吸烟"), "alco": ("不饮酒", "饮酒"), "active": ("不规律运动", "规律运动")}
        transitions = [f"{label[before[k]]} → {label[after[k]]}" for k, label in options.items()
                       if before.get(k) in (0, 1) and after.get(k) in (0, 1)]
        if transitions:
            lines.append("- 生活方式（原始评估 → 模拟）：" + "；".join(transitions))

    if counterfactuals:
        lines.append("- 系统规划的反事实降险备选方案：")
        for cf in counterfactuals[:3]:
            changes = "、".join(cf.get("changes", []))
            lines.append(f"  * {cf.get('title')}：{changes} → 预期新风险 {cf.get('new_risk')}%")

    return "\n".join(lines)


def _build_messages(
    patient: Dict[str, Any],
    prediction: Dict[str, Any],
    simulation: Optional[Dict[str, Any]] = None,
    counterfactuals: Optional[List[Dict[str, Any]]] = None,
    history: Optional[List[Dict[str, str]]] = None,
    question: Optional[str] = None,
) -> List[Dict[str, str]]:
    context_text = build_clinical_context(patient, prediction, simulation, counterfactuals)
    messages: List[Dict[str, str]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": f"以下是患者的完整评估数据，请以此作为后续所有回答的依据：\n\n{context_text}"},
    ]

    if history:
        for h in history[-8:]:
            role = h.get("role", "user")
            content = str(h.get("content", "")).strip()
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content})

    user_q = (question or "").strip()
    if not user_q:
        user_q = "请结合上述风险概率、SHAP 归因排名与指标情况，为我做一份通俗、具体且可执行的个体化心血管健康解读与改善计划。"
    messages.append({"role": "user", "content": user_q})
    return messages


def _build_fallback_reply(prediction: Dict[str, Any], reason: str) -> str:
    advice_list = prediction.get("advice") or ["请保持清淡饮食、规律运动并定期监测血压与血脂。"]
    bullets = "\n".join(f"{i}. {tip}" for i, tip in enumerate(advice_list, 1))
    return (
        f"【离线规则兜底模式】（{reason}）\n\n"
        f"综合模型评估您的心血管风险概率为 **{prediction.get('risk_probability', '--')}%**（{prediction.get('risk_level', '--')}）。"
        f"基于当前指标为您生成基础健康建议：\n\n{bullets}\n\n"
        f"注：本建议仅供健康管理与数据科普参考，不能替代执业医师临床诊断。"
    )


async def get_health_advice(
    patient: Dict[str, Any],
    prediction: Dict[str, Any],
    simulation: Optional[Dict[str, Any]] = None,
    counterfactuals: Optional[List[Dict[str, Any]]] = None,
    history: Optional[List[Dict[str, str]]] = None,
    question: Optional[str] = None,
) -> Dict[str, Any]:
    cfg = load_llm_config()
    if not is_llm_configured(cfg):
        return {
            "reply": _build_fallback_reply(prediction, "尚未在 llm_config.json 中配置有效 API_KEY"),
            "source": "fallback",
            "model": "rule-engine",
        }

    url = _normalize_chat_url(cfg["BASE_URL"])
    headers = {
        "Authorization": f"Bearer {cfg['API_KEY'].strip()}",
        "Content-Type": "application/json",
    }
    body = {
        "model": cfg["MODEL_NAME"],
        "messages": _build_messages(patient, prediction, simulation, counterfactuals, history, question),
        "temperature": 0.4,
        "stream": False,
    }

    try:
        async with httpx.AsyncClient(timeout=float(cfg.get("TIMEOUT_SECONDS", 45))) as client:
            resp = await client.post(url, headers=headers, json=body)
            resp.raise_for_status()
            data = resp.json()
            reply = data["choices"][0]["message"]["content"]
            return {"reply": reply, "source": "llm", "model": cfg["MODEL_NAME"]}
    except Exception as exc:
        return {
            "reply": _build_fallback_reply(prediction, f"大模型接口暂不可用：{exc}"),
            "source": "fallback",
            "model": "rule-engine",
        }


async def stream_health_advice(
    patient: Dict[str, Any],
    prediction: Dict[str, Any],
    simulation: Optional[Dict[str, Any]] = None,
    counterfactuals: Optional[List[Dict[str, Any]]] = None,
    history: Optional[List[Dict[str, str]]] = None,
    question: Optional[str] = None,
) -> AsyncGenerator[str, None]:
    """SSE 流式打字机输出；若未配置 Key 或网络异常则平滑降级为本地规则建议。"""
    cfg = load_llm_config()
    if not is_llm_configured(cfg):
        fallback = _build_fallback_reply(prediction, "尚未在 llm_config.json 中配置有效 API_KEY")
        yield f"data: {json.dumps({'delta': fallback, 'source': 'fallback', 'done': True}, ensure_ascii=False)}\n\n"
        return

    url = _normalize_chat_url(cfg["BASE_URL"])
    headers = {
        "Authorization": f"Bearer {cfg['API_KEY'].strip()}",
        "Content-Type": "application/json",
    }
    body = {
        "model": cfg["MODEL_NAME"],
        "messages": _build_messages(patient, prediction, simulation, counterfactuals, history, question),
        "temperature": 0.4,
        "stream": True,
    }

    try:
        async with httpx.AsyncClient(timeout=float(cfg.get("TIMEOUT_SECONDS", 45))) as client:
            async with client.stream("POST", url, headers=headers, json=body) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    payload = line[5:].strip()
                    if payload == "[DONE]":
                        yield f"data: {json.dumps({'delta': '', 'source': 'llm', 'done': True}, ensure_ascii=False)}\n\n"
                        return
                    try:
                        chunk = json.loads(payload)
                        delta = chunk["choices"][0].get("delta", {}).get("content", "")
                        if delta:
                            yield f"data: {json.dumps({'delta': delta, 'source': 'llm', 'done': False}, ensure_ascii=False)}\n\n"
                    except Exception:
                        continue
        yield f"data: {json.dumps({'delta': '', 'source': 'llm', 'done': True}, ensure_ascii=False)}\n\n"
    except Exception as exc:
        fallback = _build_fallback_reply(prediction, f"大模型接口连接异常：{exc}")
        yield f"data: {json.dumps({'delta': fallback, 'source': 'fallback', 'done': True}, ensure_ascii=False)}\n\n"
