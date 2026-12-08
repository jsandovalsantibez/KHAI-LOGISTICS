import { useEffect, useMemo, useState } from "react";
import { call } from "./api.js";

const monthKey = (d = new Date()) => d.toLocaleDateString("sv-SE").slice(0, 7);
const shift = (m, n) => { const [y, mo] = m.split("-").map(Number); return monthKey(new Date(y, mo - 1 + n, 15)); };

export default function History() {
  const [month, setMonth] = useState(monthKey());
  const [data, setData] = useState({ items: [] });
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(null);
  const [detail, setDetail] = useState(null);
  const [msg, setMsg] = useState("");

  useEffect(() => { call("history:list-month", { month }).then(setData).catch((e) => setMsg(e.message)); setOpen(null); setDetail(null); }, [month]);
  const items = useMemo(() => data.items.filter((i) => filter === "all" || i.entryType === filter), [data, filter]);
  const byDate = useMemo(() => items.reduce((m, i) => ((m[i.movementDate] ||= []).push(i), m), {}), [items]);

  const show = (i) => {
    setOpen(i.historyKey);
    call("history:get-record", { entryType: i.entryType, recordId: i.id }).then(setDetail).catch((e) => setMsg(e.message));
  };

  return (
    <main>
      <div className="row">
        <button className="ghost" onClick={() => setMonth(shift(month, -1))}>‹</button>
        <b>{month}</b>
        <button className="ghost" onClick={() => setMonth(shift(month, 1))}>›</button>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">Todo</option><option value="movement">Salidas</option><option value="order">Pedidos</option>
        </select>
        <span className="muted">{data.totalExports || 0} registros en el mes</span>
      </div>
      {msg && <p className="toast" onClick={() => setMsg("")}>{msg}</p>}
      {Object.keys(byDate).sort().reverse().map((date) => (
        <section key={date}>
          <h3>{date}</h3>
          {byDate[date].map((i) => (
            <div key={i.historyKey}>
              <div className="item pick" onClick={() => show(i)}>
                <div className="grow"><b>{i.entryTypeLabel}: {i.title}</b><small>{i.userDisplayName} · {i.lineCount} líneas · {i.totalUnits} unid.{i.statusLabel ? ` · ${i.statusLabel}` : ""}</small></div>
              </div>
              {open === i.historyKey && detail && detail.sheets.map((s) => (
                <div className="card" key={s.id} style={{ margin: "6px 0" }}>
                  <b>{s.title || s.sheetName}</b>
                  <table><thead><tr><th>Código</th><th>Producto</th><th>Emb</th><th>PCS</th><th>Total</th></tr></thead>
                    <tbody>{(s.lines.length ? s.lines : s.previewRows).map((l) => <tr key={l.id}><td>{l.code}</td><td>{l.product}</td><td>{l.packs}</td><td>{l.pcs}</td><td>{l.total}</td></tr>)}</tbody></table>
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}
      {items.length === 0 && <p className="muted">Sin actividad este mes.</p>}
    </main>
  );
}
