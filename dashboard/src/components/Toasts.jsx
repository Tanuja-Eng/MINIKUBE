import { useEffect, useRef, useState } from "react";

const TONE = { error: "border-bad/50", warning: "border-warn/50", success: "border-ok/50", info: "border-brand/40" };
const IMPORTANT = new Set(["node-failed", "node-suspect", "node-recovered", "node-joined", "recovery-complete", "leader-elected", "chaos-kill", "container-exited", "unschedulable", "containers-lost"]);

export default function Toasts({ events }) {
  const [items, setItems] = useState([]);
  const last = useRef(null);
  useEffect(() => {
    if (!events?.length) return;
    const top = events[events.length - 1].id;
    if (last.current === null) { last.current = top; return; }
    const fresh = events.filter((e) => e.id > last.current && IMPORTANT.has(e.kind));
    last.current = top;
    if (!fresh.length) return;
    setItems((s) => [...s, ...fresh.slice(-3)].slice(-4));
    fresh.forEach((e) => setTimeout(() => setItems((s) => s.filter((x) => x.id !== e.id)), 6000));
  }, [events]);
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[340px] flex-col gap-2">
      {items.map((e) => (
        <div key={e.id} className={`slide-in rounded-xl border ${TONE[e.level]} bg-raised/95 px-4 py-3 text-[13px] shadow-xl backdrop-blur`}>{e.msg}</div>
      ))}
    </div>
  );
}
