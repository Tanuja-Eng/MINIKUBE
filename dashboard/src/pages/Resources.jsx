import { useState } from "react";
import { Bar, PageHeader, Panel, Tabs } from "../components/ui";
import { MetricArea } from "../components/charts";
import { depColor, fmtMB } from "../lib/format";
import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function Resources({ state }) {
  const [sel, setSel] = useState("cluster");
  const { history, nodes, containers } = state;
  const data = sel === "cluster" ? history.cluster : history.nodes[sel] || [];
  const tabs = [{ id: "cluster", label: "Whole cluster" }, ...nodes.map((n) => ({ id: n.id, label: n.id }))];
  const compare = nodes.map((n) => ({ name: n.id, CPU: +n.cpu_util.toFixed(1), Memory: +n.mem_util.toFixed(1) }));
  const top = containers.filter((c) => c.status === "RUNNING").sort((a, b) => b.cpu_pct - a.cpu_pct).slice(0, 8);
  const cur = data[data.length - 1] || { cpu: 0, mem: 0 };
  return (
    <>
      <PageHeader title="Resource monitoring" subtitle="CPU and memory are read from each container's cgroup (or its process tree in dev mode) and aggregated per node.">
        <Tabs tabs={tabs} value={sel} onChange={setSel} />
      </PageHeader>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="CPU utilisation" subtitle={`${sel === "cluster" ? "Cluster" : sel} · now ${cur.cpu}%`}><MetricArea data={data} series={[{ key: "cpu", name: "CPU", color: "#a592ff" }]} /></Panel>
        <Panel title="Memory utilisation" subtitle={`${sel === "cluster" ? "Cluster" : sel} · now ${cur.mem}%`}><MetricArea data={data} series={[{ key: "mem", name: "Memory", color: "#7aa7ff" }]} /></Panel>
        <Panel title="Node comparison" subtitle="Current utilisation of each worker's allocatable resources">
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={compare} margin={{ left: -18, right: 8, top: 8 }}>
              <CartesianGrid stroke="#233252" strokeOpacity={0.5} vertical={false} />
              <XAxis dataKey="name" tick={{ fill: "#93a3c4", fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis domain={[0, 100]} unit="%" tick={{ fill: "#5d6f93", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: "#ffffff08" }} contentStyle={{ background: "#0f1830", border: "1px solid #233252", borderRadius: 10, fontSize: 12 }} />
              <RBar dataKey="CPU" fill="#a592ff" radius={[6, 6, 0, 0]} isAnimationActive={false} />
              <RBar dataKey="Memory" fill="#7aa7ff" radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Busiest containers" subtitle="By CPU, right now" bodyClass="p-5 space-y-3.5">
          {top.length === 0 && <p className="py-6 text-center text-sm text-dim">No running containers.</p>}
          {top.map((c) => (
            <div key={c.id}>
              <div className="mb-1.5 flex items-center justify-between text-xs"><span className="flex items-center gap-2 font-mono font-semibold"><i className="h-2 w-2 rounded-sm" style={{ background: depColor(c.deployment) }} />{c.id}<span className="font-sans font-normal text-dim">{c.node}</span></span><span className="num text-dim">{c.cpu_pct.toFixed(0)}% CPU · {fmtMB(c.mem_used)}</span></div>
              <Bar value={(c.cpu_pct / (c.cpu * 100)) * 100} tone="violet" />
            </div>))}
        </Panel>
      </div>
    </>
  );
}
