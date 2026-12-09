import { Boxes, Cpu, HeartPulse, MemoryStick, Server, Crown } from "lucide-react";
import { Badge, PageHeader, Panel, Stat } from "../components/ui";
import { MetricArea, Spark } from "../components/charts";
import Topology from "../components/Topology";
import EventFeed from "../components/EventFeed";
import { depColor, fmtPct } from "../lib/format";

export default function Overview({ state }) {
  const { nodes, containers, deployments, history } = state;
  const healthy = nodes.filter((n) => n.state === "ALIVE").length;
  const failed = nodes.filter((n) => n.state === "FAILED").length;
  const running = containers.filter((c) => c.status === "RUNNING").length;
  const last = history.cluster[history.cluster.length - 1] || { cpu: 0, mem: 0 };
  return (
    <>
      <PageHeader title="Cluster overview" subtitle="Everything the master knows right now: node health, placement of every container and cluster-wide load.">
        <Badge tone="violet"><Crown size={12} /> Scheduler: {state.strategy}</Badge>
        {state.recovering && <Badge tone="warn" dot>Recovery in progress</Badge>}
      </PageHeader>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-6">
        <Stat label="Healthy nodes" icon={Server} tone="ok" value={`${healthy}/${nodes.length}`} sub={failed ? `${failed} failed` : "all reporting"} />
        <Stat label="Failed nodes" icon={HeartPulse} tone={failed ? "bad" : "mute"} value={failed} sub={failed ? "containers rescheduled" : "no failures"} />
        <Stat label="Running containers" icon={Boxes} tone="info" value={running} sub={`${deployments.length} deployments`} />
        <Stat label="CPU usage" icon={Cpu} tone="violet" value={fmtPct(last.cpu)} sub="of allocatable cores"><Spark data={history.cluster} k="cpu" color="#a592ff" /></Stat>
        <Stat label="Memory usage" icon={MemoryStick} tone="info" value={fmtPct(last.mem)} sub="of allocatable memory"><Spark data={history.cluster} k="mem" /></Stat>
        <Stat label="Control plane" icon={Crown} tone="ok" value={state.master_id} sub={`term ${state.term} · ${state.masters.filter((m) => m.alive).length}/${state.masters.length} masters up`} />
      </div>

      <Panel className="mt-5" title="Live topology" subtitle="Each square is a container, coloured by deployment. Lines pulse with heartbeats."
        actions={<div className="hidden gap-3 md:flex">{deployments.map((d) => (
          <span key={d.name} className="flex items-center gap-1.5 text-xs text-dim"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: depColor(d.name) }} />{d.name}</span>))}</div>}>
        <Topology state={state} />
      </Panel>

      <div className="mt-5 grid gap-5 xl:grid-cols-5">
        <Panel className="xl:col-span-3" title="Cluster load" subtitle="Last 5 minutes">
          <MetricArea data={history.cluster} series={[{ key: "cpu", name: "CPU", color: "#a592ff" }, { key: "mem", name: "Memory", color: "#7aa7ff" }]} />
        </Panel>
        <Panel className="xl:col-span-2" title="Recent activity" bodyClass="p-2 max-h-[300px] overflow-auto">
          <EventFeed events={state.events} limit={9} compact />
        </Panel>
      </div>
    </>
  );
}
