import { useState } from "react";
import { abs, api } from "../api.js";
import { checkRange, fmtTime } from "../utils.js";
import RangeRow from "./RangeRow.jsx";

export default function ClipCard({ clip, videoDuration, active, onActive, onChange, onRemoved }) {
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [editing, setEditing] = useState(false);
  const [s, setS] = useState("");
  const [e, setE] = useState("");
  const check = checkRange(s, e, videoDuration);

  const act = async (kind, fn, done) => {
    setErr(null); setBusy(kind);
    try { await done(await fn()); } catch (x) { setErr(x.message); } finally { setBusy(null); }
  };
  const openEditor = () => { setS(fmtTime(clip.start)); setE(fmtTime(clip.end)); setEditing((v) => !v); };

  return (
    <article id={`clip-${clip.id}`} onMouseEnter={() => onActive(clip.id)} onMouseLeave={() => onActive(null)}
      className={`flex flex-col overflow-hidden rounded-2xl border bg-panel transition-colors ${active ? "border-violet-500/70" : "border-line"}`}>
      <div className="relative aspect-video bg-black">
        {clip.status === "ready" ? (
          <video key={clip.video_url} controls preload="metadata" playsInline className="h-full w-full" poster={abs(clip.thumb_url)} src={abs(clip.video_url)} />
        ) : (
          <div className="grid h-full place-items-center px-6 text-center text-sm text-red-200">{clip.error || "This clip couldn't be cut."}</div>
        )}
        {busy && (
          <div className="absolute inset-0 grid place-items-center bg-black/70 text-sm" aria-live="polite">
            <span className="flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />Re-cutting…</span>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <h3 className="font-display text-lg font-bold leading-snug">{clip.title}</h3>
        <p className="tnum text-sm text-[#cfcfe0]">{fmtTime(clip.start)} to {fmtTime(clip.end)} <span className="text-mute">· {Math.round(clip.duration)}s</span></p>

        {editing && (
          <div className="rounded-xl border border-line bg-raised p-3">
            <RangeRow idBase={`edit-${clip.id}`} start={s} end={e} onStart={setS} onEnd={setE} check={check} />
            <div className="mt-3 flex gap-2">
              <button className="btn-primary py-2" disabled={!!check.error || !!busy}
                onClick={() => act("adjust", () => api.adjust(clip.id, { start: check.s, end: check.e }), (c) => { onChange(c); setEditing(false); })}>Apply</button>
              <button className="btn-quiet py-2" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
        {err && <p role="alert" className="text-sm text-red-300">{err}</p>}

        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          {clip.status === "ready" && <a className="btn-primary" href={abs(clip.download_url)} download>Download MP4</a>}
          {clip.status === "ready" && <button className="btn-quiet" disabled={!!busy} onClick={openEditor} aria-expanded={editing}>Change times</button>}
          <button className="btn-quiet" disabled={!!busy} onClick={() => act("del", () => api.deleteClip(clip.id), () => onRemoved(clip.id))}>Remove</button>
        </div>
      </div>
    </article>
  );
}
