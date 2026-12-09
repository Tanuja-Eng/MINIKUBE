import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { Badge, PageHeader, Panel, Tabs } from "../components/ui";
import EventFeed from "../components/EventFeed";
import { depColor } from "../lib/format";

export default function Events({ state }) {
  const [lvl, setLvl] = useState("all");
  const [cid, setCid] = useState(null);
  const [lines, setLines] = useState([]);
  const box = useRef(null);
  const running = state.containers.filter((c) => c.status === "RUNNING");
  const current = cid && running.find((c) => c.id === cid) ? cid : running[0]?.id;
  const events = lvl === "all" ? state.events : state.events.filter((e) => e.level === lvl);

  useEffect(() => {
    if (!current) { setLines([]); return; }
    let stop = false;
    const pull = () => api.get(`/api/containers/${current}/logs?tail=200`).then((r) => !stop && setLines(r.lines)).catch(() => {});
    pull(); const t = setInterval(pull, 1200);
    return () => { stop = true; clearInterval(t); };
  }, [current]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines]);

  return (
    <>
      <PageHeader title="Logs and events" subtitle="The event stream records every scheduling decision, failure and recovery. Container logs are tailed live from the worker that runs them." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Event timeline" subtitle={`${events.length} events`} bodyClass="p-2 max-h-[640px] overflow-auto"
          actions={<Tabs value={lvl} onChange={setLvl} tabs={[{ id: "all", label: "All" }, { id: "error", label: "Errors" }, { id: "warning", label: "Warnings" }, { id: "success", label: "Recovery" }]} />}>
          <EventFeed events={events} limit={150} />
        </Panel>
        <Panel title="Container logs" subtitle="Live tail" bodyClass="p-4"
          actions={<select value={current || ""} onChange={(e) => setCid(e.target.value)} className="rounded-lg border border-line bg-black/30 px-2.5 py-1.5 font-mono text-xs outline-none focus:border-brand">
            {running.length === 0 && <option>no running containers</option>}
            {running.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.node}</option>)}</select>}>
          <div ref={box} className="h-[560px] overflow-auto rounded-xl bg-black/40 p-4 font-mono text-xs leading-relaxed">
            {lines.length === 0 ? <span className="text-dim">Waiting for output…</span> : lines.map((l, i) => <div key={i}><span className="select-none text-faint">{String(i + 1).padStart(3)}  </span>{l}</div>)}
          </div>
          {current && <div className="mt-3 flex items-center gap-2 text-xs text-dim"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: depColor(current.replace(/-[a-z0-9]{5}$/, "")) }} />Streaming from <Badge>{running.find((c) => c.id === current)?.node}</Badge></div>}
        </Panel>
      </div>
    </>
  );
}
