import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

STORAGE_DIR = Path(os.getenv("STORAGE_DIR", BASE_DIR / "storage")).resolve()
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'clipmind_cuts.db'}")

USE_CELERY = os.getenv("USE_CELERY", "0") == "1"
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

MAX_VIDEO_MINUTES = int(os.getenv("MAX_VIDEO_MINUTES", "240"))
MAX_CLIP_MINUTES = int(os.getenv("MAX_CLIP_MINUTES", "30"))
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "2048"))
MAX_VIDEO_HEIGHT = int(os.getenv("MAX_VIDEO_HEIGHT", "720"))
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,https://clip-cutter-frontend.onrender.com").split(",") if o.strip()]
YTDLP_COOKIES_FILE = os.getenv("YTDLP_COOKIES_FILE") or None


# ---- storage layout:  storage/jobs/<job_id>/{source.*, transcript.json, clips/<clip_id>.{mp4,jpg}} ----
def job_dir(job_id: str) -> Path:
    p = STORAGE_DIR / "jobs" / job_id
    p.mkdir(parents=True, exist_ok=True)
    return p


def clip_path(job_id: str, clip_id: str) -> Path:
    d = job_dir(job_id) / "clips"
    d.mkdir(exist_ok=True)
    return d / f"{clip_id}.mp4"


def thumb_path(job_id: str, clip_id: str) -> Path:
    return clip_path(job_id, clip_id).with_suffix(".jpg")


def find_source(job_id: str) -> Path | None:
    for p in sorted(job_dir(job_id).glob("source.*")):
        if p.suffix not in (".part", ".ytdl"):
            return p
    return None
