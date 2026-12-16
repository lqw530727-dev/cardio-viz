from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field, model_validator


class PatientInput(BaseModel):
    age_years: float = Field(..., ge=18, le=100, description="年龄（岁）")
    gender: int = Field(..., ge=1, le=2, description="性别：1=女，2=男")
    height: int = Field(..., ge=120, le=220, description="身高（cm）")
    weight: float = Field(..., ge=30, le=200, description="体重（kg）")
    ap_hi: int = Field(..., ge=70, le=240, description="收缩压（高压 mmHg）")
    ap_lo: int = Field(..., ge=40, le=150, description="舒张压（低压 mmHg）")
    cholesterol: int = Field(..., ge=1, le=3, description="胆固醇：1正常 2偏高 3很高")
    gluc: int = Field(..., ge=1, le=3, description="血糖：1正常 2偏高 3很高")
    smoke: int = Field(..., ge=0, le=1, description="是否吸烟：0否 1是")
    alco: int = Field(..., ge=0, le=1, description="是否饮酒：0否 1是")
    active: int = Field(..., ge=0, le=1, description="是否规律运动：0否 1是")
    cardio: int = Field(0, ge=0, le=1, description="是否确诊心血管疾病：0否 1是")

    @model_validator(mode="after")
    def validate_bp(self):
        if self.ap_hi <= self.ap_lo:
            raise ValueError("收缩压（ap_hi）必须大于舒张压（ap_lo）")
        return self


class PatientUpdate(BaseModel):
    age_years: Optional[float] = Field(None, ge=18, le=100)
    gender: Optional[int] = Field(None, ge=1, le=2)
    height: Optional[int] = Field(None, ge=120, le=220)
    weight: Optional[float] = Field(None, ge=30, le=200)
    ap_hi: Optional[int] = Field(None, ge=70, le=240)
    ap_lo: Optional[int] = Field(None, ge=40, le=150)
    cholesterol: Optional[int] = Field(None, ge=1, le=3)
    gluc: Optional[int] = Field(None, ge=1, le=3)
    smoke: Optional[int] = Field(None, ge=0, le=1)
    alco: Optional[int] = Field(None, ge=0, le=1)
    active: Optional[int] = Field(None, ge=0, le=1)
    cardio: Optional[int] = Field(None, ge=0, le=1)


class PatientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    age_years: float
    gender: int
    height: int
    weight: float
    bmi: float
    ap_hi: int
    ap_lo: int
    pulse_pressure: int
    bp_level: str
    age_group: str
    cholesterol: int
    gluc: int
    smoke: int
    alco: int
    active: int
    cardio: int
    risk_score: float
    updated_at: str


class PaginatedPatients(BaseModel):
    total: int
    page: int
    page_size: int
    items: List[PatientOut]


class BatchDeleteRequest(BaseModel):
    ids: List[int] = Field(..., min_length=1)


class PredictRequest(BaseModel):
    age_years: float = Field(..., ge=18, le=100)
    gender: int = Field(..., ge=1, le=2)
    height: int = Field(..., ge=120, le=220)
    weight: float = Field(..., ge=30, le=200)
    ap_hi: int = Field(..., ge=70, le=240)
    ap_lo: int = Field(..., ge=40, le=150)
    cholesterol: int = Field(..., ge=1, le=3)
    gluc: int = Field(..., ge=1, le=3)
    smoke: int = Field(..., ge=0, le=1)
    alco: int = Field(..., ge=0, le=1)
    active: int = Field(..., ge=0, le=1)
    save_to_db: bool = Field(False, description="是否将预测记录存入后台数据库并刷新大屏")

    @model_validator(mode="after")
    def validate_bp(self):
        if self.ap_hi <= self.ap_lo:
            raise ValueError("收缩压（ap_hi）必须大于舒张压（ap_lo）")
        return self
