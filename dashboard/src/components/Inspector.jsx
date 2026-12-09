import { useEffect, useRef, useState } from "react";
import { Terminal, X } from "lucide-react";
import { api } from "../lib/api";
import { Btn, StatusBadge, Tabs } from "./ui";
import { fmtAgo, fmtMB } from "../lib/format";

export default function Inspector({ container, onClose }) {
  const [tab, setTab] = useState("logs");
  const [lines, setLines] = useState([]);
  const [cmd, setCmd] = useState("ps");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const live = container.status === "RUNNING";

  useEffect(() => {
    if (tab !== "logs") return;
    let stop = false;
    const pull = () => api.get(`/api/containers/${container.id}/logs?tail=300`).then((r) => !stop && setLines(r.lines)).catch(() => !stop && setLines(["(logs unavailable: the container's node is unreachable)"]));
    pull();
    const t = live ? setInterval(pull, 1500) : null;
    return () => { stop = true; t && clearInterval(t); };
  }, [container.id, tab, live]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines, out]);

  const run = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api.post(`/api/containers/${container.id}/exec`, { command: cmd }); setOut(`$ ${cmd}\n${r.output}\n[exit ${r.exit_code}]`); }
    catch (err) { setOut(`error: ${err.message}`); }
    setBusy(false);
  };
  const rows = [["Deployment", container.deployment], ["Node", container.node || "unscheduled"], ["Image", container.image],
    ["CPU limit", `${container.cpu} cores`], ["Memory limit", fmtMB(container.mem_mb)], ["CPU now", `${container.cpu_pct}%`],
    ["Memory now", fmtMB(container.mem_used)], ["Restarts", Math.max(0, container.restarts)], ["Origin", container.origin],
    ["Created", `${fmtAgo(container.created)} ago`], ["Reason", container.reason || "-"], ["Replaces", container.replaces || "-"]];

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col border-l border-line bg-surface shadow-2xl slide-in">
      <div className="flex items-center justify-between border-b border-line/60 px-5 py-4">
        <div><p className="font-mono text-sm font-bold">{container.id}</p><div className="mt-1.5"><StatusBadge status={container.status} /></div></div>
        <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-dim hover:bg-white/10"><X size={18} /></button>
      </div>
      <div className="border-b border-line/60 px-5 py-3"><Tabs value={tab} onChange={setTab} tabs={[{ id: "logs", label: "Logs" }, { id: "exec", label: "Terminal" }, { id: "info", label: "Details" }]} /></div>
      <div className="min-h-0 flex-1 p-5">
        {tab === "info" && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">{rows.map(([k, v]) => <div key={k}><dt className="text-xs text-dim">{k}</dt><dd className="mt-0.5 break-all font-mono text-[13px]">{v}</dd></div>)}
            <div className="col-span-2"><dt className="text-xs text-dim">Command</dt><dd className="mt-1 rounded-lg bg-black/30 p-3 font-mono text-xs">{container.command}</dd></div></dl>)}
        {tab === "logs" && (
          <div ref={box} className="h-full overflow-auto rounded-xl bg-black/40 p-4 font-mono text-xs leading-relaxed text-dim">
            {lines.length ? lines.map((l, i) => <div key={i}><span className="select-none text-faint">{String(i + 1).padStart(3)}  </span><span className="text-ink/90">{l}</span></div>) : "No output yet."}
          </div>)}
        {tab === "exec" && (
          <div className="flex h-full flex-col gap-3">
            <form onSubmit={run} className="flex gap-2">
              <input value={cmd} onChange={(e) => setCmd(e.target.value)} disabled={!live} className="flex-1 rounded-lg border border-line bg-black/30 px-3 py-2 font-mono text-sm outline-none focus:border-brand" placeholder="ps, ls /, cat /etc/hostname" />
              <Btn variant="primary" icon={Terminal} disabled={!live || busy}>Run</Btn>
            </form>
            <pre ref={box} className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-xl bg-black/40 p-4 font-mono text-xs text-ink/90">{live ? out || "Run a command inside the container's namespaces." : "Container is not running."}</pre>
          </div>)}
      </div>
    </div>
  );
}
