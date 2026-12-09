export const fmtPct = (v) => `${(v ?? 0).toFixed(v >= 10 ? 0 : 1)}%`;
export const fmtMB = (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${Math.round(v)} MB`);
export const fmtTime = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour12: false });
export function fmtAgo(ts, now = Date.now() / 1000) {
  const s = Math.max(0, Math.round(now - ts));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}
export const fmtUptime = (s) => fmtAgo(0, s);

// A stable colour per deployment so containers can be recognised at a glance.
const PALETTE = ["#7aa7ff", "#a592ff", "#34d399", "#fbbf24", "#f472b6", "#22d3ee", "#fb923c", "#a3e635"];
export function depColor(name = "") {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const STATE_TONE = {
  ALIVE: "ok", RUNNING: "ok", SUSPECT: "warn", PENDING: "warn", FAILED: "bad", LOST: "bad", EXITED: "bad", STOPPED: "mute",
};
export const LEVEL_TONE = { info: "info", success: "ok", warning: "warn", error: "bad" };
