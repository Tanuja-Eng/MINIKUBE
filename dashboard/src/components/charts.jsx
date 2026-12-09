import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Line, LineChart } from "recharts";
import { fmtTime } from "../lib/format";

const tip = { background: "#0f1830", border: "1px solid #233252", borderRadius: 10, fontSize: 12, color: "#e8eefc" };

export function MetricArea({ data, series, height = 220, domain = [0, 100], unit = "%" }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid stroke="#233252" strokeOpacity={0.5} vertical={false} />
        <XAxis dataKey="t" tickFormatter={fmtTime} tick={{ fill: "#5d6f93", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={50} />
        <YAxis domain={domain} tick={{ fill: "#5d6f93", fontSize: 11 }} axisLine={false} tickLine={false} unit={unit} />
        <Tooltip contentStyle={tip} labelFormatter={fmtTime} formatter={(v) => `${v}${unit}`} />
        {series.map((s) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} fill={`url(#g-${s.key})`} isAnimationActive={false} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Spark({ data, k, color = "#7aa7ff" }) {
  return (
    <div className="absolute inset-x-0 bottom-0 h-10 opacity-70">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}><Line type="monotone" dataKey={k} stroke={color} strokeWidth={1.8} dot={false} isAnimationActive={false} /></LineChart>
      </ResponsiveContainer>
    </div>
  );
}
