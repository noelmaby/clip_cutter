import { useState } from "react";
import { api, zipUrl } from "../api.js";
import { checkRange, fmtTime } from "../utils.js";
import ClipCard from "./ClipCard.jsx";
import RangeRow from "./RangeRow.jsx";

/** The video's whole length as a strip, with each clip marked where it sits. */
function Timeline({ duration, clips, active, onActive }) {
  const total = duration || Math.max(...clips.map((c) => c.end));
  return (
    <div className="rounded-2xl border border-line bg-panel/80 p-4">
      <div className="relative h-14 rounded-lg bg-raised" role="list" aria-label="Where the clips sit in the video">
        {clips.map((c) => (
          <button key={c.id} role="listitem" title={`${c.title} · ${fmtTime(c.start)}–${fmtTime(c.end)}`} aria-label={c.title}
            onMouseEnter={() => onActive(c.id)} onMouseLeave={() => onActive(null)} onFocus={() => onActive(c.id)} onBlur={() => onActive(null)}
            onClick={() => document.getElementById(`clip-${c.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
            className={`absolute inset-y-2 min-w-[6px] rounded-md transition-opacity ${active && active !== c.id ? "opacity-40" : ""}`}
            style={{ left: `${(c.start / total) * 100}%`, width: `${Math.max(0.8, ((c.end - c.start) / total) * 100)}%`,
              backgroundImage: "linear-gradient(180deg,#8b5cf6,#4f7cff)" }} />
        ))}
      </div>
      <div className="tnum mt-2 flex justify-between text-xs text-mute"><span>0:00</span><span>{fmtTime(total)}</span></div>
    </div>
  );
}

function AddClip({ job, onAdded }) {
  const [s, setS] = useState("");
  const [e, setE] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const check = checkRange(s, e, job.duration);

  const submit = async () => {
    setErr(null); setBusy(true);
    try { onAdded(await api.addClip(job.id, { start: check.s, end: check.e })); setS(""); setE(""); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <div className="rounded-2xl border border-dashed border-line bg-panel/50 p-4 sm:p-5">
      <h2 className="font-display text-lg font-bold">Cut another part of this video</h2>
      <div className="mt-3 max-w-xl">
        <RangeRow idBase="add" start={s} end={e} onStart={setS} onEnd={setE} check={check} />
      </div>
      {err && <p role="alert" className="mt-2 text-sm text-red-300">{err}</p>}
      <button className="btn-primary mt-4" disabled={!!check.error || busy} onClick={submit}>{busy ? "Cutting…" : "Cut clip"}</button>
    </div>
  );
}

export default function Results({ job, onClipChange, onClipAdded, onClipRemoved }) {
  const [active, setActive] = useState(null);
  const ready = job.clips.filter((c) => c.status === "ready");

  return (
    <section className="mt-2">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 gap-4">
          {job.thumbnail && <img src={job.thumbnail} alt="" className="hidden h-16 w-28 flex-none rounded-lg object-cover sm:block" />}
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold leading-tight sm:text-3xl">{job.title}</h1>
            <p className="tnum mt-1 text-mute">{job.channel} · {fmtTime(job.duration)} · {ready.length} {ready.length === 1 ? "clip" : "clips"}</p>
          </div>
        </div>
        {ready.length > 1 && <a className="btn-primary flex-none" href={zipUrl(job.id)} download>Download all as ZIP</a>}
      </div>

      {ready.length > 0 && <div className="mt-6"><Timeline duration={job.duration} clips={ready} active={active} onActive={setActive} /></div>}

      <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {job.clips.map((c) => (
          <ClipCard key={c.id} clip={c} videoDuration={job.duration} active={active === c.id} onActive={setActive}
            onChange={onClipChange} onRemoved={onClipRemoved} />
        ))}
      </div>

      <div className="mt-6"><AddClip job={job} onAdded={onClipAdded} /></div>
    </section>
  );
}
