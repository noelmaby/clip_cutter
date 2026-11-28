import re
from pathlib import Path
import shutil
from typing import Callable

from ..config import MAX_VIDEO_HEIGHT, YTDLP_COOKIES_FILE
from ..errors import PipelineError

_YT = re.compile(
    r"^(?:https?://)?(?:www\.|m\.|music\.)?"
    r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|embed/|live/)|youtu\.be/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$"
)


def extract_video_id(url: str) -> str | None:
    m = _YT.match((url or "").strip())
    return m.group(1) if m else None


def _friendly(msg: str) -> PipelineError:
    m = msg.lower()
    if "private video" in m:
        return PipelineError("This video is private.", 403)
    if "confirm your age" in m or "age-restricted" in m or "age restricted" in m:
        return PipelineError("This video is age-restricted and can't be accessed without authorised cookies.", 403)
    if "not a bot" in m or "sign in" in m:
        return PipelineError(
            "YouTube asked for sign-in verification. If you are authorised to use this video, "
            "configure YTDLP_COOKIES_FILE on the server or upload the video file instead.", 403)
    if "members-only" in m or "members only" in m:
        return PipelineError("This is a members-only video.", 403)
    if "copyright" in m or "blocked" in m:
        return PipelineError("This video is blocked or unavailable in the server's region.", 403)
    if "unavailable" in m or "removed" in m or "does not exist" in m:
        return PipelineError("This video is unavailable or has been removed.", 404)
    if "live event" in m or "is live" in m:
        return PipelineError("Live streams can't be processed until they have ended.", 422)
    return PipelineError("Could not access this video. It may be restricted or the URL may be wrong.", 502)


def _opts(**extra) -> dict:
    o = {"quiet": False, "no_warnings": False, "noplaylist": True, "verbose": True}
    if YTDLP_COOKIES_FILE:
        writable_cookie_file = Path("/tmp/yt-dlp-cookies.txt")
        shutil.copyfile(YTDLP_COOKIES_FILE, writable_cookie_file)
        o["cookiefile"] = str(writable_cookie_file)
    o.update(extra)
    return o


def fetch_metadata(url: str) -> dict:
    import yt_dlp

    try:
        with yt_dlp.YoutubeDL(_opts(skip_download=True)) as ydl:
            info = ydl.extract_info(url, download=False)
    except yt_dlp.utils.DownloadError as e:
        raise _friendly(str(e))
    if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
        raise PipelineError("Live streams can't be processed until they have ended.", 422)
    return {
        "video_id": info.get("id"),
        "title": info.get("title") or "Untitled video",
        "channel": info.get("channel") or info.get("uploader") or "Unknown channel",
        "duration": float(info.get("duration") or 0),
        "thumbnail": info.get("thumbnail"),
    }


def download_video(url: str, out_dir: Path, on_progress: Callable[[float], None] | None = None) -> Path:
    """Download the video to <out_dir>/source.mp4. The caller must have confirmed the user is authorised."""
    import yt_dlp

    def hook(d):
        if on_progress and d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            if total:
                on_progress(min(1.0, d.get("downloaded_bytes", 0) / total))

    h = MAX_VIDEO_HEIGHT
    opts = _opts(
        format=f"bv*[height<={h}]+ba/b[height<={h}]/b",
        merge_output_format="mp4",
        outtmpl=str(out_dir / "source.%(ext)s"),
        progress_hooks=[hook],
        retries=3,
    )
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            ydl.download([url])
    except yt_dlp.utils.DownloadError as e:
        raise _friendly(str(e))
    for p in sorted(out_dir.glob("source.*")):
        if p.suffix not in (".part", ".ytdl"):
            return p
    raise PipelineError("The video could not be downloaded.", 502)
