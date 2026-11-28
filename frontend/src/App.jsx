import { useEffect, useState } from "react";
import { api } from "./api.js";
import UrlPanel from "./components/UrlPanel.jsx";
import ProgressPanel from "./components/ProgressPanel.jsx";
import Results from "./components/Results.jsx";

const readHash = () => new URLSearchParams(location.hash.slice(1)).get("job");

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
        <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#8b5cf6" /><stop offset="1" stopColor="#4f7cff" /></linearGradient></defs>
        <rect width="28" height="28" rx="8" fill="url(#lg)" />
        <path d="M9 8v12M19 8v12M9 14h10" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      <span className="font-display text-xl font-bold tracking-tight">ClipMind</span>
    </div>
  );
}

export default function App() {
  const [jobId, setJobId] = useState(readHash);
  const [job, setJob] = useState(null);
  const [pollError, setPollError] = useState(null);
  const [health, setHealth] = useState(null);

  useEffect(() => { api.health().then(setHealth).catch(() => setHealth({ offline: true })); }, []);

  const reset = () => { history.replaceState(null, "", location.pathname); setJobId(null); setJob(null); };
  const start = (j) => { location.hash = `job=${j.id}`; setJob(j); setJobId(j.id); };

  useEffect(() => {
    if (!jobId) return;
    let stop = false, timer;
    const tick = async () => {
      try {
        const j = await api.getJob(jobId);
        if (stop) return;
        setJob(j); setPollError(null);
        if (j.status === "queued" || j.status === "processing") timer = setTimeout(tick, 1500);
      } catch (e) {
        if (stop) return;
        if (e.status === 404) return reset();
        setPollError(e.message);
        timer = setTimeout(tick, 4000);
      }
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [jobId]);

  const byStart = (a, b) => a.start - b.start;
  const replaceClip = (clip) => setJob((j) => ({ ...j, clips: j.clips.map((c) => (c.id === clip.id ? clip : c)).sort(byStart) }));
  const addClip = (clip) => setJob((j) => ({ ...j, clips: [...j.clips, clip].sort(byStart) }));
  const removeClip = (id) => setJob((j) => ({ ...j, clips: j.clips.filter((c) => c.id !== id) }));

  const warning =
    health?.offline ? "Can't reach the backend. Start it with: uvicorn app.main:app --reload"
    : health && !health.ffmpeg ? "FFmpeg isn't installed on the server, so clips can't be cut yet."
    : null;

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 sm:px-6">
      <header className="flex items-center justify-between py-6">
        <Logo />
        {job && <button className="btn-quiet" onClick={reset}>New video</button>}
      </header>

      {warning && <div role="alert" className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">{warning}</div>}
      {pollError && <div role="alert" className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">{pollError} Retrying…</div>}

      <main className="flex-1 pb-16">
        {!job && !jobId && <UrlPanel onStarted={start} />}
        {!job && jobId && <p className="py-24 text-center text-mute">Loading…</p>}
        {job && (job.status === "queued" || job.status === "processing") && <ProgressPanel job={job} />}
        {job?.status === "failed" && (
          <section className="mx-auto mt-16 max-w-xl rounded-2xl border border-red-500/30 bg-red-500/5 p-8 text-center">
            <h2 className="font-display text-2xl font-bold">We couldn't finish this video</h2>
            <p className="mt-3 text-[#e6c8c8]">{job.error}</p>
            <button className="btn-primary mt-6" onClick={reset}>Try another video</button>
          </section>
        )}
        {job?.status === "done" && <Results job={job} onClipChange={replaceClip} onClipAdded={addClip} onClipRemoved={removeClip} />}
      </main>

      <footer className="border-t border-line py-6 text-xs text-mute">
        Only process videos you own or have permission to use. ClipMind doesn't bypass access controls.
      </footer>
    </div>
  );
}
