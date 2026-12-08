import { useEffect, useMemo, useRef, useState } from "react";
import { call } from "./api.js";
import { readInventoryFile } from "./inventory.js";
import { CalendarGrid } from "./Calendar.jsx";
import { Badge, Card, Empty, Icon, Modal, PageHead, useToast } from "./ui.jsx";
import { LOC_COLORS, ORDER_STATUS, STATUS, fmtDateTime, fmtNum, fmtMoney } from "./util.js";

const statusColor = (k) => (k === "pending" ? "var(--warn)" : k === "reviewed" ? "var(--info)" : "var(--good)");

export default function Orders({ session }) {
  const toast = useToast();
  const [tab, setTab] = useState("generate");
  const [locations, setLocations] = useState([]);
  const [loc, setLoc] = useState("");
  const [inv, setInv] = useState(null);
  const [orders, setOrders] = useState([]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sel, setSel] = useState(null);
  const [packs, setPacks] = useState("");
  const [units, setUnits] = useState("");
  const [draft, setDraft] = useState([]);
  const [note, setNote] = useState("");
  const [thr, setThr] = useState({ low: "", medium: "" });
  const [openOrder, setOpenOrder] = useState(null);
  const [orderFilter, setOrderFilter] = useState("all");
  const [calMonth, setCalMonth] = useState(new Date().toLocaleDateString("sv-SE").slice(0, 7));
  const [calDay, setCalDay] = useState("");
  const [limit, setLimit] = useState(120);
  const fileRef = useRef();

  useEffect(() => {
    call("app:get-catalog").then((c) => {
      const allowed = session.isSuperuser ? c.locations : c.locations.filter((l) => session.locationAccess.includes(l.value));
      setLocations(allowed);
      const want = new URLSearchParams(location.hash.split("?")[1] || "").get("loc");
      setLoc((allowed.find((l) => l.value === want) || allowed[0])?.value || "");
    });
  }, [session]);

  const reload = () => {
    if (!loc) return;
    call("orders:get-inventory", { locationValue: loc }).then(setInv).catch((e) => toast(e.message, "err"));
    call("orders:list", { locationValue: loc }).then((r) => setOrders(r.items || [])).catch(() => {});
  };
  useEffect(() => { setDraft([]); setSel(null); setLimit(120); reload(); }, [loc]);
  useEffect(() => { if (sel) setThr({ low: sel.lowThresholdUnits, medium: sel.mediumThresholdUnits }); }, [sel?.code]);

  const label = (v) => locations.find((l) => l.value === v)?.label || v;
  const items = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (inv?.items || []).filter((i) => (filter === "all" || i.stockStatus === filter) && (!t || i.product.toLowerCase().includes(t) || i.code.toLowerCase().includes(t)));
  }, [inv, q, filter]);

  const upload = async (e) => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    try {
      toast("Procesando inventario…");
      const payload = await call("orders:save-inventory", { locationValue: loc, fileName: file.name, items: await readInventoryFile(file) });
      setInv(payload); toast(`Inventario de ${label(loc)} cargado: ${fmtNum(payload.totalItems)} productos.`);
    } catch (err) { toast(err.message, "err"); }
  };

  const addLine = () => {
    const p = Math.max(0, parseInt(packs) || 0), u = Math.max(0, parseInt(units) || 0);
    if (!sel) return toast("Elige un producto de la tabla.", "err");
    if (p <= 0 && u <= 0) return toast("Ingresa embalajes, unidades o ambos.", "err");
    if (p > 0 && !sel.pcs) return toast("Este producto no tiene PCS por embalaje: usa solo unidades.", "err");
    const line = { code: sel.code, product: sel.product, pcs: sel.pcs, currentStock: sel.stock, requestedPacks: p, requestedUnits: u, total: p * sel.pcs + u };
    setDraft((d) => [...d.filter((x) => x.code !== sel.code), line]);
    setPacks(""); setUnits(""); toast("Línea agregada al pedido.");
  };
  const send = async () => {
    try {
      await call("orders:create-order", { locationValue: loc, note, lines: draft });
      setDraft([]); setNote(""); reload(); toast("Pedido enviado ✔"); setTab("review");
    } catch (e) { toast(e.message, "err"); }
  };
  const saveThr = async () => {
    try {
      const r = await call("orders:update-threshold", { locationValue: loc, code: sel.code, lowStockUnits: Number(thr.low), mediumStockUnits: Number(thr.medium) });
      setInv(r); setSel(r.items.find((i) => i.code === sel.code) || null); toast("Alerta actualizada.");
    } catch (e) { toast(e.message, "err"); }
  };
  const toggleOrder = async (o) => {
    if (openOrder?.id === o.id) return setOpenOrder(null);
    try { setOpenOrder(await call("orders:get", { orderId: o.id })); } catch (e) { toast(e.message, "err"); }
  };
  const setStatus = async (o, statusKey) => {
    try { await call("orders:update-status", { orderId: o.id, statusKey }); reload(); if (openOrder?.id === o.id) setOpenOrder(await call("orders:get", { orderId: o.id })); toast("Estado actualizado."); } catch (e) { toast(e.message, "err"); }
  };

  const dayOf = (o) => String(o.createdAt || "").slice(0, 10);
  const shownOrders = orders.filter((o) => (orderFilter === "all" || o.statusKey === orderFilter) && (!calDay || dayOf(o) === calDay));
  const orderMarkers = orders.reduce((m, o) => ((m[dayOf(o)] ||= []).push(statusColor(o.statusKey)), m), {});
  const draftUnits = draft.reduce((a, l) => a + l.total, 0);

  return (
    <>
      <PageHead title="Pedidos" subtitle="Stock por local, alertas configurables y pedidos hacia bodega.">
        <select value={loc} onChange={(e) => setLoc(e.target.value)} style={{ fontWeight: 700, color: LOC_COLORS[loc] }}>{locations.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select>
        <div className="tabs">
          <button className={`tab ${tab === "generate" ? "on" : ""}`} onClick={() => setTab("generate")}>Generar pedido</button>
          <button className={`tab ${tab === "review" ? "on" : ""}`} onClick={() => setTab("review")}>Revisar pedidos {orders.filter((o) => o.statusKey === "pending").length > 0 && <span className="pill">{orders.filter((o) => o.statusKey === "pending").length}</span>}</button>
        </div>
      </PageHead>

      {tab === "generate" && (
        <div className="grid" style={{ gap: 18 }}>
          <Card title={`Inventario de ${label(loc)}`} subtitle={inv?.fileName ? `${inv.fileName} · ${fmtDateTime(inv.uploadedAt)} · ${inv.uploadedBy || ""}` : "Aún no hay inventario cargado para este local."}
            actions={<><input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={upload} /><button className="btn" onClick={() => fileRef.current.click()}><Icon n="upload" size={18} />Cargar Excel de eleventa</button></>}>
            {inv && (
              <div className="chip-row">
                {[["all", "Todos", inv.totalItems, "var(--brand)"], ["low", "Stock bajo", inv.summary.low, "var(--bad)"], ["medium", "Stock medio", inv.summary.medium, "var(--warn)"], ["high", "Stock alto", inv.summary.high, "var(--good)"]].map(([k, t, n, c]) => (
                  <button key={k} className={`stat ${filter === k ? "on" : ""}`} style={{ "--c": c }} onClick={() => setFilter(k)}><b>{fmtNum(n)}</b><span>{t}</span></button>
                ))}
              </div>
            )}
          </Card>

          <div className="grid g-main">
            <Card title="Productos del local" actions={<div className="row"><div style={{ position: "relative" }}><input placeholder="Buscar código o producto…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(120); }} style={{ paddingLeft: 36, minWidth: 230 }} /><span style={{ position: "absolute", left: 11, top: 11, color: "var(--muted)" }}><Icon n="search" size={18} /></span></div></div>}>
              {items.length === 0 ? <Empty text={inv?.totalItems ? "Sin resultados para ese filtro." : "Carga el Excel de eleventa para ver productos."} /> : (
                <>
                  <div className="table-wrap"><table>
                    <thead><tr><th>Producto</th><th>PCS</th><th>Stock</th><th>Mín / Máx</th><th>Estado</th><th className="hide-lg">Costo</th><th className="hide-lg">Venta</th></tr></thead>
                    <tbody>{items.slice(0, limit).map((i) => (
                      <tr key={i.code} className={sel?.code === i.code ? "sel" : ""} onClick={() => setSel(i)} style={{ cursor: "pointer" }}>
                        <td style={{ minWidth: 200 }}><b style={{ fontWeight: 600 }}>{i.product}</b><div className="muted" style={{ fontSize: 12 }}>{i.code}</div></td><td>{i.pcs || "—"}</td><td><b>{fmtNum(i.stock)}</b></td>
                        <td style={{ whiteSpace: "nowrap" }}>{fmtNum(i.minStock || i.lowThresholdUnits)} / {i.maxStock ? fmtNum(i.maxStock) : fmtNum(i.mediumThresholdUnits)}</td>
                        <td><Badge color={STATUS[i.stockStatus].color}>{STATUS[i.stockStatus].label}</Badge></td>
                        <td className="hide-lg">{i.cost ? fmtMoney(i.cost) : "—"}</td><td className="hide-lg">{i.sale ? fmtMoney(i.sale) : "—"}</td>
                      </tr>))}</tbody>
                  </table></div>
                  {items.length > limit && <div className="row" style={{ justifyContent: "center", marginTop: 12 }}><button className="btn btn--ghost btn--sm" onClick={() => setLimit(limit + 200)}>Mostrar más ({fmtNum(items.length - limit)} restantes)</button></div>}
                </>
              )}
            </Card>

            <div className="grid" style={{ gap: 18, alignContent: "start" }}>
              <Card title="Armar pedido" subtitle={sel ? undefined : "Elige un producto de la tabla"}>
                {sel ? (
                  <div className="grid" style={{ gap: 12 }}>
                    <div><b>{sel.product}</b><div className="muted">{sel.code} · stock {fmtNum(sel.stock)} · embalaje {sel.pcs || "—"}</div></div>
                    <div className="row">
                      {sel.pcs > 0 && <label className="field grow">Embalajes<input type="number" min="0" value={packs} onChange={(e) => setPacks(e.target.value)} /></label>}
                      <label className="field grow">Unidades sueltas<input type="number" min="0" value={units} onChange={(e) => setUnits(e.target.value)} /></label>
                    </div>
                    <button className="btn" onClick={addLine}><Icon n="plus" size={18} />Agregar al pedido</button>
                    <hr style={{ border: 0, borderTop: "1px solid var(--line)", width: "100%" }} />
                    <b>Alerta de este producto</b>
                    <div className="row">
                      <label className="field grow">Stock bajo ≤<input type="number" min="0" value={thr.low} onChange={(e) => setThr({ ...thr, low: e.target.value })} /></label>
                      <label className="field grow">Stock medio ≤<input type="number" min="0" value={thr.medium} onChange={(e) => setThr({ ...thr, medium: e.target.value })} /></label>
                    </div>
                    <button className="btn btn--ghost btn--sm" onClick={saveThr}>Guardar alerta</button>
                  </div>
                ) : <Empty icon="orders" text="Toca una fila de la tabla." />}
              </Card>

              <Card title={`Pedido en curso (${draft.length})`} subtitle={draft.length ? `${fmtNum(draftUnits)} unidades en total` : undefined}>
                {draft.length === 0 ? <Empty icon="box" text="Aún no hay líneas." /> : (
                  <div className="grid" style={{ gap: 10 }}>
                    <div className="list">{draft.map((l) => (
                      <div className="list__item" key={l.code}>
                        <div className="grow"><b>{l.product}</b><small>{l.requestedPacks} emb × {l.pcs || "—"} + {l.requestedUnits} = <b>{fmtNum(l.total)}</b></small></div>
                        <button className="icon-btn" style={{ width: 34, height: 34 }} onClick={() => setDraft(draft.filter((x) => x.code !== l.code))} aria-label="Quitar"><Icon n="trash" size={16} /></button>
                      </div>))}</div>
                    <label className="field">Nota<textarea rows="2" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Observaciones para la bodega" /></label>
                    <button className="btn" onClick={send}>Enviar pedido a {label(loc)}</button>
                  </div>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}

      {tab === "review" && (
        <div className="grid g-main" style={{ alignItems: "start" }}>
        <Card title={`Pedidos de ${label(loc)}`} subtitle={calDay ? `Día ${calDay}` : "Todos los días"} actions={<><select value={orderFilter} onChange={(e) => setOrderFilter(e.target.value)}><option value="all">Todos</option>{Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>{calDay && <button className="btn btn--ghost btn--sm" onClick={() => setCalDay("")}>Quitar día</button>}</>}>
          {shownOrders.length === 0 ? <Empty icon="orders" text="No hay pedidos para mostrar." /> : (
            <div className="list">{shownOrders.map((o) => (
              <div key={o.id}>
                <div className="list__item click" onClick={() => toggleOrder(o)}>
                  <span className="ico" style={{ "--c": statusColor(o.statusKey) }}><Icon n="orders" size={18} /></span>
                  <div className="grow"><b>Pedido #{o.id}</b><small>{o.createdByDisplayName} · {o.lineCount} líneas · {fmtNum(o.totalRequestedUnits)} unid. · {fmtDateTime(o.createdAt)}</small></div>
                  <Badge color={statusColor(o.statusKey)}>{ORDER_STATUS[o.statusKey] || o.statusLabel}</Badge>
                </div>
                {openOrder?.id === o.id && (
                  <div style={{ padding: "6px 6px 16px" }}>
                    {openOrder.note && <p className="muted" style={{ marginBottom: 8 }}>Nota: {openOrder.note}</p>}
                    <div className="table-wrap"><table><thead><tr><th>Código</th><th>Producto</th><th>Emb</th><th>Unid</th><th>Total</th><th>Estado stock</th></tr></thead>
                      <tbody>{openOrder.lines.map((l) => <tr key={l.id}><td>{l.code}</td><td>{l.product}</td><td>{l.requestedPacks}</td><td>{l.requestedUnits}</td><td><b>{fmtNum(l.totalRequestedUnits)}</b></td><td><Badge color={STATUS[l.thresholdStatus]?.color}>{STATUS[l.thresholdStatus]?.label}</Badge></td></tr>)}</tbody></table></div>
                    {session.isSuperuser && (
                      <div className="row" style={{ marginTop: 10 }}>
                        {o.statusKey !== "pending" && <button className="btn btn--ghost btn--sm" onClick={() => setStatus(o, "pending")}>Volver a pendiente</button>}
                        {o.statusKey !== "reviewed" && <button className="btn btn--sm" onClick={() => setStatus(o, "reviewed")}>Marcar en revisión</button>}
                        {o.statusKey !== "completed" && <button className="btn btn--sm" style={{ background: "var(--good)" }} onClick={() => setStatus(o, "completed")}>Marcar completado</button>}
                      </div>
                    )}
                  </div>
                )}
              </div>))}</div>
          )}
        </Card>
        <Card title="Calendario de pedidos" subtitle="Toca un día para filtrar"><CalendarGrid month={calMonth} onMonth={setCalMonth} markers={orderMarkers} selected={calDay} onSelect={setCalDay} heat />
          <div className="legend" style={{ marginTop: 12 }}><span><i style={{ background: "var(--warn)" }} />Pendiente</span><span><i style={{ background: "var(--info)" }} />En revisión</span><span><i style={{ background: "var(--good)" }} />Completado</span></div></Card>
        </div>
      )}
    </>
  );
}
