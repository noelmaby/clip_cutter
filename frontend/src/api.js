const BASE = "https://clip-cutter-backend.onrender.com";
export const abs = (u) => (u && u.startsWith("/") ? BASE + u : u);

async function req(path, opts = {}) {
  let res;
  try {
    res = await fetch(BASE + path, opts);
  } catch {
    const e = new Error("Can't reach the ClipMind server. Is the backend running?");
    e.status = 0;
    throw e;
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") msg = body.detail;
      else if (Array.isArray(body.detail)) msg = body.detail.map((d) => d.msg).join(", ");
    } catch {}
    const e = new Error(msg);
    e.status = res.status;
    throw e;
  }
  return res.status === 204 ? null : res.json();
}

const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  health: () => req("/api/health"),
  metadata: (url) => req("/api/metadata", json("POST", { url })),
  createJob: (url, ranges, rights, watermark) => {
    const f = new FormData();
    f.append("url", url);
    f.append("ranges", JSON.stringify(ranges));
    f.append("rights_confirmed", rights);
    if (watermark) f.append("watermark", watermark);
    return req("/api/jobs", { method: "POST", body: f });
  },
  uploadJob: (file, ranges, rights, watermark) => {
    const f = new FormData();
    f.append("file", file);
    f.append("rights_confirmed", rights);
    f.append("ranges", JSON.stringify(ranges));
    if (watermark) f.append("watermark", watermark);
    return req("/api/jobs/upload", { method: "POST", body: f });
  },
  getJob: (id) => req(`/api/jobs/${id}`),
  addClip: (jobId, range) => req(`/api/jobs/${jobId}/clips`, json("POST", range)),
  adjust: (clipId, patch) => req(`/api/clips/${clipId}`, json("PATCH", patch)),
  deleteClip: (clipId) => req(`/api/clips/${clipId}`, { method: "DELETE" }),
};

export const zipUrl = (jobId) => `${BASE}/api/jobs/${jobId}/zip`;
