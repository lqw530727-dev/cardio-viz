import io
import os
from datetime import datetime
from typing import List, Optional
from urllib.parse import quote

from llm_service import get_health_advice, is_llm_configured, load_llm_config, stream_health_advice
from schemas import AdvisorRequest

import pandas as pd
from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import case, desc, func
from sqlalchemy.orm import Session

from analytics_service import build_dashboard_data, build_risk_bins, get_gapminder_only
from database import Base, Patient, engine, get_db
from ml_service import compute_derived_fields, predictor
from paths import FRONTEND_DIR
from pdf_service import generate_dashboard_pdf, generate_predict_pdf
from schemas import (
    BatchDeleteRequest,
    CounterfactualRequest,
    DashboardPdfRequest,
    PaginatedPatients,
    PatientInput,
    PatientOut,
    PatientUpdate,
    PredictPdfRequest,
    PredictRequest,
    SimulateRequest,
)

Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="心血管疾病风险预测与可视化系统 API",
    description="提供患者数据增删改查、筛选全局统计、Gapminder 5维演进、What-If 干预模拟、反事实降险推荐与 PDF 直接导出接口。",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []
        self.data_version: int = 1

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def notify_change(self, action: str, detail: str = ""):
        self.data_version += 1
        payload = {
            "event": "data_changed",
            "action": action,
            "detail": detail,
            "version": self.data_version,
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        }
        dead = []
        for ws in self.active_connections:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)


ws_manager = ConnectionManager()


@app.websocket("/ws/updates")
async def websocket_updates(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        await websocket.send_json({"event": "connected", "version": ws_manager.data_version})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)


@app.get("/api/health", tags=["系统状态"])
def health_check():
    return {
        "status": "ok",
        "version": "2.0.0",
        "data_version": ws_manager.data_version,
        "model_metrics": predictor.metrics,
    }


@app.get("/api/records", response_model=PaginatedPatients, tags=["数据管理 CRUD"])
def list_records(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    gender: Optional[int] = Query(None, ge=1, le=2),
    cardio: Optional[int] = Query(None, ge=0, le=1),
    bp_level: Optional[str] = None,
    age_group: Optional[str] = None,
    cholesterol: Optional[int] = Query(None, ge=1, le=3),
    smoke: Optional[int] = Query(None, ge=0, le=1),
    min_age: Optional[float] = None,
    max_age: Optional[float] = None,
    record_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    q = db.query(Patient)
    if record_id is not None:
        q = q.filter(Patient.id == record_id)
    if gender is not None:
        q = q.filter(Patient.gender == gender)
    if cardio is not None:
        q = q.filter(Patient.cardio == cardio)
    if bp_level:
        q = q.filter(Patient.bp_level == bp_level)
    if age_group:
        q = q.filter(Patient.age_group == age_group)
    if cholesterol is not None:
        q = q.filter(Patient.cholesterol == cholesterol)
    if smoke is not None:
        q = q.filter(Patient.smoke == smoke)
    if min_age is not None:
        q = q.filter(Patient.age_years >= min_age)
    if max_age is not None:
        q = q.filter(Patient.age_years <= max_age)

    # 在分页前计算当前筛选条件下的全局统计（用于数据管理页顶部 KPI 卡片）
    agg = q.with_entities(
        func.count(Patient.id),
        func.coalesce(func.sum(Patient.cardio), 0),
        func.coalesce(func.avg(Patient.risk_score), 0.0),
        func.coalesce(func.sum(case((Patient.risk_score >= 65.0, 1), else_=0)), 0),
    ).one()

    total = int(agg[0] or 0)
    disease_count = int(agg[1] or 0)
    healthy_count = total - disease_count
    avg_risk = round(float(agg[2] or 0.0), 2)
    high_risk_count = int(agg[3] or 0)

    summary = {
        "total": total,
        "disease_count": disease_count,
        "healthy_count": healthy_count,
        "disease_rate": round(disease_count / total * 100, 2) if total > 0 else 0.0,
        "avg_risk_score": avg_risk,
        "high_risk_count": high_risk_count,
        "high_risk_rate": round(high_risk_count / total * 100, 2) if total > 0 else 0.0,
    }

    items = (
        q.order_by(desc(Patient.id))
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "summary": summary,
        "items": items,
    }


@app.get("/api/records/{record_id}", response_model=PatientOut, tags=["数据管理 CRUD"])
def get_record(record_id: int, db: Session = Depends(get_db)):
    obj = db.query(Patient).filter(Patient.id == record_id).first()
    if not obj:
        raise HTTPException(status_code=404, detail="未找到该条患者记录")
    return obj


@app.post("/api/records", response_model=PatientOut, tags=["数据管理 CRUD"])
async def create_record(payload: PatientInput, db: Session = Depends(get_db)):
    data = payload.model_dump()
    derived = compute_derived_fields(data)
    full = {**data, **derived}
    risk_score = predictor.predict_score(full)

    obj = Patient(
        age_years=data["age_years"],
        gender=data["gender"],
        height=data["height"],
        weight=data["weight"],
        bmi=derived["bmi"],
        ap_hi=data["ap_hi"],
        ap_lo=data["ap_lo"],
        pulse_pressure=derived["pulse_pressure"],
        bp_level=derived["bp_level"],
        age_group=derived["age_group"],
        cholesterol=data["cholesterol"],
        gluc=data["gluc"],
        smoke=data["smoke"],
        alco=data["alco"],
        active=data["active"],
        cardio=data["cardio"],
        risk_score=risk_score,
        updated_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)

    await ws_manager.notify_change("create", f"新增记录 ID={obj.id}")
    return obj


@app.put("/api/records/{record_id}", response_model=PatientOut, tags=["数据管理 CRUD"])
async def update_record(record_id: int, payload: PatientUpdate, db: Session = Depends(get_db)):
    obj = db.query(Patient).filter(Patient.id == record_id).first()
    if not obj:
        raise HTTPException(status_code=404, detail="未找到该条患者记录")

    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(obj, k, v)

    if obj.ap_hi <= obj.ap_lo:
        raise HTTPException(status_code=400, detail="收缩压（ap_hi）必须大于舒张压（ap_lo）")

    base_data = {
        "age_years": obj.age_years, "gender": obj.gender,
        "height": obj.height, "weight": obj.weight,
        "ap_hi": obj.ap_hi, "ap_lo": obj.ap_lo,
        "cholesterol": obj.cholesterol, "gluc": obj.gluc,
        "smoke": obj.smoke, "alco": obj.alco, "active": obj.active,
    }
    derived = compute_derived_fields(base_data)
    obj.bmi = derived["bmi"]
    obj.pulse_pressure = derived["pulse_pressure"]
    obj.bp_level = derived["bp_level"]
    obj.age_group = derived["age_group"]
    obj.risk_score = predictor.predict_score({**base_data, **derived})
    obj.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    db.commit()
    db.refresh(obj)

    await ws_manager.notify_change("update", f"更新记录 ID={obj.id}")
    return obj


@app.delete("/api/records/{record_id}", tags=["数据管理 CRUD"])
async def delete_record(record_id: int, db: Session = Depends(get_db)):
    obj = db.query(Patient).filter(Patient.id == record_id).first()
    if not obj:
        raise HTTPException(status_code=404, detail="未找到该条患者记录")
    db.delete(obj)
    db.commit()

    await ws_manager.notify_change("delete", f"删除记录 ID={record_id}")
    return {"message": "删除成功", "deleted_id": record_id}


@app.post("/api/records/batch-delete", tags=["数据管理 CRUD"])
async def batch_delete_records(req: BatchDeleteRequest, db: Session = Depends(get_db)):
    deleted = db.query(Patient).filter(Patient.id.in_(req.ids)).delete(synchronize_session=False)
    db.commit()
    await ws_manager.notify_change("batch_delete", f"批量删除 {deleted} 条记录")
    return {"message": f"成功删除 {deleted} 条记录", "deleted_count": deleted}


@app.post("/api/records/import-csv", tags=["数据管理 CRUD"])
async def import_csv(
    file: UploadFile = File(...),
    mode: str = Query("append", pattern="^(append|replace)$"),
    db: Session = Depends(get_db),
):
    content = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(content), sep=None, engine="python")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"CSV 解析失败：{e}")

    df.columns = [c.strip().lower() for c in df.columns]
    if "age_years" not in df.columns and "age" in df.columns:
        df["age_years"] = (df["age"] / 365.25).round(1) if df["age"].median() > 150 else df["age"].astype(float).round(1)

    req_cols = [
        "age_years", "gender", "height", "weight",
        "ap_hi", "ap_lo", "cholesterol", "gluc",
        "smoke", "alco", "active", "cardio"
    ]
    missing = [c for c in req_cols if c not in df.columns]
    if missing:
        raise HTTPException(status_code=400, detail=f"CSV 缺少必要列：{missing}")

    df = df[req_cols].dropna().copy()
    valid = (
        df["ap_hi"].between(70, 240)
        & df["ap_lo"].between(40, 150)
        & (df["ap_hi"] > df["ap_lo"])
        & df["height"].between(120, 220)
        & df["weight"].between(30, 200)
        & df["age_years"].between(18, 100)
    )
    df = df[valid].reset_index(drop=True)
    if len(df) == 0:
        raise HTTPException(status_code=400, detail="导入文件中没有符合生理范围的有效数据")

    derived_list = [compute_derived_fields(r) for r in df.to_dict(orient="records")]
    df["bmi"] = [d["bmi"] for d in derived_list]
    df["pulse_pressure"] = [d["pulse_pressure"] for d in derived_list]
    df["bp_level"] = [d["bp_level"] for d in derived_list]
    df["age_group"] = [d["age_group"] for d in derived_list]
    df["risk_score"] = predictor.predict_batch(df)
    df["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    if mode == "replace":
        db.query(Patient).delete()
        db.commit()

    records = df.to_dict(orient="records")
    db.bulk_insert_mappings(Patient, records)
    db.commit()

    await ws_manager.notify_change("import_csv", f"导入 {len(records)} 条记录（模式：{mode}）")
    return {"message": "导入成功", "imported_count": len(records), "mode": mode}


@app.get("/api/records/export/csv", tags=["数据管理 CRUD"])
def export_csv(db: Session = Depends(get_db)):
    rows = db.query(Patient).all()
    df = pd.DataFrame([{
        "id": r.id, "age_years": r.age_years, "gender": r.gender,
        "height": r.height, "weight": r.weight, "bmi": r.bmi,
        "ap_hi": r.ap_hi, "ap_lo": r.ap_lo, "pulse_pressure": r.pulse_pressure,
        "bp_level": r.bp_level, "age_group": r.age_group,
        "cholesterol": r.cholesterol, "gluc": r.gluc,
        "smoke": r.smoke, "alco": r.alco, "active": r.active,
        "cardio": r.cardio, "risk_score": r.risk_score, "updated_at": r.updated_at,
    } for r in rows])

    buf = io.StringIO()
    df.to_csv(buf, index=False, encoding="utf-8-sig")
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=cardio_export.csv"},
    )


@app.get("/api/analytics/dashboard", tags=["多维可视化分析"])
def get_dashboard(
    gender: Optional[int] = Query(None, ge=1, le=2),
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    cholesterol: Optional[int] = Query(None, ge=1, le=3),
    smoke: Optional[int] = Query(None, ge=0, le=1),
    cardio: Optional[int] = Query(None, ge=0, le=1),
    sample_size: int = Query(1200, ge=1, le=2147483647),
    point_mode: str = Query("sample", pattern="^(sample|full)$"),
    bubble_mode: Optional[str] = Query(None, pattern="^(sample|full)$"),
    bubble_sample_size: Optional[int] = Query(None, ge=1, le=2147483647),
    explorer_mode: Optional[str] = Query(None, pattern="^(sample|full)$"),
    explorer_sample_size: Optional[int] = Query(None, ge=1, le=2147483647),
    systolic_bin: Optional[int] = Query(None, ge=0, le=4),
    min_bmi: Optional[float] = Query(None, ge=0, allow_inf_nan=False),
    max_bmi: Optional[float] = Query(None, gt=0, allow_inf_nan=False),
    min_pulse_pressure: Optional[float] = Query(None, ge=0, allow_inf_nan=False),
    max_pulse_pressure: Optional[float] = Query(None, gt=0, allow_inf_nan=False),
    min_age: Optional[float] = Query(None, ge=0, allow_inf_nan=False),
    max_age_exclusive: Optional[float] = Query(None, gt=0, allow_inf_nan=False),
    min_risk_score: Optional[float] = Query(None, ge=0, le=100),
    max_risk_score: Optional[float] = Query(None, gt=0, le=100),
):
    bounds = ((min_bmi, max_bmi), (min_pulse_pressure, max_pulse_pressure),
              (min_age, max_age_exclusive), (min_risk_score, max_risk_score))
    if any(lower is not None and upper is not None and lower >= upper for lower, upper in bounds):
        raise HTTPException(status_code=422, detail="区间上限须大于下限")
    data = build_dashboard_data(
        gender=gender,
        age_group=age_group,
        bp_level=bp_level,
        cholesterol=cholesterol,
        smoke=smoke,
        cardio=cardio,
        sample_size=sample_size,
        point_mode=point_mode,
        bubble_mode=bubble_mode,
        bubble_sample_size=bubble_sample_size,
        explorer_mode=explorer_mode,
        explorer_sample_size=explorer_sample_size,
        systolic_bin=systolic_bin,
        min_bmi=min_bmi,
        max_bmi=max_bmi,
        min_pulse_pressure=min_pulse_pressure,
        max_pulse_pressure=max_pulse_pressure,
        min_age=min_age,
        max_age_exclusive=max_age_exclusive,
        min_risk_score=min_risk_score,
        max_risk_score=max_risk_score,
    )
    data["data_version"] = ws_manager.data_version
    return data


@app.get("/api/analytics/risk-bins", tags=["多维可视化分析"])
def get_risk_bins(
    gender: Optional[int] = Query(None, ge=1, le=2),
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    smoke: Optional[int] = Query(None, ge=0, le=1),
    cardio: Optional[int] = Query(None, ge=0, le=1),
    systolic_bin: Optional[int] = Query(None, ge=0, le=4),
):
    return build_risk_bins(gender=gender, age_group=age_group, bp_level=bp_level,
                           smoke=smoke, cardio=cardio, systolic_bin=systolic_bin)


@app.get("/api/analytics/gapminder", tags=["多维可视化分析"])
def get_gapminder(
    gender: Optional[int] = Query(None, ge=1, le=2),
    age_group: Optional[str] = None,
    bp_level: Optional[str] = None,
    cholesterol: Optional[int] = Query(None, ge=1, le=3),
    smoke: Optional[int] = Query(None, ge=0, le=1),
    cardio: Optional[int] = Query(None, ge=0, le=1),
):
    return get_gapminder_only(
        gender=gender,
        age_group=age_group,
        bp_level=bp_level,
        cholesterol=cholesterol,
        smoke=smoke,
        cardio=cardio,
    )


@app.post("/api/predict", tags=["心血管风险预测"])
async def predict_risk(payload: PredictRequest, db: Session = Depends(get_db)):
    data = payload.model_dump(exclude={"save_to_db"})
    result = predictor.predict_with_explanation(data)
    saved_id = None

    if payload.save_to_db:
        derived = result["derived_metrics"]
        obj = Patient(
            age_years=data["age_years"],
            gender=data["gender"],
            height=data["height"],
            weight=data["weight"],
            bmi=derived["bmi"],
            ap_hi=data["ap_hi"],
            ap_lo=data["ap_lo"],
            pulse_pressure=derived["pulse_pressure"],
            bp_level=derived["bp_level"],
            age_group=derived["age_group"],
            cholesterol=data["cholesterol"],
            gluc=data["gluc"],
            smoke=data["smoke"],
            alco=data["alco"],
            active=data["active"],
            cardio=1 if result["risk_probability"] >= 50 else 0,
            risk_score=result["risk_probability"],
            updated_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        )
        db.add(obj)
        db.commit()
        db.refresh(obj)
        saved_id = obj.id
        await ws_manager.notify_change("predict_save", f"预测记录入库 ID={obj.id}")

    result["saved_record_id"] = saved_id
    return result


@app.post("/api/predict/simulate", tags=["心血管风险预测"])
def simulate_what_if(payload: SimulateRequest):
    """What-If 健康干预模拟：对比基线状态与干预后状态的风险降幅与 SHAP 变化。"""
    return predictor.simulate_intervention(
        baseline=payload.baseline.model_dump(),
        simulated=payload.simulated.model_dump(),
    )


@app.post("/api/predict/counterfactual", tags=["心血管风险预测"])
def get_counterfactual_plans(payload: CounterfactualRequest):
    """AI 反事实最优降险路径推荐：锁定不可变特征，返回 2–3 套最小代价降险方案。"""
    return predictor.recommend_counterfactuals(
        data=payload.patient.model_dump(),
        target_risk=payload.target_risk,
        max_plans=payload.max_plans,
    )


def _pdf_download_response(pdf_bytes: bytes, filename: str) -> StreamingResponse:
    safe_name = filename if filename.lower().endswith(".pdf") else f"{filename}.pdf"
    encoded = quote(safe_name)
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename=\"report.pdf\"; filename*=UTF-8''{encoded}",
        },
    )


@app.post("/api/export/predict-pdf", tags=["PDF 报告直接导出"])
def export_predict_pdf(payload: PredictPdfRequest):
    """直接生成并返回心血管风险预测报告 PDF 文件流（非浏览器打印）。"""
    pdf_bytes = generate_predict_pdf(payload.model_dump())
    return _pdf_download_response(pdf_bytes, payload.filename)


@app.post("/api/export/dashboard-pdf", tags=["PDF 报告直接导出"])
def export_dashboard_pdf(payload: DashboardPdfRequest):
    """直接生成并返回多维可视化大屏分析报告 PDF 文件流（非浏览器打印）。"""
    pdf_bytes = generate_dashboard_pdf(payload.model_dump())
    return _pdf_download_response(pdf_bytes, payload.filename)

@app.get("/api/ai/status", tags=["AI 健康顾问"])
def ai_advisor_status():
    cfg = load_llm_config()
    return {"configured": is_llm_configured(cfg), "model": cfg.get("MODEL_NAME", "")}


@app.post("/api/ai/advisor", tags=["AI 健康顾问"])
async def ai_advisor_once(payload: AdvisorRequest):
    """一次性返回完整 JSON 回复（适合简单对接）。"""
    return await get_health_advice(
        patient=payload.patient.model_dump(),
        prediction=payload.prediction,
        simulation=payload.simulation,
        counterfactuals=payload.counterfactuals,
        history=[m.model_dump() for m in payload.history],
        question=payload.question,
    )


@app.post("/api/ai/advisor/stream", tags=["AI 健康顾问"])
async def ai_advisor_stream(payload: AdvisorRequest):
    """SSE 流式打字机输出接口（答辩展示效果更佳，断网自动兜底）。"""
    gen = stream_health_advice(
        patient=payload.patient.model_dump(),
        prediction=payload.prediction,
        simulation=payload.simulation,
        counterfactuals=payload.counterfactuals,
        history=[m.model_dump() for m in payload.history],
        question=payload.question,
    )
    return StreamingResponse(gen, media_type="text/event-stream")

# 挂载前端静态页面（兼容开发环境与 .exe 打包环境）
if os.path.exists(FRONTEND_DIR):
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
