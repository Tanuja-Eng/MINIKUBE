import { Badge, Bar, Empty, PageHeader, Panel, StatusBadge } from "../components/ui";
import { depColor, fmtMB, fmtUptime } from "../lib/format";

export default function Nodes({ state }) {
  const { nodes, containers } = state;
  if (!nodes.length) return <><PageHeader title="Nodes" subtitle="Worker nodes registered with the master." /><Empty title="No workers yet" hint="Start the cluster with scripts/run_cluster.py. Workers register themselves with their first heartbeat." /></>;
  return (
    <>
      <PageHeader title="Nodes" subtitle="Heartbeats arrive every 2 seconds. After 4 seconds of silence a node is suspect, after 8 it is declared failed." />
      <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
        {nodes.map((n) => {
          const mine = containers.filter((c) => c.node === n.id && ["RUNNING", "PENDING"].includes(c.status));
          const hb = Math.min(100, (n.hb_age / 8) * 100);
          return (
            <Panel key={n.id} title={n.id} subtitle={n.url} actions={<><Badge tone={n.isolation.startsWith("namespaces") ? "violet" : "mute"}>{n.isolation.startsWith("namespaces") ? "namespaces + cgroups v2" : "dev mode"}</Badge><StatusBadge status={n.state} /></>}>
              <div className="space-y-3.5">
                <div>
                  <div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold text-dim">Heartbeat</span><span className="num text-dim">{n.hb_age.toFixed(1)}s ago · #{n.hb_count}</span></div>
                  <Bar value={hb} tone="ok" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold text-dim">CPU reserved</span><span className="num">{n.reserved_cpu.toFixed(2)} / {n.cpu_cap}</span></div>
                    <Bar value={(n.reserved_cpu / n.cpu_cap) * 100} tone="violet" />
                  </div>
                  <div>
                    <div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold text-dim">Memory reserved</span><span className="num">{fmtMB(n.reserved_mem)} / {fmtMB(n.mem_cap_mb)}</span></div>
                    <Bar value={(n.reserved_mem / n.mem_cap_mb) * 100} />
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 rounded-xl bg-white/[.03] p-3 text-center">
                  {[["Host CPU", `${n.host.cpu.toFixed(0)}%`], ["Host RAM", `${n.host.mem.toFixed(0)}%`], ["Load", n.host.load.toFixed(2)], ["Uptime", fmtUptime(n.uptime)]].map(([k, v]) => (
                    <div key={k}><p className="num text-sm font-bold">{v}</p><p className="text-[11px] text-dim">{k}</p></div>))}
                </div>
                <div>
                  <p className="mb-2 text-xs font-semibold text-dim">Containers ({mine.length})</p>
                  <div className="flex min-h-[28px] flex-wrap gap-1.5">
                    {mine.length === 0 && <span className="text-xs text-faint">None scheduled here</span>}
                    {mine.map((c) => (
                      <span key={c.id} className="flex items-center gap-1.5 rounded-md bg-white/5 px-2 py-1 font-mono text-[11px] ring-1 ring-inset ring-white/10">
                        <i className="h-2 w-2 rounded-sm" style={{ background: depColor(c.deployment) }} />{c.id}
                      </span>))}
                  </div>
                </div>
              </div>
            </Panel>
          );
        })}
      </div>
    </>
  );
}
