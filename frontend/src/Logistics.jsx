import { useEffect, useMemo, useRef, useState } from "react";
import { call } from "./api.js";
import { Card, Empty, Icon, PageHead, useToast } from "./ui.jsx";
import { LOC_COLORS, fmtNum, todayISO } from "./util.js";

const SHEET = { "KM90-1": "KM90-1", "KM90-2": "KM90-2", ALMARZA: "ALMARZA", SANTA_MARIA: "STA MARIA", TEMUCO: "TEMUCO", TALCA: "TALCA" };
const sheetOf = (v) => SHEET[v] || v;
const fmtDate = (v) => v.split("-").reverse().join(".");

// Logística: arma salidas/ingresos entre locales con el inventario guardado en el servidor y exporta el Excel por origen.
export default function Logistics({ go }) {
  const toast = useToast();
  const [locs, setLocs] = useState([]);
  const [dest, setDest] = useState("");
  const [date, setDate] = useState(todayISO());
  const [origin, setOrigin] = useState("");
  const [inv, setInv] = useState([]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(null);
  const [packs, setPacks] = useState("");
  const [units, setUnits] = useState("");
  const [lines, setLines] = useState([]);
  const [editing, setEditing] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const qRef = useRef();

  useEffect(() => {
    (async () => {
      const c = await call("app:get-catalog");
      setLocs(c.locations);
      const saved = await call("dashboard:get-state").catch(() => null);
      setDest(saved?.config?.dest || c.locations[0]?.value || "");
      if (saved?.config?.date) setDate(saved.config.date);
      setOrigin(c.locations[1]?.value || c.locations[0]?.value || "");
      if (Array.isArray(saved?.lines)) setLines(saved.lines.filter((l) => l.originLabel !== undefined && l.looseUnits !== undefined));
      setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (!origin) return;
    setPicked(null); setInv([]);
    call("orders:get-inventory", { locationValue: origin }).then((r) => setInv(r.items)).catch((e) => toast(e.message, "err"));
  }, [origin]);
  useEffect(() => { if (loaded) call("dashboard:save-state", { lines, config: { dest, date } }).catch(() => {}); }, [lines, dest, date, loaded]);

  const label = (v) => locs.find((l) => l.value === v)?.label || v;
  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t && !picked ? inv.filter((i) => i.code.toLowerCase() === t || i.product.toLowerCase().includes(t) || i.code.toLowerCase().includes(t)).slice(0, 8) : [];
  }, [inv, q, picked]);

  const reset = () => { setPicked(null); setQ(""); setPacks(""); setUnits(""); setEditing(null); };
  const save = () => {
    const p = Math.max(0, parseInt(packs) || 0), u = Math.max(0, parseInt(units) || 0);
    if (!picked) return toast("Elige un producto.", "err");
    if (p <= 0 && u <= 0) return toast("Ingresa embalajes, unidades sueltas o ambos.", "err");
    if (p > 0 && picked.pcs <= 0) return toast("Este producto no tiene PCS por embalaje: usa solo unidades.", "err");
    const line = { id: editing || Date.now() + Math.random(), origin, originLabel: label(origin), code: picked.code, product: picked.product, pcs: picked.pcs, packs: p, looseUnits: u, total: p * picked.pcs + u };
    setLines((ls) => (editing ? ls.map((l) => (l.id === editing ? line : l)) : [...ls, line]));
    toast(editing ? "Línea actualizada." : "Línea agregada."); reset(); qRef.current?.focus();
  };
  const edit = (l) => {
    setEditing(l.id); setOrigin(l.origin); setPicked({ code: l.code, product: l.product, pcs: l.pcs, stock: 0 }); setQ(l.product); setPacks(l.packs || ""); setUnits(l.looseUnits || "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const groups = useMemo(() => {
    const m = new Map();
    lines.forEach((l) => { if (!m.has(l.origin)) m.set(l.origin, []); m.get(l.origin).push(l); });
    return [...m.entries()];
  }, [lines]);
  const totals = lines.reduce((a, l) => ({ p: a.p + l.packs, u: a.u + l.looseUnits, t: a.t + l.total }), { p: 0, u: 0, t: 0 });

  const exportXlsx = async () => {
    if (!lines.length) return toast("Agrega al menos una fila.", "err");
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      const sheets = groups.map(([o, ls]) => {
        const title = `INGRESO ${sheetOf(dest)} DE ${sheetOf(o)} ${fmtDate(date)}`;
        const rows = [[title], [], ["CODIGO", "PRODUCTO", "EMB", "UNID", "PCS", "TOTAL PCS"],
          ...ls.map((l) => [l.code, l.product, l.packs, l.looseUnits, l.pcs || "", l.total]),
          ["TOTAL", "", ls.reduce((a, l) => a + l.packs, 0), ls.reduce((a, l) => a + l.looseUnits, 0), "", ls.reduce((a, l) => a + l.total, 0)]];
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }, { s: { r: rows.length - 1, c: 0 }, e: { r: rows.length - 1, c: 1 } }];
        ws["!cols"] = [{ wch: 16 }, { wch: 52 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 14 }];
        ws["!autofilter"] = { ref: `A3:F${Math.max(3, rows.length - 1)}` };
        const sheetName = `${label(o)} a ${label(dest)}`.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
        return { sheetName, title, originValue: o, originLabel: label(o), destinationValue: dest, destinationLabel: label(dest), lines: ls.map((l) => ({ ...l, originValue: o })) };
      });
      const data = XLSX.write(wb, { type: "array", bookType: "xlsx" });
      const fileName = `salida-${dest.toLowerCase()}-${date}.xlsx`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      const origins = groups.map(([o]) => o);
      await call("history:save-export", {
        movementDate: date, title: `INGRESO ${sheetOf(dest)} DE ${origins.map(sheetOf).join(" + ")} ${fmtDate(date)}`,
        destinationValue: dest, destinationLabel: label(dest), originValue: origins[0], originLabel: label(origins[0]),
        secondaryOriginValue: origins[1] || null, secondaryOriginLabel: origins[1] ? label(origins[1]) : null,
        isMixed: origins.length > 1, fileName, filePath: "", sheets,
      });
      toast(`Excel descargado y guardado en Historial (${sheets.length} hoja${sheets.length === 1 ? "" : "s"}).`);
    } catch (e) { toast(e.message, "err"); }
  };

  return (
    <>
      <PageHead title="Logística" subtitle="Arma salidas entre bodegas y locales y exporta la planilla por origen.">
        <button className="btn btn--ghost" onClick={() => { if (lines.length && confirm("¿Vaciar el movimiento actual?")) setLines([]); }}><Icon n="trash" size={18} />Vaciar</button>
        <button className="btn" onClick={exportXlsx}><Icon n="download" size={18} />Descargar Excel</button>
      </PageHead>

      <div className="grid g-main">
        <div className="grid" style={{ gap: 18, alignContent: "start" }}>
          <Card title="Encabezado del movimiento">
            <div className="row">
              <label className="field grow">Destino<select value={dest} onChange={(e) => setDest(e.target.value)} style={{ color: LOC_COLORS[dest] }}>{locs.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></label>
              <label className="field grow">Fecha<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            </div>
          </Card>

          <Card title={editing ? "Editando línea" : "Agregar producto"} subtitle="Busca por código o nombre en el inventario del origen">
            <div className="grid" style={{ gap: 12 }}>
              <div className="row">
                <label className="field" style={{ minWidth: 160 }}>Origen<select value={origin} onChange={(e) => setOrigin(e.target.value)} disabled={!!editing}>{locs.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></label>
                <label className="field grow">Producto ({fmtNum(inv.length)} disponibles)<input ref={qRef} value={q} placeholder="Código o nombre…" onChange={(e) => { setPicked(null); setQ(e.target.value); }} /></label>
              </div>
              {found.length > 0 && <div className="list" style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 4 }}>{found.map((i) => (
                <div className="list__item click" key={i.code} onClick={() => { setPicked(i); setQ(i.product); }}><div className="grow"><b>{i.product}</b><small>{i.code} · stock {fmtNum(i.stock)} · PCS {i.pcs || "—"}</small></div></div>))}</div>}
              {inv.length === 0 && <p className="muted">Este origen no tiene inventario. <button className="btn btn--ghost btn--sm" onClick={() => go("orders")}>Cargar en Pedidos</button></p>}
              <div className="row">
                <label className="field grow">Embalajes<input type="number" min="0" value={packs} onChange={(e) => setPacks(e.target.value)} /></label>
                <label className="field grow">Unidades sueltas<input type="number" min="0" value={units} onChange={(e) => setUnits(e.target.value)} /></label>
              </div>
              <div className="row"><button className="btn" onClick={save}><Icon n={editing ? "check" : "plus"} size={18} />{editing ? "Guardar cambios" : "Agregar a la tabla"}</button>{editing && <button className="btn btn--ghost" onClick={reset}>Cancelar</button>}</div>
            </div>
          </Card>
        </div>

        <Card title="Resumen">
          <div className="grid g2" style={{ gap: 12 }}>
            <div className="stat" style={{ "--c": "var(--brand)" }}><b>{lines.length}</b><span>Líneas</span></div>
            <div className="stat" style={{ "--c": "var(--info)" }}><b>{fmtNum(totals.p)}</b><span>Embalajes</span></div>
            <div className="stat" style={{ "--c": "var(--warn)" }}><b>{fmtNum(totals.u)}</b><span>Sueltas</span></div>
            <div className="stat" style={{ "--c": "var(--good)" }}><b>{fmtNum(totals.t)}</b><span>Unidades</span></div>
          </div>
          <p className="muted" style={{ marginTop: 12 }}>Se generará una hoja por cada origen ({groups.length || 0}).</p>
        </Card>
      </div>

      <div className="grid" style={{ gap: 18, marginTop: 18 }}>
        {groups.length === 0 && <Card title="Movimiento"><Empty icon="truck" text="Agrega productos para armar la salida." /></Card>}
        {groups.map(([o, ls]) => (
          <Card key={o} title={`INGRESO ${sheetOf(dest)} DE ${sheetOf(o)} ${fmtDate(date)}`} subtitle={`${ls.length} líneas · ${fmtNum(ls.reduce((a, l) => a + l.total, 0))} unidades`}>
            <div className="table-wrap"><table>
              <thead><tr><th>Código</th><th>Producto</th><th>Emb</th><th>Unid</th><th>PCS</th><th>Total</th><th /></tr></thead>
              <tbody>{ls.map((l) => (
                <tr key={l.id}><td>{l.code}</td><td style={{ minWidth: 220 }}>{l.product}</td><td>{l.packs}</td><td>{l.looseUnits}</td><td>{l.pcs || "—"}</td><td><b>{fmtNum(l.total)}</b></td>
                  <td style={{ whiteSpace: "nowrap" }}><button className="icon-btn" style={{ width: 34, height: 34, display: "inline-grid", marginRight: 6 }} onClick={() => edit(l)} aria-label="Editar"><Icon n="edit" size={16} /></button>
                    <button className="icon-btn" style={{ width: 34, height: 34, display: "inline-grid" }} onClick={() => setLines(lines.filter((x) => x.id !== l.id))} aria-label="Quitar"><Icon n="trash" size={16} /></button></td></tr>))}</tbody>
            </table></div>
          </Card>
        ))}
      </div>
    </>
  );
}
