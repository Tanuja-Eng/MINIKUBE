import { Boxes, Gauge, LayoutDashboard, Network, ScrollText, Server, ShieldAlert } from "lucide-react";

export const NAV = [
  { id: "overview", label: "Cluster overview", icon: LayoutDashboard },
  { id: "nodes", label: "Nodes", icon: Server },
  { id: "containers", label: "Containers", icon: Boxes },
  { id: "resources", label: "Resource monitoring", icon: Gauge },
  { id: "scheduler", label: "Scheduler", icon: Network },
  { id: "events", label: "Logs and events", icon: ScrollText },
  { id: "simulator", label: "Fault tolerance", icon: ShieldAlert },
];

export default function Sidebar({ page, setPage, state, connected }) {
  const healthy = state ? state.nodes.filter((n) => n.state === "ALIVE").length : 0;
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line/70 bg-surface/60 p-4 backdrop-blur lg:flex">
      <div className="flex items-center gap-3 px-2 py-2">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-bg">
          <svg width="20" height="20" viewBox="0 0 32 32" fill="none"><path d="M7 23V9l9 7 9-7v14" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round" /></svg>
        </div>
        <div>
          <p className="text-[17px] font-extrabold leading-none tracking-tight">MiniKube</p>
          <p className="mt-1 text-[11px] text-dim">Container orchestration</p>
        </div>
      </div>
      <nav className="mt-7 space-y-1">
        {NAV.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setPage(id)}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${page === id ? "bg-brand/15 text-brand ring-1 ring-inset ring-brand/25" : "text-dim hover:bg-white/5 hover:text-ink"}`}>
            <Icon size={17} />{label}
          </button>
        ))}
      </nav>
      <div className="mt-auto rounded-xl border border-line/70 bg-raised/60 p-3.5 text-xs">
        <div className="flex items-center gap-2 font-semibold">
          <span className={`h-2 w-2 rounded-full ${connected ? "bg-ok" : "bg-bad"}`} />
          {connected ? "Live connection" : "Reconnecting…"}
        </div>
        {state && (
          <p className="mt-2 leading-relaxed text-dim">
            Leader <span className="font-semibold text-ink">{state.master_id}</span> · term {state.term}<br />
            {healthy}/{state.nodes.length} workers healthy
          </p>
        )}
      </div>
    </aside>
  );
}
