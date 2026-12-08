import { useEffect, useMemo, useState } from "react";
import { call } from "./api.js";

const today = () => new Date().toLocaleDateString("sv-SE");
const fmtDate = (v) => v.split("-").reverse().join(".");
const SHEET = { "KM90-1": "KM90-1", "KM90-2": "KM90-2", ALMARZA: "ALMARZA", SANTA_MARIA: "STA MARIA", TEMUCO: "TEMUCO", TALCA: "TALCA" };
const sheetOf = (v) => SHEET[v] || v;

// Logística: arma una salida/ingreso entre locales usando el inventario ya cargado (Excel o agente eleventa).
export default function Logistics({ session }) {
  const [locs, setLocs] = useState([]);
  const [dest, setDest] = useState("");
  const [date, setDate] = useState(today());
  const [origin, setOrigin] = useState("");
  const [inv, setInv] = useState([]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(null);
  const [packs, setPacks] = useState("");
  const [units, setUnits] = useState("");
  const [lines, setLines] = useState([]);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    call("app:get-catalog").then((c) => {
      setLocs(c.locations);
      setDest(c.locations[0]?.value || "");
      setOrigin(c.locations[1]?.value || c.locations[0]?.value || "");
    });
    call("dashboard:get-state").then((s) => s?.lines && setLines(s.lines.filter((l) => l.looseUnits !== undefined && l.originLabel))).catch(() => {});
  }, []);
  useEffect(() => {
    if (!origin) return;
    setPicked(null);
    call("orders:get-inventory", { locationValue: origin }).then((r) => setInv(r.items)).catch((e) => { setInv([]); setMsg(e.message); });
  }, [origin]);
  useEffect(() => { call("dashboard:save-state", { lines, config: { dest, date } }).catch(() => {}); }, [lines]);

  const label = (v) => locs.find((l) => l.value === v)?.label || v;
  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? inv.filter((i) => i.code.toLowerCase() === t || i.product.toLowerCase().includes(t) || i.code.toLowerCase().includes(t)).slice(0, 8) : [];
  }, [inv, q]);

  const add = () => {
    const p = Math.max(0, parseInt(packs) || 0), u = Math.max(0, parseInt(units) || 0);
    if (!picked) return setMsg("Elige un producto.");
    if (p <= 0 && u <= 0) return setMsg("Ingresa embalajes, unidades sueltas o ambos.");
    if (p > 0 && picked.pcs <= 0) return setMsg("Este producto no tiene PCS por embalaje: usa solo unidades.");
    setLines((ls) => [...ls, { id: Date.now() + Math.random(), origin, originLabel: label(origin), code: picked.code, product: picked.product, pcs: picked.pcs, packs: p, looseUnits: u, total: p * picked.pcs + u }]);
    setPicked(null); setQ(""); setPacks(""); setUnits(""); setMsg("");
  };

  const totals = lines.reduce((a, l) => ({ p: a.p + l.packs, u: a.u + l.looseUnits, t: a.t + l.total }), { p: 0, u: 0, t: 0 });

  const exportXlsx = async () => {
    if (!lines.length) return setMsg("Agrega al menos una fila.");
    try {
      const XLSX = await import("xlsx");
      const origins = [...new Set(lines.map((l) => l.origin))];
      const wb = XLSX.utils.book_new();
      const sheets = origins.map((o) => {
        const ls = lines.filter((l) => l.origin === o);
        const title = `INGRESO ${sheetOf(dest)} DE ${sheetOf(o)} ${fmtDate(date)}`;
        const rows = [[title], [], ["CODIGO", "PRODUCTO", "EMB", "UNID", "PCS", "TOTAL PCS"],
          ...ls.map((l) => [l.code, l.product, l.packs, l.looseUnits, l.pcs || "", l.total]),
          ["TOTAL", "", ls.reduce((a, l) => a + l.packs, 0), ls.reduce((a, l) => a + l.looseUnits, 0), "", ls.reduce((a, l) => a + l.total, 0)]];
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
        ws["!cols"] = [{ wch: 16 }, { wch: 52 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 14 }];
        const sheetName = `${label(o)} a ${label(dest)}`.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
        return { sheetName, title, originValue: o, originLabel: label(o), destinationValue: dest, destinationLabel: label(dest), lines: ls.map((l) => ({ ...l, originValue: o })) };
      });
      const data = XLSX.write(wb, { type: "array", bookType: "xlsx" });
      const fileName = `salida-${dest.toLowerCase()}-${date}.xlsx`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      await call("history:save-export", {
        movementDate: date, title: `INGRESO ${sheetOf(dest)} DE ${origins.map(sheetOf).join(" + ")} ${fmtDate(date)}`,
        destinationValue: dest, destinationLabel: label(dest), originValue: origins[0], originLabel: label(origins[0]),
        secondaryOriginValue: origins[1] || null, secondaryOriginLabel: origins[1] ? label(origins[1]) : null,
        isMixed: origins.length > 1, fileName, filePath: "", sheets,
      });
      setMsg(`Excel descargado y guardado en Historial (${sheets.length} hoja/s).`);
    } catch (e) { setMsg(e.message); }
  };

  return (
    <main>
      <div className="row">
        <label>Destino <select value={dest} onChange={(e) => setDest(e.target.value)}>{locs.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></label>
        <label>Fecha <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <span className="grow" />
        <button className="ghost" onClick={() => { if (confirm("¿Vaciar el movimiento?")) setLines([]); }}>Vaciar</button>
        <button onClick={exportXlsx}>Descargar Excel</button>
      </div>
      {msg && <p className="toast" onClick={() => setMsg("")}>{msg}</p>}
      <section className="card">
        <div className="row">
          <label>Origen <select value={origin} onChange={(e) => setOrigin(e.target.value)}>{locs.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></label>
          <input className="grow" placeholder={`Buscar en ${label(origin)} (${inv.length} productos)`} value={picked ? picked.product : q} onChange={(e) => { setPicked(null); setQ(e.target.value); }} />
          <input type="number" min="0" placeholder="emb." value={packs} onChange={(e) => setPacks(e.target.value)} />
          <input type="number" min="0" placeholder="unid." value={units} onChange={(e) => setUnits(e.target.value)} />
          <button onClick={add}>Agregar</button>
        </div>
        {!picked && found.map((i) => <div className="item pick" key={i.code} onClick={() => setPicked(i)}><div className="grow"><b>{i.product}</b><small>{i.code} · stock {i.stock} · PCS {i.pcs || "—"}</small></div></div>)}
      </section>
      <h2>Movimiento ({lines.length} líneas)</h2>
      {lines.map((l) => (
        <div className="item" key={l.id}>
          <div className="grow"><b>{l.product}</b><small>{l.code} · {l.originLabel} · {l.packs} emb × {l.pcs || "—"} + {l.looseUnits} = <b>{l.total}</b></small></div>
          <button className="ghost" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}>✕</button>
        </div>
      ))}
      {lines.length > 0 && <p><b>Total:</b> {totals.p} emb · {totals.u} sueltas · {totals.t} unidades</p>}
    </main>
  );
}
