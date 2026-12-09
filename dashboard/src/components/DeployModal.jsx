import { useState } from "react";
import { api } from "../lib/api";
import { Btn, Modal } from "./ui";
import { PRESETS } from "../lib/presets";

const field = "w-full rounded-lg border border-line bg-black/30 px-3 py-2 text-sm outline-none focus:border-brand";

export default function DeployModal({ open, onClose, onError }) {
  const [f, setF] = useState({ ...PRESETS[0] });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      await api.post("/api/deployments", { name: f.name, command: f.command, image: "busybox", replicas: +f.replicas, cpu: +f.cpu, mem_mb: +f.mem_mb });
      onClose();
    } catch (err) { onError(err.message); }
    setBusy(false);
  };
  return (
    <Modal open={open} onClose={onClose} title="New deployment" width="max-w-2xl">
      <div className="mb-4 grid grid-cols-2 gap-2">
        {PRESETS.map((p) => (
          <button key={p.name} type="button" onClick={() => setF({ ...p })}
            className={`rounded-xl border p-3 text-left transition ${f.name === p.name ? "border-brand bg-brand/10" : "border-line hover:bg-white/5"}`}>
            <p className="text-sm font-bold">{p.label}</p><p className="mt-1 text-xs leading-snug text-dim">{p.desc}</p>
          </button>))}
      </div>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-4 gap-3">
          <label className="col-span-2 text-xs font-semibold text-dim">Name<input className={field + " mt-1"} value={f.name} onChange={set("name")} pattern="[a-z0-9][a-z0-9\-]*" required /></label>
          <label className="text-xs font-semibold text-dim">Replicas<input type="number" min="0" max="20" className={field + " mt-1"} value={f.replicas} onChange={set("replicas")} /></label>
          <label className="text-xs font-semibold text-dim">CPU (cores)<input type="number" step="0.05" min="0.05" className={field + " mt-1"} value={f.cpu} onChange={set("cpu")} /></label>
        </div>
        <label className="block text-xs font-semibold text-dim">Memory limit (MB)<input type="number" min="8" className={field + " mt-1"} value={f.mem_mb} onChange={set("mem_mb")} /></label>
        <label className="block text-xs font-semibold text-dim">Command<textarea rows={3} className={field + " mt-1 font-mono text-xs"} value={f.command} onChange={set("command")} required /></label>
        <div className="flex justify-end gap-2 pt-2"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={busy}>Deploy</Btn></div>
      </form>
    </Modal>
  );
}
