import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { checkRange, fmtTime, isYouTubeUrl } from "../utils.js";
import RangeRow from "./RangeRow.jsx";

function Spinner() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />;
}

let nextId = 2;

export default function UrlPanel({ onStarted }) {
  const [url, setUrl] = useState("");
  const [meta, setMeta] = useState(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaErr, setMetaErr] = useState(null);
  const [rows, setRows] = useState([{ id: 1, start: "", end: "" }]);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(null); // "start" | "upload"
  const [err, setErr] = useState(null);
  const fileRef = useRef(null);
  const watermarkRef = useRef(null);
  const [watermark, setWatermark] = useState(null);

  useEffect(() => {
    setMeta(null); setMetaErr(null);
    const u = url.trim();
    if (!u) return;
    if (!isYouTubeUrl(u)) { if (u.length > 10) setMetaErr("That doesn't look like a YouTube video link."); return; }
    let cancelled = false;
    setMetaLoading(true);
    const t = setTimeout(() => {
      api.metadata(u)
        .then((m) => !cancelled && setMeta(m))
        .catch((e) => !cancelled && setMetaErr(e.message))
        .finally(() => !cancelled && setMetaLoading(false));
    }, 450);
    return () => { cancelled = true; clearTimeout(t); setMetaLoading(false); };
  }, [url]);

  const checks = rows.map((r) => checkRange(r.start, r.end, meta?.duration));
  const rangesOk = checks.every((c) => !c.error);
  const tooLong = meta && meta.duration > meta.max_minutes * 60;
  const ranges = () => checks.map((c) => ({ start: c.s, end: c.e }));
  const setRow = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const run = async (kind, fn) => {
    setErr(null); setBusy(kind);
    try { onStarted(await fn()); } catch (e) { setErr(e.message); setBusy(null); }
  };
  const start = () => run("start", () => api.createJob(url.trim(), ranges(), rights, watermark));
  const upload = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!rights) return setErr("Confirm you have the right to use this video before uploading it.");
    if (!rangesOk) return setErr("Fix the start and end times first.");
    run("upload", () => api.uploadJob(f, ranges(), rights, watermark));
  };

  return (
    <section className="mx-auto max-w-3xl pt-8 sm:pt-16">
      <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
        Paste a video. <span className="grad-text">Choose the exact part you want.</span>
      </h1>
      <p className="mt-5 max-w-xl text-lg text-mute">
        Enter a start and end time and ClipMind cuts exactly that part into an MP4 you can preview and download.
      </p>

      <div className="mt-10 rounded-2xl border border-line bg-panel/80 p-4 sm:p-5">
        <label htmlFor="yt-url" className="sr-only">YouTube video URL</label>
        <div className="relative">
          <input id="yt-url" className="field pr-12" placeholder="https://www.youtube.com/watch?v=…" value={url}
            onChange={(e) => setUrl(e.target.value)} inputMode="url" autoComplete="off" spellCheck="false" />
          {metaLoading && <span className="absolute right-4 top-1/2 -translate-y-1/2"><Spinner /></span>}
        </div>
        {metaErr && <p role="alert" className="mt-2 text-sm text-red-300">{metaErr}</p>}

        {meta && (
          <div className="mt-4 flex gap-4 rounded-xl border border-line bg-raised p-3">
            {meta.thumbnail && <img src={meta.thumbnail} alt="" className="h-20 w-36 flex-none rounded-lg object-cover" />}
            <div className="min-w-0">
              <p className="line-clamp-2 font-medium text-white">{meta.title}</p>
              <p className="mt-1 text-sm text-mute">{meta.channel}</p>
              <p className="tnum mt-1 text-sm text-mute">{fmtTime(meta.duration)} long</p>
            </div>
          </div>
        )}
        {tooLong && <p role="alert" className="mt-2 text-sm text-red-300">This video is longer than the {meta.max_minutes}-minute limit on this server.</p>}

        <div className="mt-6 space-y-5">
          {rows.map((r, i) => (
            <RangeRow key={r.id} idBase={`range-${r.id}`} label={rows.length > 1 ? `Clip ${i + 1}` : null}
              start={r.start} end={r.end} check={checks[i]}
              onStart={(v) => setRow(r.id, { start: v })} onEnd={(v) => setRow(r.id, { end: v })}
              onRemove={rows.length > 1 ? () => setRows((rs) => rs.filter((x) => x.id !== r.id)) : null} />
          ))}
        </div>
        {rows.length < 10 && (
          <button type="button" className="mt-4 text-sm font-medium text-violet-300 hover:text-white"
            onClick={() => setRows((rs) => [...rs, { id: nextId++, start: "", end: "" }])}>+ Add another clip</button>
        )}

        <div className="mt-6 rounded-xl border border-line bg-raised p-4">
          <p className="text-sm font-semibold text-white">Watermark image <span className="font-normal text-mute">(optional)</span></p>
          <p className="mt-1 text-xs text-mute">Place your image in the bottom-right corner of every clip.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-quiet" onClick={() => watermarkRef.current?.click()}>
              {watermark ? "Choose a different image" : "Choose image"}
            </button>
            {watermark && <span className="text-sm text-[#cfcfe0]">{watermark.name}</span>}
            {watermark && <button type="button" className="text-sm text-violet-300 hover:text-white" onClick={() => { setWatermark(null); if (watermarkRef.current) watermarkRef.current.value = ""; }}>Remove</button>}
            <input ref={watermarkRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
              onChange={(e) => setWatermark(e.target.files?.[0] || null)} />
          </div>
        </div>

        <label className="mt-5 flex cursor-pointer items-start gap-3 text-sm text-[#cfcfe0]">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-violet-500" checked={rights} onChange={(e) => setRights(e.target.checked)} />
          I own this video or have permission to download and edit it.
        </label>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button className="btn-primary px-6 py-3 text-base" disabled={!meta || !rights || !rangesOk || tooLong || !!busy} onClick={start}>
            {busy === "start" ? <><Spinner /> Starting…</> : rows.length > 1 ? "Cut clips" : "Cut clip"}
          </button>
          <button className="btn-quiet" disabled={!!busy} onClick={() => fileRef.current?.click()}>
            {busy === "upload" ? <><Spinner /> Uploading…</> : "Upload a file instead"}
          </button>
          <input ref={fileRef} type="file" accept="video/*,.mkv" className="hidden" onChange={upload} />
        </div>
        {err && <p role="alert" className="mt-3 text-sm text-red-300">{err}</p>}
      </div>
    </section>
  );
}
