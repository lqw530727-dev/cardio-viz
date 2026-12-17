from sqlalchemy import Column, Float, Integer, String, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from paths import DB_PATH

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
    gender = Column(Integer, nullable=False, index=True)
    height = Column(Integer, nullable=False)
    weight = Column(Float, nullable=False)
    bmi = Column(Float, nullable=False)
    ap_hi = Column(Integer, nullable=False)
    ap_lo = Column(Integer, nullable=False)
    pulse_pressure = Column(Integer, nullable=False)
    bp_level = Column(String(20), nullable=False, index=True)
    age_group = Column(String(20), nullable=False, index=True)
    cholesterol = Column(Integer, nullable=False, index=True)
    gluc = Column(Integer, nullable=False)
    smoke = Column(Integer, nullable=False)
    alco = Column(Integer, nullable=False)
    active = Column(Integer, nullable=False)
    cardio = Column(Integer, nullable=False, index=True)
    risk_score = Column(Float, nullable=False)
    updated_at = Column(String(30), nullable=False)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
