import json
import shutil
import subprocess
from pathlib import Path

from ..errors import PipelineError


def ffmpeg_available() -> bool:
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def probe_duration(path: Path) -> float:
    p = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)],
        capture_output=True, text=True,
    )
    try:
        return float(json.loads(p.stdout)["format"]["duration"])
    except Exception:
        raise PipelineError("This file doesn't look like a playable video.", 422)


def _run(cmd: list[str]):
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise PipelineError("Video processing failed: " + p.stderr[-300:], 500)


def cut_clip(src: Path, start: float, end: float, out_mp4: Path, out_jpg: Path, watermark: Path | None = None) -> None:
    """Frame-accurate cut, re-encoded to H.264/AAC so every clip plays in any browser or player."""
    dur = max(0.5, end - start)
    tmp = out_mp4.with_suffix(".tmp.mp4")
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start:.3f}", "-i", str(src), "-t", f"{dur:.3f}",
    ]
    if watermark:
        cmd += ["-i", str(watermark), "-filter_complex",
                "[1:v][0:v]scale2ref=w=main_w*0.18:h=main_h*0.18:force_original_aspect_ratio=decrease[wm][base];[base][wm]overlay=W-w-24:H-h-24[v]",
                "-map", "[v]", "-map", "0:a?"]
    cmd += [
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(tmp),
    ]
    _run(cmd)
    tmp.replace(out_mp4)
    _run([
        "ffmpeg", "-y", "-loglevel", "error", "-ss", f"{min(1.5, dur / 2):.2f}", "-i", str(out_mp4),
        "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", str(out_jpg),
    ])
