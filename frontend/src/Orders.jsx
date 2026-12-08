import { useEffect, useMemo, useState } from "react";
import { call } from "./api.js";
import { readInventoryFile } from "./inventory.js";

const COLORS = { low: "#e5484d", medium: "#f5a524", high: "#30a46c" };

export default function Orders({ session }) {
  const [locations, setLocations] = useState([]);
  const [loc, setLoc] = useState("");
  const [inv, setInv] = useState(null);
  const [orders, setOrders] = useState([]);
  const [q, setQ] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [draft, setDraft] = useState({});
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    call("app:get-catalog").then((c) => {
      const allowed = session.isSuperuser ? c.locations : c.locations.filter((l) => session.locationAccess.includes(l.value));
      setLocations(allowed);
      if (allowed[0]) setLoc(allowed[0].value);
    });
  }, [session]);

  const reload = () => {
    if (!loc) return;
    call("orders:get-inventory", { locationValue: loc }).then(setInv).catch((e) => setMsg(e.message));
    call("orders:list", { locationValue: loc }).then((r) => setOrders(r.items || [])).catch(() => {});
  };
  useEffect(() => { setDraft({}); reload(); }, [loc]);

  const items = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (inv?.items || []).filter((i) => (!onlyLow || i.stockStatus === "low") && (!t || i.product.toLowerCase().includes(t) || i.code.toLowerCase().includes(t))).slice(0, 200);
  }, [inv, q, onlyLow]);

  const upload = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      setMsg("Procesando inventario…");
      const payload = await call("orders:save-inventory", { locationValue: loc, fileName: file.name, items: await readInventoryFile(file) });
      setInv(payload); setMsg(`Inventario cargado para ${locations.find((l) => l.value === loc)?.label}: ${payload.totalItems} productos.`);
    } catch (err) { setMsg(err.message); }
  };

  const lines = Object.values(draft).filter((l) => l.requestedPacks > 0 || l.requestedUnits > 0);
  const setLine = (item, field, value) => setDraft((d) => ({
    ...d,
    [item.code]: { code: item.code, product: item.product, pcs: item.pcs, currentStock: item.stock, requestedPacks: 0, requestedUnits: 0, ...d[item.code], [field]: Math.max(0, Number(value) || 0) },
  }));

  const send = async () => {
    try {
      await call("orders:create-order", { locationValue: loc, note, lines });
      setDraft({}); setNote(""); setMsg("Pedido enviado ✔"); reload();
    } catch (e) { setMsg(e.message); }
  };

  return (
    <main>
      <div className="row">
        <select value={loc} onChange={(e) => setLoc(e.target.value)}>
          {locations.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
        <input placeholder="Buscar producto o código" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="button ghost" style={{ cursor: "pointer" }}>📂 Cargar Excel de eleventa<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={upload} /></label>
        <label><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Solo stock bajo</label>
      </div>
      {msg && <p className="toast" onClick={() => setMsg("")}>{msg}</p>}
      {inv && (
        <p className="muted">
          {inv.totalItems} productos · <span style={{ color: COLORS.low }}>{inv.summary.low} bajo</span> · <span style={{ color: COLORS.medium }}>{inv.summary.medium} medio</span> · {inv.fileName ? `${inv.fileName}, ${inv.uploadedAt}` : "sin inventario cargado"}
        </p>
      )}
      <div className="table">
        {items.map((i) => (
          <div className="item" key={i.code}>
            <span className="dot" style={{ background: COLORS[i.stockStatus] }} />
            <div className="grow"><b>{i.product}</b><small>{i.code} · stock {i.stock} · embalaje {i.pcs || "—"}{i.minStock ? ` · mín ${i.minStock} / máx ${i.maxStock}` : ""}</small></div>
            {i.pcs > 0 && <input type="number" min="0" title="Cajas" placeholder="cajas" value={draft[i.code]?.requestedPacks || ""} onChange={(e) => setLine(i, "requestedPacks", e.target.value)} />}
            <input type="number" min="0" title="Unidades" placeholder="unid." value={draft[i.code]?.requestedUnits || ""} onChange={(e) => setLine(i, "requestedUnits", e.target.value)} />
          </div>
        ))}
      </div>
      {lines.length > 0 && (
        <section className="card sticky">
          <b>{lines.length} línea(s) en el pedido</b>
          <input placeholder="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button onClick={send}>Enviar pedido</button>
        </section>
      )}
      <h2>Pedidos de {locations.find((l) => l.value === loc)?.label}</h2>
      {orders.length === 0 && <p className="muted">Sin pedidos.</p>}
      {orders.map((o) => (
        <div className="item" key={o.id}>
          <div className="grow"><b>#{o.id} · {o.statusLabel}</b><small>{o.createdByDisplayName} · {o.lineCount} líneas · {o.totalRequestedUnits} unid. · {o.createdAt}</small></div>
          {session.isSuperuser && o.statusKey !== "completed" && (
            <button className="ghost" onClick={() => call("orders:update-status", { orderId: o.id, id: o.id, statusKey: o.statusKey === "pending" ? "reviewed" : "completed" }).then(reload).catch((e) => setMsg(e.message))}>
              {o.statusKey === "pending" ? "Marcar revisado" : "Completar"}
            </button>
          )}
        </div>
      ))}
    </main>
  );
}
