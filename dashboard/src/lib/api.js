// Talks to whichever master is currently the leader. Followers answer 421 with the leader's address.
const host = window.location.hostname || "127.0.0.1";
const ports = [...new Set([window.location.port && Number(window.location.port) < 8100 ? Number(window.location.port) : null, 8000, 8001, 8002].filter(Boolean))];
export const bases = ports.map((p) => `http://${host}:${p}`);
let leader = null;
export const getLeader = () => leader;

export async function findLeader() {
  for (const b of bases) {
    try {
      const w = await (await fetch(`${b}/api/whoami`, { signal: AbortSignal.timeout(1200) })).json();
      if (w.role === "leader") return (leader = b);
      if (w.leader_url) return (leader = w.leader_url);
    } catch { /* try next master */ }
  }
  return (leader = null);
}

export async function call(method, path, body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!leader) await findLeader();
    if (!leader) throw new Error("No master is reachable");
    const r = await fetch(leader + path, {
      method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    if (!r || r.status === 421) { leader = null; continue; }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.detail || `Request failed (${r.status})`);
    return data;
  }
  throw new Error("Could not reach the leader master");
}
export const api = {
  get: (p) => call("GET", p),
  post: (p, b) => call("POST", p, b ?? {}),
  del: (p) => call("DELETE", p),
};
