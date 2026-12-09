import { useState } from "react";
import { Minus, Play, Plus, Rocket, Square, Trash2, Search } from "lucide-react";
import { api } from "../lib/api";
import { Bar, Btn, Empty, PageHeader, Panel, StatusBadge } from "../components/ui";
import DeployModal from "../components/DeployModal";
import Inspector from "../components/Inspector";
import { depColor, fmtAgo, fmtMB } from "../lib/format";

export default function Containers({ state, notify }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const act = (p) => p.catch((e) => notify(e.message));
  const conts = state.containers.filter((c) => showDone || ["RUNNING", "PENDING"].includes(c.status)).sort((a, b) => a.deployment.localeCompare(b.deployment) || a.created - b.created);
  const selected = sel && state.containers.find((c) => c.id === sel);
  return (
    <>
      <PageHeader title="Containers" subtitle="Deployments declare how many replicas you want. The controller keeps reality equal to that, even when nodes die.">
        <Btn variant="primary" icon={Rocket} onClick={() => setOpen(true)}>New deployment</Btn>
      </PageHeader>

      <Panel title="Deployments" subtitle="Desired state" bodyClass="">
        {state.deployments.length === 0 ? <Empty title="Nothing is running" hint="Create your first deployment. Pick a preset such as the web service and the scheduler will spread its replicas across the workers."><Btn variant="primary" icon={Rocket} onClick={() => setOpen(true)}>New deployment</Btn></Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-dim"><th className="px-5 py-3 font-semibold">Name</th><th className="font-semibold">Ready</th><th className="font-semibold">Resources per replica</th><th className="px-5 text-right font-semibold">Actions</th></tr></thead>
            <tbody>{state.deployments.map((d) => {
              const paused = d.replicas === 0 && d.paused_replicas;
              return (
                <tr key={d.name} className="border-t border-line/50">
                  <td className="px-5 py-3.5"><span className="flex items-center gap-2.5 font-bold"><i className="h-3 w-3 rounded" style={{ background: depColor(d.name) }} />{d.name}{paused && <span className="text-xs font-medium text-dim">stopped</span>}</span></td>
                  <td className="w-56"><div className="flex items-center gap-3"><span className="num w-10 font-bold">{d.ready}/{d.replicas}</span><Bar value={d.replicas ? (d.ready / d.replicas) * 100 : 0} tone="ok" className="w-28" /></div></td>
                  <td className="num text-dim">{d.cpu} CPU · {fmtMB(d.mem_mb)}</td>
                  <td className="px-5"><div className="flex justify-end gap-1.5">
                    <Btn size="sm" aria-label="Scale down" icon={Minus} disabled={d.replicas < 1} onClick={() => act(api.post(`/api/deployments/${d.name}/scale`, { replicas: d.replicas - 1 }))} />
                    <Btn size="sm" aria-label="Scale up" icon={Plus} onClick={() => act(api.post(`/api/deployments/${d.name}/scale`, { replicas: d.replicas + 1 }))} />
                    {paused ? <Btn size="sm" variant="ok" icon={Play} onClick={() => act(api.post(`/api/deployments/${d.name}/start`))}>Start</Btn>
                      : <Btn size="sm" icon={Square} onClick={() => act(api.post(`/api/deployments/${d.name}/stop`))}>Stop</Btn>}
                    <Btn size="sm" variant="danger" icon={Trash2} aria-label="Delete deployment" onClick={() => window.confirm(`Delete deployment "${d.name}" and all its containers?`) && act(api.del(`/api/deployments/${d.name}`))} />
                  </div></td>
                </tr>);
            })}</tbody></table></div>)}
      </Panel>

      <Panel className="mt-5" title="Containers" subtitle="Actual state, live from the workers" bodyClass=""
        actions={<label className="flex cursor-pointer items-center gap-2 text-xs text-dim"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="accent-brand" />Show finished and lost</label>}>
        {conts.length === 0 ? <Empty title="No containers" hint="Containers appear here as soon as the scheduler places them." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-dim"><th className="px-5 py-3 font-semibold">Container</th><th className="font-semibold">Node</th><th className="font-semibold">Status</th><th className="font-semibold">CPU</th><th className="font-semibold">Memory</th><th className="font-semibold">Restarts</th><th className="font-semibold">Age</th><th className="px-5 text-right font-semibold">Actions</th></tr></thead>
            <tbody>{conts.map((c) => (
              <tr key={c.id} className="border-t border-line/50 hover:bg-white/[.02]">
                <td className="px-5 py-3"><span className="flex items-center gap-2 font-mono text-[13px] font-semibold"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: depColor(c.deployment) }} />{c.id}</span></td>
                <td className="text-dim">{c.node || "-"}</td>
                <td><StatusBadge status={c.status} /></td>
                <td className="w-32"><div className="num mb-1 text-xs text-dim">{c.cpu_pct.toFixed(0)}% of {(c.cpu * 100).toFixed(0)}%</div><Bar value={(c.cpu_pct / (c.cpu * 100)) * 100} tone="violet" /></td>
                <td className="w-32"><div className="num mb-1 text-xs text-dim">{fmtMB(c.mem_used)} / {fmtMB(c.mem_mb)}</div><Bar value={(c.mem_used / c.mem_mb) * 100} /></td>
                <td className="num text-dim">{Math.max(0, c.restarts)}</td>
                <td className="num text-dim">{fmtAgo(c.created)}</td>
                <td className="px-5"><div className="flex justify-end gap-1.5">
                  <Btn size="sm" icon={Search} onClick={() => setSel(c.id)}>Inspect</Btn>
                  {["RUNNING", "PENDING"].includes(c.status) && <Btn size="sm" variant="danger" icon={Trash2} aria-label="Delete container" title="Delete (it will be replaced)" onClick={() => act(api.del(`/api/containers/${c.id}`))} />}
                </div></td>
              </tr>))}</tbody></table></div>)}
      </Panel>
      <DeployModal open={open} onClose={() => setOpen(false)} onError={notify} />
      {selected && <Inspector container={selected} onClose={() => setSel(null)} />}
    </>
  );
}
