import os
from sqlalchemy import Column, Float, Integer, String, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "data", "cardio.db")
DATABASE_URL = f"sqlite:///{DB_PATH}"

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class Patient(Base):
    __tablename__ = "patients"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    age_years = Column(Float, nullable=False)
    gender = Column(Integer, nullable=False, index=True)          # 1: 女, 2: 男
    height = Column(Integer, nullable=False)                      # cm
    weight = Column(Float, nullable=False)                        # kg
    bmi = Column(Float, nullable=False)
    ap_hi = Column(Integer, nullable=False)                       # 收缩压
    ap_lo = Column(Integer, nullable=False)                       # 舒张压
    pulse_pressure = Column(Integer, nullable=False)              # 脉压差
    bp_level = Column(String(20), nullable=False, index=True)     # 血压分级
    age_group = Column(String(20), nullable=False, index=True)    # 年龄段
    cholesterol = Column(Integer, nullable=False, index=True)     # 1正常 2偏高 3远高于正常
    gluc = Column(Integer, nullable=False)                        # 1正常 2偏高 3远高于正常
    smoke = Column(Integer, nullable=False)                       # 0否 1是
    alco = Column(Integer, nullable=False)                        # 0否 1是
    active = Column(Integer, nullable=False)                      # 0否 1是
    cardio = Column(Integer, nullable=False, index=True)          # 0健康 1患病
    risk_score = Column(Float, nullable=False)                    # 模型预测风险分(0-100)
    updated_at = Column(String(30), nullable=False)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
