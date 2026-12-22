import base64
import io
import os
from datetime import datetime
from typing import Any, Dict, List

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

_REGISTERED_FONT = None


def _get_cn_font() -> str:
    """自动注册中文字体（优先系统微软雅黑/黑体/Noto，兜底 ReportLab 内置 STSong-Light）。"""
    global _REGISTERED_FONT
    if _REGISTERED_FONT:
        return _REGISTERED_FONT

    candidates = [
        ("CnFont", r"C:\Windows\Fonts\msyh.ttc", 0),
        ("CnFont", r"C:\Windows\Fonts\msyh.ttf", None),
        ("CnFont", r"C:\Windows\Fonts\simhei.ttf", None),
        ("CnFont", r"C:\Windows\Fonts\simsun.ttc", 0),
        ("CnFont", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 0),
        ("CnFont", "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc", 0),
        ("CnFont", "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", 0),
    ]
    for name, path, sub_idx in candidates:
        if os.path.exists(path):
            try:
                if sub_idx is not None:
                    pdfmetrics.registerFont(TTFont(name, path, subfontIndex=sub_idx))
                else:
                    pdfmetrics.registerFont(TTFont(name, path))
                _REGISTERED_FONT = name
                return name
            except Exception:
                continue

    # 无外部字体时使用 ReportLab 原生简体中文 CID 字体，绝不出现乱码方块
    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    _REGISTERED_FONT = "STSong-Light"
    return _REGISTERED_FONT


def _build_styles(font_name: str) -> dict:
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "CnTitle", parent=base["Title"], fontName=font_name,
            fontSize=18, leading=24, textColor=colors.HexColor("#0f172a"), spaceAfter=4,
        ),
        "subtitle": ParagraphStyle(
            "CnSubtitle", parent=base["Normal"], fontName=font_name,
            fontSize=9.5, leading=14, textColor=colors.HexColor("#475569"), spaceAfter=12,
        ),
        "h2": ParagraphStyle(
            "CnH2", parent=base["Heading2"], fontName=font_name,
            fontSize=12.5, leading=18, textColor=colors.HexColor("#1d4ed8"),
            spaceBefore=10, spaceAfter=6,
        ),
        "body": ParagraphStyle(
            "CnBody", parent=base["Normal"], fontName=font_name,
            fontSize=9.8, leading=15, textColor=colors.HexColor("#1e293b"), spaceAfter=4,
        ),
        "caption": ParagraphStyle(
            "CnCaption", parent=base["Normal"], fontName=font_name,
            fontSize=9, leading=13, textColor=colors.HexColor("#475569"), spaceAfter=8,
        ),
        "disclaimer": ParagraphStyle(
            "CnDisclaimer", parent=base["Normal"], fontName=font_name,
            fontSize=8.5, leading=12, textColor=colors.HexColor("#64748b"), spaceBefore=10,
        ),
    }


def _decode_chart_image(data_url: str, max_width_mm: float = 170.0, max_height_mm: float = 95.0):
    if not data_url:
        return None
    try:
        raw_b64 = data_url.split(",", 1)[1] if "," in data_url else data_url
        img_bytes = base64.b64decode(raw_b64)
        bio = io.BytesIO(img_bytes)
        reader = ImageReader(bio)
        iw, ih = reader.getSize()
        if iw <= 0 or ih <= 0:
            return None
        max_w = max_width_mm * mm
        max_h = max_height_mm * mm
        scale = min(max_w / iw, max_h / ih)
        bio.seek(0)
        return Image(bio, width=iw * scale, height=ih * scale)
    except Exception:
        return None


def _styled_table(rows: List[List[str]], col_widths: List[float], font_name: str) -> Table:
    tbl = Table(rows, colWidths=col_widths)
    tbl.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTSIZE", (0, 0), (-1, -1), 9.2),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eff6ff")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#1e3a8a")),
        ("TEXTCOLOR", (0, 1), (-1, -1), colors.HexColor("#0f172a")),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
    ]))
    return tbl


def generate_predict_pdf(payload: Dict[str, Any]) -> bytes:
    """生成心血管疾病个体风险预测与干预分析 PDF 报告。"""
    font_name = _get_cn_font()
    styles = _build_styles(font_name)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
    )

    story = []
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    story.append(Paragraph("心血管疾病风险评估与健康干预报告", styles["title"]))
    story.append(Paragraph(f"生成时间：{now_str} ｜ 预测引擎：LightGBM + SHAP 可解释性模型", styles["subtitle"]))

    p = payload.get("patient", {})
    pred = payload.get("prediction", {})
    dm = pred.get("derived_metrics", {})

    lvl_map = {1: "正常", 2: "偏高", 3: "远高于正常"}
    gender_txt = "男" if p.get("gender") == 2 else "女"

    # 1. 综合评估结果
    story.append(Paragraph("一、综合风险评估结论", styles["h2"]))
    risk_prob = pred.get("risk_probability", "--")
    risk_lvl = pred.get("risk_level", "--")
    summary_rows = [
        ["评估项目", "结果", "临床衍生指标", "数值"],
        ["模型预测患病概率", f"{risk_prob}%", "体质指数 BMI", f"{dm.get('bmi', '--')} ({dm.get('bmi_status', '')})"],
        ["综合风险等级", str(risk_lvl), "血压临床分级", str(dm.get("bp_level", "--"))],
        ["血压（高压/低压）", f"{p.get('ap_hi', '--')} / {p.get('ap_lo', '--')} mmHg", "脉压差", f"{dm.get('pulse_pressure', '--')} mmHg"],
    ]
    story.append(_styled_table(summary_rows, [38 * mm, 48 * mm, 38 * mm, 50 * mm], font_name))

    # 若包含 What-If 模拟结果
    sim = payload.get("simulation")
    if sim:
        story.append(Paragraph("二、What-If 健康干预模拟对比", styles["h2"]))
        b_prob = sim.get("baseline", {}).get("risk_probability", "--")
        s_prob = sim.get("simulated", {}).get("risk_probability", "--")
        red = sim.get("risk_reduction", 0)
        trans = sim.get("level_transition", "--")
        story.append(Paragraph(
            f"干预前风险：<b>{b_prob}%</b> → 干预后模拟风险：<b>{s_prob}%</b>（风险变化：<b>{'↓' if red >= 0 else '↑'} {abs(red)}%</b>，等级跃迁：{trans}）",
            styles["body"],
        ))
        habits = sim.get("lifestyle_comparison") or {}
        before, after = habits.get("baseline", {}), habits.get("simulated", {})
        options = {"smoke": ("不吸烟", "吸烟"), "alco": ("不饮酒", "饮酒"), "active": ("不规律运动", "规律运动")}
        transitions = [f"{label[before[k]]} → {label[after[k]]}" for k, label in options.items()
                       if before.get(k) in (0, 1) and after.get(k) in (0, 1)]
        if transitions:
            story.append(Paragraph("生活方式（原始评估 → 模拟）：" + "；".join(transitions), styles["body"]))

    # 2. 个人基础指标明细
    story.append(Paragraph("三、输入生理与生活方式指标", styles["h2"]))
    info_rows = [
        ["年龄", f"{p.get('age_years', '--')} 岁", "性别", gender_txt],
        ["身高 / 体重", f"{p.get('height', '--')} cm / {p.get('weight', '--')} kg", "胆固醇 / 血糖", f"{lvl_map.get(p.get('cholesterol'), '--')} / {lvl_map.get(p.get('gluc'), '--')}"],
        ["吸烟 / 饮酒", f"{'吸烟' if p.get('smoke') else '不吸烟'} / {'饮酒' if p.get('alco') else '不饮酒'}", "规律运动", "是" if p.get("active") else "否"],
    ]
    story.append(_styled_table(info_rows, [32 * mm, 55 * mm, 32 * mm, 55 * mm], font_name))

    # 3. 嵌入前端导出的高清可视化图表
    charts = payload.get("charts") or []
    if charts:
        story.append(Paragraph("四、风险评估与 SHAP 归因可视化图表", styles["h2"]))
        for ch in charts:
            img = _decode_chart_image(ch.get("data_url", ""), max_width_mm=170, max_height_mm=88)
            if img:
                story.append(Paragraph(f"• {ch.get('title', '分析图表')}", styles["caption"]))
                story.append(img)
                story.append(Spacer(1, 5 * mm))

    # 4. 反事实降险推荐方案（如有）
    cfs = payload.get("counterfactuals") or []
    if cfs:
        story.append(Paragraph("五、AI 反事实最优降险推荐路径", styles["h2"]))
        cf_rows = [["方案名称", "策略类型", "具体干预动作", "预期新风险"]]
        for item in cfs:
            actions = "；".join(item.get("changes", []))
            cf_rows.append([
                Paragraph(str(item.get("title", "")), styles["body"]),
                Paragraph(str(item.get("strategy_tag", "")), styles["body"]),
                Paragraph(actions, styles["body"]),
                f"{item.get('new_risk', '--')}% (↓{item.get('risk_reduction', 0)}%)",
            ])
        story.append(_styled_table(cf_rows, [34 * mm, 28 * mm, 82 * mm, 30 * mm], font_name))

    # 5. 健康干预建议
    advice = pred.get("advice") or []
    if advice:
        story.append(Paragraph("六、个性化健康干预建议", styles["h2"]))
        for idx, tip in enumerate(advice, 1):
            story.append(Paragraph(f"{idx}. {tip}", styles["body"]))

    story.append(Paragraph(
        "免责声明：本报告基于公开心血管流行病学数据与机器学习模型自动生成，仅用于大数据可视化教学演示与健康风险辅助参考，不能替代执业医师的临床诊断与治疗方案。",
        styles["disclaimer"],
    ))

    doc.build(story)
    return buf.getvalue()


def generate_dashboard_pdf(payload: Dict[str, Any]) -> bytes:
    """生成多维可视化大屏分析 PDF 报告。"""
    font_name = _get_cn_font()
    styles = _build_styles(font_name)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
    )

    story = []
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    story.append(Paragraph("心血管疾病多维数据可视化分析报告", styles["title"]))
    story.append(Paragraph(f"导出时间：{now_str} ｜ 数据来源：心血管疾病风险预测与可视化系统后台实时库", styles["subtitle"]))

    filters = payload.get("filters") or {}
    active_filters = [f"{k}={v}" for k, v in filters.items() if v not in ("", None)]
    filter_txt = "；".join(active_filters) if active_filters else "全量样本（未启用额外筛选条件）"
    story.append(Paragraph(f"当前筛选条件：{filter_txt}", styles["body"]))

    ov = payload.get("overview") or {}
    story.append(Paragraph("一、核心群体指标概览（KPI）", styles["h2"]))
    kpi_rows = [
        ["指标名称", "当前数值", "指标名称", "当前数值"],
        ["筛选样本总量", f"{ov.get('total_count', 0)} 人", "心血管患病率", f"{ov.get('disease_rate', 0)}% ({ov.get('disease_count', 0)} 人)"],
        ["群体平均收缩压", f"{ov.get('avg_ap_hi', 0)} mmHg", "平均年龄 / BMI", f"{ov.get('avg_age', 0)} 岁 / {ov.get('avg_bmi', 0)}"],
        ["模型高风险占比", f"{ov.get('high_risk_rate', 0)}%", "高风险人数（≥65%）", f"{ov.get('high_risk_count', 0)} 人"],
    ]
    story.append(_styled_table(kpi_rows, [38 * mm, 48 * mm, 40 * mm, 48 * mm], font_name))

    charts = payload.get("charts") or []
    if charts:
        story.append(Paragraph("二、多维可视化分析视图", styles["h2"]))
        for ch in charts:
            img = _decode_chart_image(ch.get("data_url", ""), max_width_mm=170, max_height_mm=92)
            if img:
                story.append(Paragraph(f"• {ch.get('title', '可视化视图')}", styles["caption"]))
                story.append(img)
                story.append(Spacer(1, 5 * mm))

    doc.build(story)
    return buf.getvalue()
