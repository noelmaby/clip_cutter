import { useRef } from "react";

function eta(progress, elapsed) {
  if (progress < 8) return "Estimating time…";
  const left = (elapsed * (100 - progress)) / progress;
  return left < 60 ? "Under a minute left" : `About ${Math.round(left / 60)} min left`;
}

export default function ProgressPanel({ job }) {
  const started = useRef(Date.now());
  const idx = Math.max(0, job.stages.findIndex((s) => s.id === job.stage));
  const p = Math.min(100, Math.round(job.progress));
  const queued = job.status === "queued";

  return (
    <section className="mx-auto mt-10 max-w-2xl sm:mt-16">
      <div className="flex gap-4">
        {job.thumbnail && <img src={job.thumbnail} alt="" className="hidden h-20 w-36 flex-none rounded-lg object-cover sm:block" />}
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-bold leading-tight">{job.title}</h2>
          <p className="mt-1 text-mute">{job.channel}</p>
        </div>
      </div>

      <div className="mt-8 rounded-2xl border border-line bg-panel/80 p-6">
        <div className="flex items-baseline justify-between">
          <span className="tnum font-display text-4xl font-bold">{p}%</span>
          <span className="text-sm text-mute" aria-live="polite">{queued ? "Waiting for a free worker…" : eta(job.progress, (Date.now() - started.current) / 1000)}</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
          <div className="sheen h-full rounded-full transition-[width] duration-700"
            style={{ width: `${Math.max(p, 2)}%`, backgroundImage: "linear-gradient(90deg,#8b5cf6,#4f7cff,#8b5cf6)" }} />
        </div>

        <ol className="mt-6 space-y-3">
          {job.stages.map((s, i) => {
            const state = queued ? "todo" : i < idx ? "done" : i === idx ? "active" : "todo";
            return (
              <li key={s.id} className="flex items-center gap-3 text-[15px]" aria-current={state === "active" ? "step" : undefined}>
                <span className={`grid h-6 w-6 flex-none place-items-center rounded-full text-xs ${
                  state === "done" ? "grad-bg text-white" : state === "active" ? "border border-violet-400 text-violet-300" : "border border-line text-mute"}`}>
                  {state === "done" ? "✓" : state === "active" ? <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" /> : ""}
                </span>
                <span className={state === "todo" ? "text-mute" : "text-white"}>{s.label}{state === "active" ? "…" : ""}</span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="mt-4 text-sm text-mute">You can close this tab and reopen this page's link later to get your clips.</p>
    </section>
  );
}
