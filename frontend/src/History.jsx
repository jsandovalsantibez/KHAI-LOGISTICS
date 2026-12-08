import { useEffect, useMemo, useState } from "react";
import { call } from "./api.js";
import { Badge, Card, Empty, PageHead, useToast } from "./ui.jsx";
import { fmtNum, monthKey, monthLabel, shiftMonth, ORDER_STATUS } from "./util.js";

const DOW = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export default function History() {
  const toast = useToast();
  const [month, setMonth] = useState(monthKey());
  const [data, setData] = useState({ items: [] });
  const [filter, setFilter] = useState("all");
  const [day, setDay] = useState("");
  const [open, setOpen] = useState(null);
  const [detail, setDetail] = useState(null);
  const [sheet, setSheet] = useState(0);

  useEffect(() => { call("history:list-month", { month }).then(setData).catch((e) => toast(e.message, "err")); setDay(""); setOpen(null); setDetail(null); }, [month]);
  const items = useMemo(() => data.items.filter((i) => filter === "all" || i.entryType === filter), [data, filter]);
  const byDate = useMemo(() => items.reduce((m, i) => ((m[i.movementDate] ||= []).push(i), m), {}), [items]);

  const cells = useMemo(() => {
    const [y, mo] = month.split("-").map(Number);
    const first = new Date(y, mo - 1, 1), offset = (first.getDay() + 6) % 7, days = new Date(y, mo, 0).getDate();
    return [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  }, [month]);

  const show = (i) => {
    if (open === i.historyKey) { setOpen(null); return; }
    setOpen(i.historyKey); setSheet(0); setDetail(null);
    call("history:get-record", { entryType: i.entryType, recordId: i.id }).then(setDetail).catch((e) => toast(e.message, "err"));
  };
  const visibleDates = day ? [day] : Object.keys(byDate).sort().reverse();
  const tone = (i) => (i.entryType === "movement" ? "var(--info)" : i.statusKey === "pending" ? "var(--warn)" : i.statusKey === "reviewed" ? "var(--brand)" : "var(--good)");

  return (
    <>
      <PageHead title="Historial" subtitle="Salidas exportadas y pedidos, día por día.">
        <select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">Salidas y pedidos</option><option value="movement">Solo salidas</option><option value="order">Solo pedidos</option></select>
      </PageHead>
      <div className="grid g-main" style={{ alignItems: "start" }}>
        <Card title="Registros" subtitle={day ? `Día ${day}` : "Todo el mes"} actions={day && <button className="btn btn--ghost btn--sm" onClick={() => setDay("")}>Ver todo el mes</button>}>
          {visibleDates.length === 0 && <Empty icon="history" text="Sin actividad en este período." />}
          {visibleDates.map((d) => (
            <div key={d} style={{ marginBottom: 14 }}>
              <div className="muted" style={{ fontWeight: 700, margin: "4px 0" }}>{new Date(d + "T12:00").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" })}</div>
              <div className="list">{(byDate[d] || []).map((i) => (
                <div key={i.historyKey}>
                  <div className="list__item click" onClick={() => show(i)}>
                    <Badge color={tone(i)}>{i.entryTypeLabel}</Badge>
                    <div className="grow"><b>{i.title}</b><small>{i.userDisplayName} · {i.lineCount} líneas · {fmtNum(i.totalUnits)} unid.{i.statusKey ? ` · ${ORDER_STATUS[i.statusKey]}` : ""}</small></div>
                  </div>
                  {open === i.historyKey && (
                    <div style={{ padding: "4px 6px 14px" }}>
                      {!detail ? <div className="skeleton" style={{ minHeight: 60 }} /> : (
                        <>
                          {detail.sheets.length > 1 && <div className="tabs" style={{ marginBottom: 8 }}>{detail.sheets.map((s, n) => <button key={s.id} className={`tab ${sheet === n ? "on" : ""}`} onClick={() => setSheet(n)}>{s.sheetName}</button>)}</div>}
                          {(() => { const s = detail.sheets[sheet] || detail.sheets[0]; return (
                            <>
                              <p className="muted" style={{ marginBottom: 6 }}>{s.title} · {fmtNum(s.totalPacks)} emb · {fmtNum(s.totalUnits)} unid.</p>
                              <div className="table-wrap"><table><thead><tr><th>Código</th><th>Producto</th><th>Emb</th><th>PCS</th><th>Total</th></tr></thead>
                                <tbody>{(s.lines.length ? s.lines : s.previewRows).map((l) => <tr key={l.id}><td>{l.code}</td><td>{l.product}</td><td>{l.packs}</td><td>{l.pcs}</td><td><b>{fmtNum(l.total)}</b></td></tr>)}</tbody></table></div>
                            </>); })()}
                        </>
                      )}
                    </div>
                  )}
                </div>))}</div>
            </div>
          ))}
        </Card>
        <Card title={monthLabel(month)} subtitle={`${data.totalExports || 0} registros`} actions={<><button className="btn btn--ghost btn--sm" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button><button className="btn btn--ghost btn--sm" onClick={() => setMonth(monthKey())}>Hoy</button><button className="btn btn--ghost btn--sm" onClick={() => setMonth(shiftMonth(month, 1))}>›</button></>}>
          <div className="calendar">
            {DOW.map((d) => <div key={d} className="calendar__dow">{d}</div>)}
            {cells.map((c, n) => c ? (
              <button key={c} className={`day ${byDate[c] ? "has" : ""} ${day === c ? "on" : ""}`} onClick={() => setDay(day === c ? "" : c)}>
                <span>{Number(c.slice(8))}</span>{byDate[c] && <small>{byDate[c].length}</small>}
              </button>) : <div key={`e${n}`} />)}
          </div>
        </Card>
      </div>
    </>
  );
}
