import { useState } from "react";
import { Check, Crown, Loader2, Play, Skull } from "lucide-react";
import { api } from "../lib/api";
import { Badge, Btn, PageHeader, Panel, StatusBadge } from "../components/ui";
import { fmtTime } from "../lib/format";

function buildSteps(events, target) {
  const kill = [...events].reverse().find((e) => e.kind === "chaos-kill");
  if (!kill) return null;
  const after = events.filter((e) => e.ts >= kill.ts - 0.01);
  const first = (k) => after.find((e) => k.includes(e.kind) && e.ts >= kill.ts);
  const isMaster = kill.target?.startsWith("master");
  const t0 = kill.ts;
  const rel = (e) => (e ? `+${(e.ts - t0).toFixed(1)}s` : null);
  if (isMaster) {
    const el = first(["election-started"]), win = first(["leader-elected"]), act = first(["leader-active"]);
    return { kill, title: `Master ${kill.target} killed`, steps: [
      { label: "Fault injected", detail: `SIGKILL sent to ${kill.target}`, at: "+0.0s", done: true },
      { label: "Leader timeout detected", detail: el ? el.msg : "Followers wait for a missing leader heartbeat (2.5 to 4 s)", at: rel(el), done: !!el },
      { label: "New leader elected", detail: win ? win.msg : "Candidate collects a majority of votes", at: rel(win), done: !!win },
      { label: "Controller resumed", detail: act ? "New leader replays replicated state and reconciles" : "Waiting for the new leader to take over", at: rel(act), done: !!act },
    ] };
  }
  const sus = first(["node-suspect"]), fail = first(["node-failed"]), lost = after.filter((e) => e.kind === "containers-lost");
  const nLost = lost.reduce((s, e) => s + (e.count || 0), 0);
  const rec = after.filter((e) => e.kind === "container-recovery");
  const done = first(["recovery-complete"]);
  return { kill, title: `Worker ${kill.target} killed`, steps: [
    { label: "Fault injected", detail: `SIGKILL sent to ${kill.target} and all its containers`, at: "+0.0s", done: true },
    { label: "Missed heartbeats", detail: sus ? `${kill.target} marked suspect` : "Waiting for 4 s without a heartbeat", at: rel(sus), done: !!sus },
    { label: "Failure confirmed", detail: fail ? `${kill.target} declared failed` : "Declared failed after 8 s of silence", at: rel(fail), done: !!fail },
    { label: "Affected containers identified", detail: lost.length ? `${nLost} container(s) were running on ${kill.target}` : "Master looks up containers on the node", at: rel(lost[0]), done: lost.length > 0 },
    { label: "Replacements scheduled", detail: rec.length ? `${rec.length} of ${nLost || rec.length} placed on healthy workers` : "Scheduler picks healthy nodes", at: rel(rec[rec.length - 1]), done: nLost > 0 && rec.length >= nLost },
    { label: "Desired state restored", detail: done ? done.msg : "All deployments back at their replica count", at: rel(done), done: !!done },
  ] };
}

export default function Simulator({ state, notify }) {
  const [busy, setBusy] = useState(null);
  const run = async (kind, name, action) => {
    setBusy(name + action);
    try { await api.post(`/api/chaos/${kind}/${name}/${action}`); } catch (e) { notify(e.message); }
    setTimeout(() => setBusy(null), 1200);
  };
  const desired = state.deployments.reduce((s, d) => s + d.replicas, 0);
  const running = state.containers.filter((c) => c.status === "RUNNING").length;
  const timeline = buildSteps(state.events, null);
  const nextIdx = timeline ? timeline.steps.findIndex((s) => !s.done) : -1;
  const alive = state.nodes.filter((n) => n.state === "ALIVE");
  const leader = state.masters.find((m) => m.role === "leader");
  const procAlive = (n) => state.procs?.[n]?.alive;

  return (
    <>
      <PageHeader title="Fault tolerance" subtitle="Terminate real processes and watch the cluster detect the failure and heal itself. Nothing here is simulated: the supervisor sends SIGKILL to the node's process group.">
        <Btn variant="danger" icon={Skull} disabled={alive.length < 2} onClick={() => run("node", alive[Math.floor(Math.random() * alive.length)].id, "kill")}>Kill a random worker</Btn>
        <Btn variant="danger" icon={Crown} disabled={!leader} onClick={() => run("master", leader.id, "kill")}>Kill the leader</Btn>
      </PageHeader>

      <div className="mb-5 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-line/80 bg-surface/80 p-4"><p className="text-[13px] font-semibold text-dim">Running vs desired</p>
          <p className="num mt-2 text-3xl font-extrabold">{running}<span className="text-dim"> / {desired}</span></p>
          <p className={`mt-1 text-xs font-semibold ${running === desired ? "text-ok" : "text-warn"}`}>{running === desired ? "Cluster matches desired state" : "Reconciling…"}</p></div>
        <div className="rounded-2xl border border-line/80 bg-surface/80 p-4"><p className="text-[13px] font-semibold text-dim">Healthy workers</p>
          <p className="num mt-2 text-3xl font-extrabold">{alive.length}<span className="text-dim"> / {state.nodes.length}</span></p><p className="mt-1 text-xs text-dim">Failure detection: 4 s suspect · 8 s failed</p></div>
        <div className="rounded-2xl border border-line/80 bg-surface/80 p-4"><p className="text-[13px] font-semibold text-dim">Leader</p>
          <p className="mt-2 text-3xl font-extrabold">{leader?.id || "none"}</p><p className="mt-1 text-xs text-dim">Term {state.term} · majority vote needed</p></div>
      </div>

      <div className="grid gap-5 xl:grid-cols-5">
        <div className="space-y-5 xl:col-span-2">
          <Panel title="Worker nodes" subtitle="Terminate or restart a node process" bodyClass="p-3">
            <ul className="space-y-1">{state.nodes.map((n) => (
              <li key={n.id} className="flex items-center justify-between rounded-xl px-3 py-2.5 hover:bg-white/[.03]">
                <div className="flex items-center gap-3"><span className="font-bold">{n.id}</span><StatusBadge status={n.state} /><span className="num text-xs text-dim">{n.count} containers</span></div>
                {n.state === "FAILED" || procAlive(n.id) === false
                  ? <Btn size="sm" variant="ok" icon={Play} disabled={busy === n.id + "start"} onClick={() => run("node", n.id, "start")}>Start</Btn>
                  : <Btn size="sm" variant="danger" icon={Skull} disabled={busy === n.id + "kill"} onClick={() => run("node", n.id, "kill")}>Kill</Btn>}
              </li>))}
              {!state.nodes.length && <li className="p-4 text-sm text-dim">No workers registered.</li>}</ul>
          </Panel>
          <Panel title="Master nodes" subtitle="Leader election with terms and majority votes" bodyClass="p-3">
            <ul className="space-y-1">{state.masters.map((m) => (
              <li key={m.id} className="flex items-center justify-between rounded-xl px-3 py-2.5 hover:bg-white/[.03]">
                <div className="flex items-center gap-3"><span className="font-bold">{m.id}</span>
                  {m.role === "leader" ? <Badge tone="info"><Crown size={11} /> Leader</Badge> : m.alive ? <Badge tone="violet">Standby</Badge> : <Badge tone="bad" dot>Down</Badge>}</div>
                {m.alive ? <Btn size="sm" variant="danger" icon={Skull} disabled={busy === m.id + "kill"} onClick={() => run("master", m.id, "kill")}>Kill</Btn>
                  : <Btn size="sm" variant="ok" icon={Play} onClick={() => run("master", m.id, "start")}>Start</Btn>}
              </li>))}</ul>
          </Panel>
        </div>

        <Panel className="xl:col-span-3" title={timeline ? timeline.title : "Recovery timeline"} subtitle={timeline ? `Injected at ${fmtTime(timeline.kill.ts)}` : "Kill something to see detection and recovery step by step"}>
          {!timeline ? <div className="py-14 text-center text-sm text-dim">No fault injected yet. Use the controls on the left.</div> : (
            <ol className="relative space-y-0">{timeline.steps.map((s, i) => {
              const cur = i === nextIdx;
              return (
                <li key={s.label} className="relative flex gap-4 pb-6 last:pb-0">
                  {i < timeline.steps.length - 1 && <span className={`absolute left-[15px] top-8 h-[calc(100%-18px)] w-0.5 ${s.done ? "bg-ok/50" : "bg-line"}`} />}
                  <span className={`z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full ring-1 ring-inset ${s.done ? "bg-ok/15 text-ok ring-ok/40" : cur ? "bg-warn/15 text-warn ring-warn/40" : "bg-white/5 text-faint ring-white/10"}`}>
                    {s.done ? <Check size={15} /> : cur ? <Loader2 size={15} className="animate-spin" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                  </span>
                  <div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-3"><p className={`text-sm font-bold ${s.done || cur ? "" : "text-dim"}`}>{s.label}</p><span className="num font-mono text-xs text-dim">{s.at || ""}</span></div>
                    <p className="mt-0.5 text-[13px] text-dim">{s.detail}</p></div>
                </li>);
            })}</ol>)}
        </Panel>
      </div>
    </>
  );
}
