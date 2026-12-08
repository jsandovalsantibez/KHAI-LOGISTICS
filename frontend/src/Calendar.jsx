import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./ui.jsx";
import { monthKey, monthLabel, shiftMonth, todayISO } from "./util.js";

const DOW = ["L", "M", "M", "J", "V", "S", "D"];
const pad = (n) => String(n).padStart(2, "0");

// Calendario mensual. markers: { "YYYY-MM-DD": [colores...] }. Admite día seleccionado o rango.
export function CalendarGrid({ month, onMonth, markers = {}, selected, onSelect, range, onRangeClick, size = "md", heat = false }) {
  const cells = useMemo(() => {
    const [y, mo] = month.split("-").map(Number);
    const first = new Date(y, mo - 1, 1), offset = (first.getDay() + 6) % 7, days = new Date(y, mo, 0).getDate();
    return [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${pad(i + 1)}`)];
  }, [month]);
  const today = todayISO();
  const maxCount = Math.max(1, ...Object.values(markers).map((m) => m.length));
  const inRange = (d) => range && range.from && range.to && d >= range.from && d <= range.to;
  return (
    <div className={`cal cal--${size}`}>
      <div className="cal__head">
        <button className="icon-btn cal__nav" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Mes anterior"><Icon n="chevron" size={18} /></button>
        <b>{monthLabel(month)}</b>
        <button className="icon-btn cal__nav cal__nav--r" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Mes siguiente"><Icon n="chevron" size={18} /></button>
      </div>
      <div className="cal__grid">
        {DOW.map((d, i) => <div key={i} className="cal__dow">{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const m = markers[d] || [];
          const edge = range && (d === range.from || d === range.to);
          return (
            <button key={d} className={`cal__day ${m.length ? "has" : ""} ${selected === d ? "on" : ""} ${d === today ? "today" : ""} ${inRange(d) ? "inrange" : ""} ${edge ? "edge" : ""}`}
              style={heat && m.length ? { "--heat": Math.min(1, m.length / maxCount) } : undefined}
              onClick={() => (onRangeClick ? onRangeClick(d) : onSelect && onSelect(selected === d ? "" : d))}>
              <span>{Number(d.slice(8))}</span>
              {m.length > 0 && size !== "sm" && <span className="cal__dots">{[...new Set(m)].slice(0, 3).map((c) => <i key={c} style={{ background: c }} />)}{m.length > 1 && <em>{m.length}</em>}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const fmtShort = (d) => new Date(d + "T12:00").toLocaleDateString("es-CL", { day: "numeric", month: "short" });
const addDays = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return x.toLocaleDateString("sv-SE"); };

export const PRESETS = [
  { key: "7", label: "Últimos 7 días", get: () => ({ from: addDays(todayISO(), -6), to: todayISO() }) },
  { key: "30", label: "Últimos 30 días", get: () => ({ from: addDays(todayISO(), -29), to: todayISO() }) },
  { key: "90", label: "Últimos 90 días", get: () => ({ from: addDays(todayISO(), -89), to: todayISO() }) },
  { key: "mes", label: "Este mes", get: () => { const m = monthKey(); const [y, mo] = m.split("-").map(Number); return { from: `${m}-01`, to: `${m}-${pad(new Date(y, mo, 0).getDate())}` }; } },
  { key: "ant", label: "Mes anterior", get: () => { const m = shiftMonth(monthKey(), -1); const [y, mo] = m.split("-").map(Number); return { from: `${m}-01`, to: `${m}-${pad(new Date(y, mo, 0).getDate())}` }; } },
];

// Selector de rango de fechas con atajos y calendario.
export function RangePicker({ from, to, onChange }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(to.slice(0, 7));
  const [pick, setPick] = useState(null);
  const box = useRef();
  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close);
  }, []);
  const click = (d) => {
    if (!pick) return setPick(d);
    const [a, b] = d < pick ? [d, pick] : [pick, d];
    setPick(null); onChange({ from: a, to: b }); setOpen(false);
  };
  const active = PRESETS.find((p) => { const r = p.get(); return r.from === from && r.to === to; });
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button className="btn btn--ghost range-btn" onClick={() => setOpen(!open)}>
        <Icon n="history" size={18} /><span>{active ? active.label : `${fmtShort(from)} – ${fmtShort(to)}`}</span><small className="muted">{fmtShort(from)} – {fmtShort(to)}</small>
      </button>
      {open && (
        <div className="popover">
          <div className="popover__presets">{PRESETS.map((p) => <button key={p.key} className={`tab ${active?.key === p.key ? "on" : ""}`} onClick={() => { onChange(p.get()); setOpen(false); }}>{p.label}</button>)}</div>
          <div>
            <p className="muted" style={{ marginBottom: 6 }}>{pick ? `Inicio: ${fmtShort(pick)} · elige la fecha final` : "O elige un rango: toca la fecha inicial y la final"}</p>
            <CalendarGrid month={month} onMonth={setMonth} size="sm" range={pick ? { from: pick, to: pick } : { from, to }} onRangeClick={click} />
          </div>
        </div>
      )}
    </div>
  );
}
