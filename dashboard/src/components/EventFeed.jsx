import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { fmtTime } from "../lib/format";

const ICON = { info: [Info, "text-brand"], success: [CheckCircle2, "text-ok"], warning: [AlertTriangle, "text-warn"], error: [XCircle, "text-bad"] };

export default function EventFeed({ events, limit = 12, compact }) {
  const list = [...events].reverse().slice(0, limit);
  if (!list.length) return <p className="py-8 text-center text-sm text-dim">No events yet. Create a deployment to get started.</p>;
  return (
    <ul className="space-y-0.5">
      {list.map((e) => {
        const [Icon, color] = ICON[e.level] || ICON.info;
        return (
          <li key={e.id} className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-white/[.03]">
            <Icon size={15} className={`mt-0.5 shrink-0 ${color}`} />
            <div className="min-w-0 flex-1">
              <p className={`text-[13px] leading-snug ${compact ? "truncate" : ""}`}>{e.msg}</p>
              <p className="mt-0.5 font-mono text-[11px] text-faint">{e.kind}</p>
            </div>
            <time className="num shrink-0 font-mono text-[11px] text-faint">{fmtTime(e.ts)}</time>
          </li>
        );
      })}
    </ul>
  );
}
