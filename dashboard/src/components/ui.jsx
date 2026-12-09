import { X } from "lucide-react";
import { STATE_TONE } from "../lib/format";

const TONES = {
  ok: "bg-ok/12 text-ok ring-ok/25", warn: "bg-warn/12 text-warn ring-warn/25", bad: "bg-bad/12 text-bad ring-bad/25",
  info: "bg-brand/12 text-brand ring-brand/25", violet: "bg-violet/12 text-violet ring-violet/25", mute: "bg-white/5 text-dim ring-white/10",
};
export const toneText = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-brand", violet: "text-violet", mute: "text-dim" };
export const toneBar = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", info: "bg-brand", violet: "bg-violet", mute: "bg-faint" };

export function Badge({ tone = "mute", dot, children, className = "" }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONES[tone]} ${className}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${toneBar[tone]}`} />}
      {children}
    </span>
  );
}
export const StatusBadge = ({ status }) => <Badge tone={STATE_TONE[status] || "mute"} dot>{status[0] + status.slice(1).toLowerCase()}</Badge>;

export function Panel({ title, subtitle, actions, children, className = "", bodyClass = "p-5" }) {
  return (
    <section className={`rounded-2xl border border-line/80 bg-surface/80 shadow-[0_1px_0_rgba(255,255,255,.03)_inset] backdrop-blur ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-line/60 px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-bold tracking-tight">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-dim">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function Bar({ value, tone = "info", className = "" }) {
  const v = Math.max(0, Math.min(100, value || 0));
  const t = v > 85 ? "bad" : v > 65 ? "warn" : tone;
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-white/8 ${className}`}>
      <div className={`h-full rounded-full transition-all duration-700 ${toneBar[t]}`} style={{ width: `${v}%` }} />
    </div>
  );
}

const BTN = {
  primary: "bg-brand text-bg hover:bg-brand/90 font-bold",
  ghost: "bg-white/5 text-ink hover:bg-white/10 ring-1 ring-inset ring-white/10",
  danger: "bg-bad/15 text-bad hover:bg-bad/25 ring-1 ring-inset ring-bad/30",
  ok: "bg-ok/15 text-ok hover:bg-ok/25 ring-1 ring-inset ring-ok/30",
};
export function Btn({ variant = "ghost", size = "md", icon: Icon, children, className = "", ...p }) {
  const sz = size === "sm" ? "px-2.5 py-1 text-xs gap-1.5" : "px-3.5 py-2 text-sm gap-2";
  return (
    <button {...p} className={`inline-flex items-center justify-center rounded-lg font-semibold transition disabled:opacity-40 disabled:pointer-events-none ${sz} ${BTN[variant]} ${className}`}>
      {Icon && <Icon size={size === "sm" ? 13 : 15} />}
      {children}
    </button>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-dim">{subtitle}</p>
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

export function Empty({ title, hint, children }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <p className="font-semibold">{title}</p>
      <p className="max-w-sm text-sm text-dim">{hint}</p>
      {children}
    </div>
  );
}

export function Modal({ open, onClose, title, children, width = "max-w-xl" }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div className={`w-full ${width} rounded-2xl border border-line bg-surface shadow-2xl`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line/60 px-5 py-3.5">
          <h3 className="font-bold">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-dim hover:bg-white/10"><X size={16} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, tone = "info", icon: Icon, children }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line/80 bg-surface/80 p-4">
      <div className="flex items-center justify-between text-dim">
        <span className="text-[13px] font-semibold">{label}</span>
        {Icon && <Icon size={16} className={toneText[tone]} />}
      </div>
      <div className="num mt-2 text-[28px] font-extrabold leading-none tracking-tight">{value}</div>
      <div className="mt-1.5 text-xs text-dim">{sub}</div>
      {children}
    </div>
  );
}

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="inline-flex rounded-lg bg-white/5 p-0.5 ring-1 ring-inset ring-white/10">
    {tabs.map((t) => (
      <button key={t.id} onClick={() => onChange(t.id)}
        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${value === t.id ? "bg-brand text-bg" : "text-dim hover:text-ink"}`}>
        {t.label}
      </button>
    ))}
  </div>
);
