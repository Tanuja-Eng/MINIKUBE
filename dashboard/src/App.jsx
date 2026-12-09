import { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import Sidebar, { NAV } from "./components/Sidebar";
import Toasts from "./components/Toasts";
import Overview from "./pages/Overview";
import Nodes from "./pages/Nodes";
import Containers from "./pages/Containers";
import Resources from "./pages/Resources";
import Scheduler from "./pages/Scheduler";
import Events from "./pages/Events";
import Simulator from "./pages/Simulator";
import { useCluster } from "./lib/useCluster";

const PAGES = { overview: Overview, nodes: Nodes, containers: Containers, resources: Resources, scheduler: Scheduler, events: Events, simulator: Simulator };

export default function App() {
  const { state, connected } = useCluster();
  const [page, setPageRaw] = useState(() => window.location.hash.slice(1) || "overview");
  const [err, setErr] = useState(null);
  const [menu, setMenu] = useState(false);
  const setPage = (p) => { window.location.hash = p; setPageRaw(p); setMenu(false); };
  useEffect(() => { const h = () => setPageRaw(window.location.hash.slice(1) || "overview"); window.addEventListener("hashchange", h); return () => window.removeEventListener("hashchange", h); }, []);
  useEffect(() => { if (err) { const t = setTimeout(() => setErr(null), 5000); return () => clearTimeout(t); } }, [err]);
  const Page = PAGES[page] || Overview;

  return (
    <div className="flex min-h-screen">
      <Sidebar page={page} setPage={setPage} state={state} connected={connected} />
      <main className="min-w-0 flex-1">
        <div className="flex items-center justify-between border-b border-line/60 px-4 py-3 lg:hidden">
          <span className="font-extrabold">MiniKube</span>
          <button aria-label="Menu" onClick={() => setMenu(!menu)} className="rounded-md p-1.5 hover:bg-white/10"><Menu size={20} /></button>
        </div>
        {menu && <div className="space-y-1 border-b border-line/60 p-3 lg:hidden">{NAV.map((n) => <button key={n.id} onClick={() => setPage(n.id)} className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-white/5">{n.label}</button>)}</div>}
        {!connected && state && <div className="bg-warn/15 px-6 py-2 text-center text-sm font-semibold text-warn">Lost connection to the master. Looking for the new leader…</div>}
        <div className="mx-auto max-w-[1400px] px-4 py-7 sm:px-8">
          {!state ? (
            <div className="grid h-[70vh] place-items-center text-center"><div><div className="mx-auto mb-4 h-9 w-9 animate-spin rounded-full border-2 border-line border-t-brand" /><p className="font-bold">Connecting to the cluster</p><p className="mt-1 text-sm text-dim">Start it with <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">python scripts/run_cluster.py</code></p></div></div>
          ) : <Page state={state} notify={setErr} />}
        </div>
      </main>
      {state && <Toasts events={state.events} />}
      {err && <div className="slide-in fixed bottom-5 left-1/2 z-[70] -translate-x-1/2 rounded-xl border border-bad/50 bg-raised px-4 py-3 text-sm shadow-xl">{err}</div>}
    </div>
  );
}
