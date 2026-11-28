"""Job: download the video (or use the uploaded file), then cut every requested time range."""
import logging

from .config import clip_path, find_source, job_dir, thumb_path
from .db import Job, SessionLocal
from .errors import PipelineError
from .services.clipper import cut_clip, ffmpeg_available, probe_duration
from .services.youtube import download_video

log = logging.getLogger(__name__)
RANGES = {"fetching": (0, 75), "clips": (75, 100)}  # stage -> progress %


def fmt(t: float) -> str:
    t = int(max(0, t))
    h, m, s = t // 3600, (t % 3600) // 60, t % 60
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def run_job(job_id: str) -> None:
    db = SessionLocal()
    try:
        job = db.get(Job, job_id)
        if job:
            _run(db, job)
    except PipelineError as e:
        _fail(db, job_id, e.message)
    except Exception:
        log.exception("Job %s crashed", job_id)
        _fail(db, job_id, "Something went wrong while processing this video. Please try again.")
    finally:
        db.close()


def _fail(db, job_id: str, message: str) -> None:
    db.rollback()
    job = db.get(Job, job_id)
    if job:
        job.status, job.error = "failed", message
        db.commit()


def _set(db, job, stage, frac=0.0):
    lo, hi = RANGES[stage]
    job.stage, job.status, job.progress = stage, "processing", round(lo + (hi - lo) * frac, 1)
    db.commit()


def _run(db, job: Job) -> None:
    if not ffmpeg_available():
        raise PipelineError("FFmpeg is not installed on the server.", 500)

    _set(db, job, "fetching")
    src = find_source(job.id)
    if not src:
        if job.source_type != "youtube":
            raise PipelineError("The uploaded file is missing.", 410)
        last = [0.0]

        def hook(f):
            if f - last[0] >= 0.02:  # don't hammer the DB
                last[0] = f
                _set(db, job, "fetching", f)

        src = download_video(job.url, job_dir(job.id), hook)
    duration = probe_duration(src)
    job.duration = duration
    db.commit()

    _set(db, job, "clips")
    ok = 0
    pending = [c for c in job.clips if c.status == "processing"]
    for i, clip in enumerate(pending):
        if clip.start >= duration:
            clip.status, clip.error = "failed", f"Start time is past the end of the video ({fmt(duration)})."
        else:
            clip.end = min(clip.end, duration)
            try:
                watermark = next(iter(job_dir(job.id).glob("watermark.*")), None)
                cut_clip(src, clip.start, clip.end, clip_path(job.id, clip.id), thumb_path(job.id, clip.id), watermark)
                clip.status, ok = "ready", ok + 1
            except PipelineError as e:
                log.exception("Cutting clip %s failed", clip.id)
                clip.status, clip.error = "failed", e.message
        db.commit()
        _set(db, job, "clips", (i + 1) / len(pending))
    if pending and not ok:
        raise PipelineError(pending[0].error or "FFmpeg could not cut this video.", 422)
    job.status, job.progress = "done", 100
    db.commit()
