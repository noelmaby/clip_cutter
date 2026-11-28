import json
import re
import shutil
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from .config import (CORS_ORIGINS, MAX_CLIP_MINUTES, MAX_UPLOAD_MB, MAX_VIDEO_MINUTES, STORAGE_DIR, USE_CELERY,
                     clip_path, find_source, job_dir, thumb_path)
from .db import Clip, Job, SessionLocal, init_db
from .errors import PipelineError
from .pipeline import fmt
from .runner import submit
from .services.clipper import cut_clip, ffmpeg_available, probe_duration
from .services.youtube import extract_video_id, fetch_metadata

STAGES = [("fetching", "Fetching video"), ("clips", "Cutting your clips")]
MAX_RANGES = 20


@asynccontextmanager
async def lifespan(_: FastAPI):
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    init_db()
    if not USE_CELERY:  # in-process workers die with the server, so anything unfinished is orphaned
        with SessionLocal() as db:
            for j in db.query(Job).filter(Job.status.in_(["queued", "processing"])).all():
                j.status, j.error = "failed", "The server restarted while this video was processing. Please try again."
            db.commit()
    yield


app = FastAPI(title="ClipMind API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(PipelineError)
async def _pipeline_error(_, exc: PipelineError):
    return JSONResponse({"detail": exc.message}, status_code=exc.status_code)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------- schemas ----------
class Range(BaseModel):
    start: float = Field(ge=0)  # seconds
    end: float = Field(gt=0)
    title: str | None = Field(None, max_length=120)


class MetaIn(BaseModel):
    url: str


class ClipPatch(BaseModel):
    start: float | None = Field(None, ge=0)
    end: float | None = Field(None, gt=0)
    title: str | None = Field(None, max_length=120)


# ---------- helpers ----------
def clip_out(c: Clip) -> dict:
    return {
        "id": c.id, "title": c.title, "start": c.start, "end": c.end, "duration": round(c.end - c.start, 1),
        "status": c.status, "error": c.error,
        "video_url": f"/api/clips/{c.id}/video?v={c.rev}", "thumb_url": f"/api/clips/{c.id}/thumb?v={c.rev}",
        "download_url": f"/api/clips/{c.id}/download",
    }


def job_out(j: Job) -> dict:
    return {
        "id": j.id, "source_type": j.source_type, "url": j.url, "title": j.title, "channel": j.channel,
        "thumbnail": j.thumbnail, "duration": j.duration, "status": j.status, "stage": j.stage,
        "progress": j.progress, "error": j.error, "created_at": j.created_at.isoformat() + "Z",
        "stages": [{"id": i, "label": l} for i, l in STAGES], "clips": [clip_out(c) for c in j.clips],
    }


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:50] or "clip"


def _check_range(start: float, end: float, duration: float | None) -> tuple[float, float]:
    """Validate (and clamp the end of) a time range, with messages written for end users."""
    if end <= start:
        raise PipelineError("End time must be after the start time.", 422)
    if end - start < 1:
        raise PipelineError("A clip must be at least 1 second long.", 422)
    if end - start > MAX_CLIP_MINUTES * 60:
        raise PipelineError(f"A clip can be at most {MAX_CLIP_MINUTES} minutes long.", 422)
    if duration:
        if start >= duration:
            raise PipelineError(f"Start time ({fmt(start)}) is past the end of the video ({fmt(duration)}).", 422)
        end = min(end, duration)
    return start, end


def _require_rights(rights: bool):
    if not rights:
        raise PipelineError("Confirm that you own this video or have permission to use it.", 400)


def _check_video_length(duration: float):
    if duration > MAX_VIDEO_MINUTES * 60:
        raise PipelineError(f"Videos longer than {MAX_VIDEO_MINUTES} minutes aren't supported on this server.", 422)


def _get_job(db, job_id: str) -> Job:
    j = db.get(Job, job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    return j


def _get_clip(db, clip_id: str) -> Clip:
    c = db.get(Clip, clip_id)
    if not c:
        raise HTTPException(404, "Clip not found")
    return c


def _new_clip(job_id: str, r: Range, n: int, start: float, end: float) -> Clip:
    return Clip(id=str(uuid.uuid4()), job_id=job_id, title=(r.title or "").strip() or f"Clip {n}",
                start=round(start, 3), end=round(end, 3), status="processing", rev=0)


async def _save_watermark(upload: UploadFile | None, job_id: str) -> None:
    if not upload or not upload.filename:
        return
    ext = Path(upload.filename).suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise PipelineError("Watermark must be a PNG, JPG or WEBP image.", 415)
    data = await upload.read(5 * 1024 * 1024 + 1)
    if not data or len(data) > 5 * 1024 * 1024:
        raise PipelineError("Watermark image must be smaller than 5 MB.", 413)
    (job_dir(job_id) / f"watermark{ext}").write_bytes(data)


def _cut(job: Job, clip: Clip) -> None:
    src = find_source(job.id)
    if not src:
        raise HTTPException(410, "The source video is no longer on the server. Start a new job.")
    watermark = next(iter(job_dir(job.id).glob("watermark.*")), None)
    cut_clip(src, clip.start, clip.end, clip_path(job.id, clip.id), thumb_path(job.id, clip.id), watermark)
    clip.rev += 1
    clip.status, clip.error = "ready", None


# ---------- routes ----------
@app.get("/api/health")
def health():
    return {"ok": True, "ffmpeg": ffmpeg_available(), "celery": USE_CELERY}


@app.post("/api/metadata")
def metadata(body: MetaIn):
    vid = extract_video_id(body.url)
    if not vid:
        raise PipelineError("That doesn't look like a YouTube video URL.", 422)
    meta = fetch_metadata(f"https://www.youtube.com/watch?v={vid}")
    return {**meta, "video_id": vid, "max_minutes": MAX_VIDEO_MINUTES, "max_clip_minutes": MAX_CLIP_MINUTES}


@app.post("/api/jobs", status_code=202)
async def create_job(url: str = Form(...), ranges: str = Form(...), rights_confirmed: bool = Form(False),
                     watermark: UploadFile | None = File(None), db=Depends(get_db)):
    _require_rights(rights_confirmed)
    try:
        rs = [Range(**r) for r in json.loads(ranges)][:MAX_RANGES]
    except Exception:
        raise PipelineError("The time ranges are invalid.", 422)
    if not rs:
        raise PipelineError("Add at least one start and end time.", 422)
    vid = extract_video_id(url)
    if not vid:
        raise PipelineError("That doesn't look like a YouTube video URL.", 422)
    url = f"https://www.youtube.com/watch?v={vid}"
    meta = fetch_metadata(url)
    _check_video_length(meta["duration"])
    job = Job(id=str(uuid.uuid4()), source_type="youtube", url=url, video_id=vid, title=meta["title"],
              channel=meta["channel"], thumbnail=meta["thumbnail"], duration=meta["duration"], status="queued")
    await _save_watermark(watermark, job.id)
    for n, r in enumerate(rs, 1):
        s, e = _check_range(r.start, r.end, meta["duration"])
        job.clips.append(_new_clip(job.id, r, n, s, e))
    db.add(job)
    db.commit()
    submit(job.id)
    return job_out(job)


@app.post("/api/jobs/upload", status_code=202)
async def create_upload_job(file: UploadFile = File(...), ranges: str = Form(...), rights_confirmed: bool = Form(False),
                      watermark: UploadFile | None = File(None), db=Depends(get_db)):
    _require_rights(rights_confirmed)
    try:
        rs = [Range(**r) for r in json.loads(ranges)][:MAX_RANGES]
    except Exception:
        raise PipelineError("The time ranges are invalid.", 422)
    if not rs:
        raise PipelineError("Add at least one start and end time.", 422)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"}:
        raise PipelineError("Unsupported file type. Upload an MP4, MOV, MKV, WEBM, M4V or AVI file.", 415)
    job_id = str(uuid.uuid4())
    dest = job_dir(job_id) / f"source{ext}"
    size, limit = 0, MAX_UPLOAD_MB * 1024 * 1024
    try:
        await _save_watermark(watermark, job_id)
        with open(dest, "wb") as f:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise PipelineError(f"File is larger than the {MAX_UPLOAD_MB} MB upload limit.", 413)
                f.write(chunk)
        duration = probe_duration(dest)
        _check_video_length(duration)
        job = Job(id=job_id, source_type="upload", title=Path(file.filename).stem, channel="Uploaded file",
                  duration=duration, status="queued")
        for n, r in enumerate(rs, 1):
            s, e = _check_range(r.start, r.end, duration)
            job.clips.append(_new_clip(job_id, r, n, s, e))
    except Exception:
        shutil.rmtree(job_dir(job_id), ignore_errors=True)
        raise
    db.add(job)
    db.commit()
    submit(job.id)
    return job_out(job)


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str, db=Depends(get_db)):
    return job_out(_get_job(db, job_id))


@app.delete("/api/jobs/{job_id}", status_code=204)
def delete_job(job_id: str, db=Depends(get_db)):
    db.delete(_get_job(db, job_id))
    db.commit()
    shutil.rmtree(STORAGE_DIR / "jobs" / job_id, ignore_errors=True)


@app.post("/api/jobs/{job_id}/clips")
def add_clip(job_id: str, r: Range, db=Depends(get_db)):
    """Cut another time range from a video that has already been fetched."""
    job = _get_job(db, job_id)
    if job.status != "done":
        raise HTTPException(409, "Wait until the current clips have finished.")
    if len(job.clips) >= 50:
        raise HTTPException(409, "This video already has 50 clips.")
    s, e = _check_range(r.start, r.end, job.duration)
    clip = _new_clip(job.id, r, len(job.clips) + 1, s, e)
    db.add(clip)
    _cut(job, clip)
    db.commit()
    return clip_out(clip)


@app.get("/api/jobs/{job_id}/zip")
def download_zip(job_id: str, db=Depends(get_db)):
    job = _get_job(db, job_id)
    ready = [c for c in job.clips if c.status == "ready" and clip_path(job.id, c.id).exists()]
    if not ready:
        raise HTTPException(404, "No clips to download yet.")
    zpath = job_dir(job.id) / "clips.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_STORED) as z:  # MP4 is already compressed
        for i, c in enumerate(ready, 1):
            z.write(clip_path(job.id, c.id), f"{i:02d}-{_slug(c.title)}.mp4")
    return FileResponse(zpath, media_type="application/zip", filename=f"{_slug(job.title)}-clips.zip")


@app.get("/api/clips/{clip_id}/video")
def clip_video(clip_id: str, db=Depends(get_db)):
    c = _get_clip(db, clip_id)
    p = clip_path(c.job_id, c.id)
    if not p.exists():
        raise HTTPException(404, "Clip file not found")
    return FileResponse(p, media_type="video/mp4")  # Starlette serves Range requests, so seeking works


@app.get("/api/clips/{clip_id}/thumb")
def clip_thumb(clip_id: str, db=Depends(get_db)):
    c = _get_clip(db, clip_id)
    p = thumb_path(c.job_id, c.id)
    if not p.exists():
        raise HTTPException(404, "Thumbnail not found")
    return FileResponse(p, media_type="image/jpeg")


@app.get("/api/clips/{clip_id}/download")
def clip_download(clip_id: str, db=Depends(get_db)):
    c = _get_clip(db, clip_id)
    p = clip_path(c.job_id, c.id)
    if not p.exists():
        raise HTTPException(404, "Clip file not found")
    name = f"{_slug(c.title)}_{fmt(c.start).replace(':', '-')}_to_{fmt(c.end).replace(':', '-')}.mp4"
    return FileResponse(p, media_type="video/mp4", filename=name)


@app.patch("/api/clips/{clip_id}")
def adjust_clip(clip_id: str, body: ClipPatch, db=Depends(get_db)):
    clip = _get_clip(db, clip_id)
    job = _get_job(db, clip.job_id)
    if body.title is not None:
        clip.title = body.title.strip() or clip.title
    if body.start is not None or body.end is not None:
        s, e = _check_range(clip.start if body.start is None else body.start,
                            clip.end if body.end is None else body.end, job.duration)
        clip.start, clip.end = round(s, 3), round(e, 3)
        _cut(job, clip)
    db.commit()
    return clip_out(clip)


@app.delete("/api/clips/{clip_id}", status_code=204)
def delete_clip(clip_id: str, db=Depends(get_db)):
    clip = _get_clip(db, clip_id)
    clip_path(clip.job_id, clip.id).unlink(missing_ok=True)
    thumb_path(clip.job_id, clip.id).unlink(missing_ok=True)
    db.delete(clip)
    db.commit()
