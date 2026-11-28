export const MAX_CLIP_SECONDS = 30 * 60;

export function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** "90" -> 90, "1:30" -> 90, "01:02:03" -> 3723, "1:30.5" -> 90.5. Returns null if invalid. */
export function parseTime(str) {
  const t = String(str ?? "").trim();
  if (!t) return null;
  const parts = t.split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.length > 1 && nums.slice(1).some((n) => n >= 60)) return null;
  return nums.reduce((acc, n) => acc * 60 + n, 0);
}

/** Validate a start/end pair typed by the user. `duration` (seconds) is optional. */
export function checkRange(startStr, endStr, duration) {
  const out = { s: null, e: null, len: null, error: null, empty: !startStr.trim() && !endStr.trim() };
  if (out.empty) return { ...out, error: "Enter a start and end time." };
  out.s = parseTime(startStr);
  out.e = parseTime(endStr);
  if (!startStr.trim() || !endStr.trim()) return { ...out, error: "Enter both a start and an end time." };
  if (out.s === null || out.e === null) return { ...out, error: "Use mm:ss, hh:mm:ss or plain seconds, like 1:30." };
  if (out.e <= out.s) return { ...out, error: "End time must be after the start time." };
  out.len = out.e - out.s;
  if (out.len < 1) return { ...out, error: "A clip must be at least 1 second long." };
  if (out.len > MAX_CLIP_SECONDS) return { ...out, error: "A clip can be at most 30 minutes long." };
  if (duration && out.s >= duration) return { ...out, error: `Start is past the end of the video (${fmtTime(duration)}).` };
  if (duration && out.e > duration + 0.5) out.note = `The video ends at ${fmtTime(duration)}, so this clip will stop there.`;
  return out;
}

export const YT_RE = /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/;
export const isYouTubeUrl = (u) => YT_RE.test((u || "").trim());
