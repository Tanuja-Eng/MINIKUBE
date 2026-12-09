import { depColor } from "../lib/format";

const COL = { ALIVE: "#34d399", SUSPECT: "#fbbf24", FAILED: "#fb7185" };

// Live map of the cluster: masters on top, workers below, one square per container.
export default function Topology({ state }) {
  const W = 980, H = 440;
  const masters = state.masters || [];
  const leader = masters.find((m) => m.role === "leader") || masters[0];
  const followers = masters.filter((m) => m !== leader);
  const nodes = state.nodes;
  const n = Math.max(nodes.length, 1);
  const cw = Math.min(280, (W - 40) / n - 20);
  const nx = (i) => (W - n * (cw + 20) + 20) / 2 + i * (cw + 20);
  const lx = W / 2, ly = 58;
  const mpos = (i) => ({ x: lx + (i % 2 ? 1 : -1) * (170 + 150 * Math.floor(i / 2)), y: 58 });
  const byNode = {};
  state.containers.filter((c) => c.status === "RUNNING" || c.status === "PENDING").forEach((c) => (byNode[c.node] ||= []).push(c));
  const pending = state.containers.filter((c) => c.status === "PENDING" && !c.node).length;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Cluster topology">
      {/* replication links to follower masters */}
      {followers.map((f, i) => {
        const p = mpos(i);
        return <line key={f.id} x1={lx} y1={ly} x2={p.x} y2={p.y} stroke={f.alive ? "#a592ff" : "#fb7185"} strokeOpacity={f.alive ? 0.5 : 0.35} strokeWidth="1.5" strokeDasharray="3 5" />;
      })}
      {/* heartbeat links to workers */}
      {nodes.map((nd, i) => {
        const x = nx(i) + cw / 2;
        return <path key={nd.id} d={`M${lx},${ly + 26} C${lx},150 ${x},120 ${x},176`} fill="none" stroke={COL[nd.state]} strokeWidth="2"
          strokeOpacity={nd.state === "FAILED" ? 0.35 : 0.7} className={nd.state === "ALIVE" ? "flow" : ""} strokeDasharray={nd.state === "ALIVE" ? undefined : "2 6"} />;
      })}
      {/* masters */}
      {followers.map((f, i) => {
        const p = mpos(i);
        return (
          <g key={f.id} opacity={f.alive ? 1 : 0.45}>
            <rect x={p.x - 62} y={p.y - 22} width="124" height="44" rx="12" fill="#16213d" stroke={f.alive ? "#2f3f66" : "#fb7185"} strokeDasharray={f.alive ? "" : "4 4"} />
            <text x={p.x} y={p.y - 3} textAnchor="middle" fill="#e8eefc" fontSize="12" fontWeight="700">{f.id}</text>
            <text x={p.x} y={p.y + 13} textAnchor="middle" fill={f.alive ? "#93a3c4" : "#fb7185"} fontSize="10.5">{f.alive ? "standby · replicating" : "down"}</text>
          </g>
        );
      })}
      {leader && (
        <g>
          <rect className="ring" x={lx - 82} y={ly - 28} width="164" height="56" rx="16" fill="none" stroke="#7aa7ff" strokeWidth="2" />
          <rect x={lx - 82} y={ly - 28} width="164" height="56" rx="16" fill="#16213d" stroke="#7aa7ff" strokeWidth="1.5" />
          <text x={lx} y={ly - 6} textAnchor="middle" fill="#e8eefc" fontSize="14" fontWeight="800">{leader.id}</text>
          <text x={lx} y={ly + 12} textAnchor="middle" fill="#7aa7ff" fontSize="11" fontWeight="600">leader · term {state.term}</text>
        </g>
      )}
      {/* workers */}
      {nodes.map((nd, i) => {
        const x = nx(i), y = 178, failed = nd.state === "FAILED";
        const cs = byNode[nd.id] || [];
        const cols = Math.max(3, Math.floor((cw - 28) / 26));
        return (
          <g key={nd.id} opacity={failed ? 0.6 : 1}>
            <rect x={x} y={y} width={cw} height={H - y - 12} rx="16" fill="#0f1830" stroke={COL[nd.state]} strokeOpacity={failed ? 0.9 : 0.45} strokeDasharray={failed ? "6 5" : ""} />
            <circle cx={x + 20} cy={y + 24} r="5" fill={COL[nd.state]} />
            <text x={x + 34} y={y + 28} fill="#e8eefc" fontSize="14" fontWeight="800">{nd.id}</text>
            <text x={x + cw - 14} y={y + 28} textAnchor="end" fill={COL[nd.state]} fontSize="11" fontWeight="700">{nd.state}</text>
            <text x={x + 20} y={y + 52} fill="#93a3c4" fontSize="10.5">CPU</text>
            <rect x={x + 52} y={y + 45} width={cw - 74} height="6" rx="3" fill="#ffffff14" />
            <rect x={x + 52} y={y + 45} width={Math.max(2, ((cw - 74) * nd.cpu_util) / 100)} height="6" rx="3" fill="#7aa7ff" />
            <text x={x + 20} y={y + 72} fill="#93a3c4" fontSize="10.5">MEM</text>
            <rect x={x + 52} y={y + 65} width={cw - 74} height="6" rx="3" fill="#ffffff14" />
            <rect x={x + 52} y={y + 65} width={Math.max(2, ((cw - 74) * nd.mem_util) / 100)} height="6" rx="3" fill="#a592ff" />
            {cs.slice(0, cols * 6).map((c, k) => (
              <rect key={c.id} className="pop" x={x + 20 + (k % cols) * 26} y={y + 92 + Math.floor(k / cols) * 26} width="20" height="20" rx="5"
                fill={depColor(c.deployment)} fillOpacity={c.status === "PENDING" ? 0.35 : 0.9}>
                <title>{`${c.id} · ${c.deployment}`}</title>
              </rect>
            ))}
            {failed && <text x={x + cw / 2} y={y + 130} textAnchor="middle" fill="#fb7185" fontSize="12" fontWeight="700">unreachable — containers rescheduled</text>}
            {!failed && cs.length === 0 && <text x={x + cw / 2} y={y + 120} textAnchor="middle" fill="#5d6f93" fontSize="12">no containers</text>}
          </g>
        );
      })}
      {nodes.length === 0 && <text x={W / 2} y={280} textAnchor="middle" fill="#5d6f93" fontSize="14">Waiting for workers to register…</text>}
      {pending > 0 && <text x={W - 20} y={H - 10} textAnchor="end" fill="#fbbf24" fontSize="12" fontWeight="700">{pending} pending</text>}
    </svg>
  );
}
