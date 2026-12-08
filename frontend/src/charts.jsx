import { useMemo, useState } from "react";

const fmt = (n) => Math.round(n).toLocaleString("es-CL");
const dayLabel = (d) => new Date(d + "T12:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" });

// Tooltip flotante común a los gráficos.
function Tip({ x, y, title, rows }) {
  return (
    <div className="tip" style={{ left: `${x}%`, top: y }}>
      <b>{title}</b>
      {rows.map((r) => <div key={r.label}><i style={{ background: r.color }} />{r.label}: <b>{fmt(r.value)}</b></div>)}
    </div>
  );
}

export function Sparkline({ data, color = "#fff", w = 120, h = 40 }) {
  if (!data || data.length < 2) return <svg width={w} height={h} />;
  const max = Math.max(...data, 1), min = Math.min(...data, 0);
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, h - 4 - ((v - min) / (max - min || 1)) * (h - 10)]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  return (
    <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={color} opacity=".18" />
      <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" pathLength="1" className="draw" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="3.2" fill={color} />
    </svg>
  );
}

// Área apilada o simple. rows: [{date, ...series}], series: [{key,label,color}]
export function AreaChart({ rows, series, height = 250, stacked = true }) {
  const [hover, setHover] = useState(null);
  const W = 720, H = height, pad = { l: 44, r: 12, t: 12, b: 26 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const calc = useMemo(() => {
    const totals = rows.map((r) => (stacked ? series.reduce((a, s) => a + (r[s.key] || 0), 0) : Math.max(...series.map((s) => r[s.key] || 0))));
    const max = Math.max(...totals, 1);
    const nice = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / nice * 2) / 2 * nice || 1;
    const x = (i) => pad.l + (rows.length === 1 ? iw / 2 : (i / (rows.length - 1)) * iw);
    const y = (v) => pad.t + ih - (v / top) * ih;
    const layers = [];
    const base = rows.map(() => 0);
    series.forEach((s) => {
      const top2 = rows.map((r, i) => (stacked ? base[i] : 0) + (r[s.key] || 0));
      const up = top2.map((v, i) => `${x(i)},${y(v)}`);
      const low = rows.map((_, i) => `${x(i)},${y(stacked ? base[i] : 0)}`).reverse();
      layers.push({ s, area: rows.length === 1 ? "" : `M${up.join("L")}L${low.join("L")}Z`, line: rows.length === 1 ? "" : `M${up.join("L")}` });
      if (stacked) top2.forEach((v, i) => (base[i] = v));
    });
    return { top, x, y, layers };
  }, [rows, series, stacked]);
  if (!rows.length) return null;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * calc.top);
  const step = Math.max(1, Math.ceil(rows.length / 6));
  const h = hover != null ? rows[hover] : null;
  return (
    <div className="chart" style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" onMouseLeave={() => setHover(null)}>
        <defs>{series.map((s) => <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={s.color} stopOpacity=".55" /><stop offset="1" stopColor={s.color} stopOpacity=".08" /></linearGradient>)}</defs>
        {ticks.map((t) => <g key={t}><line x1={pad.l} x2={W - pad.r} y1={calc.y(t)} y2={calc.y(t)} className="grid-line" /><text x={pad.l - 8} y={calc.y(t) + 4} textAnchor="end" className="axis">{fmt(t)}</text></g>)}
        {rows.map((r, i) => i % step === 0 && <text key={r.date} x={calc.x(i)} y={H - 6} textAnchor="middle" className="axis">{dayLabel(r.date)}</text>)}
        {calc.layers.slice().reverse().map(({ s, area, line }) => <g key={s.key}><path d={area} fill={`url(#g-${s.key})`} className="fade" /><path d={line} fill="none" stroke={s.color} strokeWidth="2.4" strokeLinejoin="round" pathLength="1" className="draw" /></g>)}
        {rows.length === 1 && series.map((s) => <circle key={s.key} cx={calc.x(0)} cy={calc.y(rows[0][s.key] || 0)} r="5" fill={s.color} />)}
        {hover != null && <line x1={calc.x(hover)} x2={calc.x(hover)} y1={pad.t} y2={pad.t + ih} className="hover-line" />}
        {rows.map((r, i) => <rect key={r.date} x={calc.x(i) - iw / rows.length / 2} y={pad.t} width={Math.max(8, iw / rows.length)} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />)}
      </svg>
      {h && <Tip x={Math.min(78, Math.max(8, (calc.x(hover) / W) * 100))} y={8} title={dayLabel(h.date)} rows={series.map((s) => ({ label: s.label, value: h[s.key] || 0, color: s.color }))} />}
    </div>
  );
}

// Barras agrupadas por día. rows: [{date, ...series}]
export function BarChart({ rows, series, height = 240 }) {
  const [hover, setHover] = useState(null);
  const W = 720, H = height, pad = { l: 44, r: 8, t: 12, b: 26 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const max = Math.max(...rows.flatMap((r) => series.map((s) => r[s.key] || 0)), 1);
  const nice = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / nice * 2) / 2 * nice || 1;
  const group = iw / Math.max(rows.length, 1), bw = Math.max(2, Math.min(22, (group * 0.72) / series.length));
  const step = Math.max(1, Math.ceil(rows.length / 7));
  const h = hover != null ? rows[hover] : null;
  return (
    <div className="chart" style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => { const v = t * top, y = pad.t + ih - t * ih; return <g key={t}><line x1={pad.l} x2={W - pad.r} y1={y} y2={y} className="grid-line" /><text x={pad.l - 8} y={y + 4} textAnchor="end" className="axis">{fmt(v)}</text></g>; })}
        {rows.map((r, i) => (
          <g key={r.date} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
            <rect x={pad.l + i * group} y={pad.t} width={group} height={ih} fill={hover === i ? "var(--brand-soft)" : "transparent"} opacity=".6" />
            {series.map((s, k) => { const v = r[s.key] || 0, bh = (v / top) * ih; return <rect key={s.key} className="bar-grow" style={{ animationDelay: `${i * 12}ms` }} x={pad.l + i * group + (group - bw * series.length) / 2 + k * bw} y={pad.t + ih - bh} width={bw - 1.5} height={Math.max(bh, v ? 2 : 0)} rx="3" fill={s.color} />; })}
            {i % step === 0 && <text x={pad.l + i * group + group / 2} y={H - 6} textAnchor="middle" className="axis">{dayLabel(r.date)}</text>}
          </g>
        ))}
      </svg>
      {h && <Tip x={Math.min(78, Math.max(8, ((pad.l + hover * group + group / 2) / W) * 100))} y={8} title={dayLabel(h.date)} rows={series.map((s) => ({ label: s.label, value: h[s.key] || 0, color: s.color }))} />}
    </div>
  );
}

export function Donut({ slices, center, sub, size = 190 }) {
  const total = slices.reduce((a, s) => a + s.value, 0);
  const r = 70, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg viewBox="0 0 200 200" width={size} height={size}>
        <circle cx="100" cy="100" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="22" />
        {total > 0 && slices.map((s, i) => {
          const len = (s.value / total) * c, off = acc; acc += len;
          return <circle key={s.label} className="donut-seg" style={{ animationDelay: `${i * 150}ms`, "--len": len, "--gap": c }} cx="100" cy="100" r={r} fill="none" stroke={s.color} strokeWidth="22" strokeDasharray={`${Math.max(len - 3, 0)} ${c}`} strokeDashoffset={-off} transform="rotate(-90 100 100)" strokeLinecap="round" />;
        })}
      </svg>
      <div className="donut__c"><b>{center}</b><span>{sub}</span></div>
    </div>
  );
}

export function HBars({ rows, color = "var(--brand)", unit = "" }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="hbars">
      {rows.map((r, i) => (
        <div key={r.label + i} className="hbar">
          <div className="hbar__t"><span title={r.label}>{r.label}</span><b>{fmt(r.value)}{unit}</b></div>
          <div className="hbar__track"><i style={{ width: `${(r.value / max) * 100}%`, background: r.color || color, animationDelay: `${i * 80}ms` }} /></div>
        </div>
      ))}
    </div>
  );
}
