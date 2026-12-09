import { useState } from "react";
import { Check, X } from "lucide-react";
import { api } from "../lib/api";
import { Badge, Bar, Empty, PageHeader, Panel } from "../components/ui";
import { depColor, fmtTime } from "../lib/format";

const ORIGIN = { "scale-up": ["info", "New replica"], recovery: ["ok", "Recovery"], restart: ["warn", "Restart"] };

export default function Scheduler({ state, notify }) {
  const [open, setOpen] = useState(null);
  const decisions = [...state.decisions].reverse();
  const shown = open ?? decisions[0]?.container;
  const deps = state.deployments.map((d) => d.name);
  const stack = state.nodes.map((n) => {
    const row = { name: n.id };
    deps.forEach((d) => (row[d] = state.containers.filter((c) => c.node === n.id && c.deployment === d && c.status === "RUNNING").length));
    return row;
  });
  const max = Math.max(1, ...stack.map((r) => deps.reduce((s, d) => s + r[d], 0)));
  return (
    <>
      <PageHeader title="Scheduler" subtitle="Every placement is recorded with the score of each candidate node, so you can see exactly why a container landed where it did." />
      <div className="grid gap-4 md:grid-cols-3">
        {Object.entries(state.strategies).map(([id, desc]) => (
          <button key={id} onClick={() => api.post("/api/scheduler/strategy", { strategy: id }).catch((e) => notify(e.message))}
            className={`rounded-2xl border p-4 text-left transition ${state.strategy === id ? "border-brand bg-brand/10" : "border-line/80 bg-surface/80 hover:bg-white/5"}`}>
            <div className="flex items-center justify-between"><p className="font-bold capitalize">{id}</p>{state.strategy === id && <Badge tone="info">Active</Badge>}</div>
            <p className="mt-1.5 text-sm leading-snug text-dim">{desc}</p>
          </button>))}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-5">
        <Panel className="xl:col-span-2" title="Workload distribution" subtitle="Running containers per node">
          <div className="space-y-4">{stack.map((r) => {
            const total = deps.reduce((s, d) => s + r[d], 0);
            return (<div key={r.name}>
              <div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold">{r.name}</span><span className="num text-dim">{total} containers</span></div>
              <div className="flex h-5 overflow-hidden rounded-md bg-white/5" style={{ width: "100%" }}>
                {deps.map((d) => r[d] > 0 && <div key={d} title={`${d}: ${r[d]}`} className="grid place-items-center text-[10px] font-bold text-bg transition-all duration-500" style={{ width: `${(r[d] / max) * 100}%`, background: depColor(d) }}>{r[d]}</div>)}
              </div></div>);
          })}{!stack.length && <p className="text-sm text-dim">No nodes yet.</p>}</div>
          <p className="mt-6 rounded-xl bg-white/[.03] p-3.5 text-xs leading-relaxed text-dim">
            <b className="text-ink">Balanced score</b> = 0.35 × free CPU + 0.35 × free memory + 0.15 × (1 − live CPU load) + 0.15 × (1 − container count / limit). Nodes that are not alive, or lack the requested CPU or memory, are filtered out first.
          </p>
        </Panel>

        <Panel className="xl:col-span-3" title="Scheduling decisions" subtitle="Newest first. Select one to see how each node scored." bodyClass="">
          {decisions.length === 0 ? <Empty title="No decisions yet" hint="Deploy something and the placement reasoning shows up here." /> : (
            <div className="grid md:grid-cols-5">
              <ul className="max-h-[430px] overflow-auto border-b border-line/50 p-2 md:col-span-2 md:border-b-0 md:border-r">
                {decisions.map((d) => {
                  const [tone, label] = ORIGIN[d.origin] || ORIGIN["scale-up"];
                  return (<li key={d.container + d.ts}>
                    <button onClick={() => setOpen(d.container)} className={`w-full rounded-lg px-3 py-2.5 text-left transition ${shown === d.container ? "bg-brand/12" : "hover:bg-white/5"}`}>
                      <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 truncate font-mono text-xs font-semibold"><i className="h-2 w-2 shrink-0 rounded-sm" style={{ background: depColor(d.deployment) }} />{d.container}</span><Badge tone={tone}>{label}</Badge></div>
                      <p className="mt-1 text-xs text-dim">{d.chosen ? <>→ <b className="text-ink">{d.chosen}</b></> : "no node available"} · {fmtTime(d.ts)}</p>
                    </button></li>);
                })}
              </ul>
              <div className="p-5 md:col-span-3">
                {(() => {
                  const d = decisions.find((x) => x.container === shown) || decisions[0];
                  return (<>
                    <p className="text-sm"><span className="font-mono font-bold">{d.container}</span> <span className="text-dim">· strategy {d.strategy}</span></p>
                    <div className="mt-4 space-y-3">{d.candidates.map((c) => (
                      <div key={c.node} className={`rounded-xl border p-3 ${c.node === d.chosen ? "border-ok/50 bg-ok/8" : "border-line/70"}`}>
                        <div className="flex items-center justify-between"><span className="flex items-center gap-2 text-sm font-bold">{c.eligible ? <Check size={14} className="text-ok" /> : <X size={14} className="text-bad" />}{c.node}{c.node === d.chosen && <Badge tone="ok">Chosen</Badge>}</span><span className="num text-sm font-bold">{c.eligible ? c.score.toFixed(3) : "excluded"}</span></div>
                        <Bar value={c.eligible ? c.score * 100 : 0} tone="ok" className="mt-2.5" />
                        <p className="mt-2 text-xs text-dim">{c.eligible ? `${c.free_cpu} CPU and ${c.free_mem} MB free · ${c.count} containers` : c.reason}</p>
                      </div>))}</div></>);
                })()}
              </div>
            </div>)}
        </Panel>
      </div>
    </>
  );
}
