import { useEffect, useMemo, useState } from "react";
import { call } from "./api.js";
import { Badge, Card, CountUp, Empty, Icon, PageHead } from "./ui.jsx";
import { LOC_COLORS, ORDER_STATUS, STATUS, fmtDateTime, fmtNum, monthKey, ago } from "./util.js";

// Pantalla de inicio: KPIs y resumen de todos los locales a los que el usuario tiene acceso.
export default function Dashboard({ session, go }) {
  const [data, setData] = useState(null);
  const has = (m) => session.isSuperuser || session.moduleAccess.includes(m);

  useEffect(() => {
    (async () => {
      const cat = await call("app:get-catalog");
      const locs = (session.isSuperuser ? cat.locations : cat.locations.filter((l) => session.locationAccess.includes(l.value)));
      const inv = has("orders")
        ? (await Promise.allSettled(locs.map((l) => call("orders:get-inventory", { locationValue: l.value })))).map((r, i) => (r.status === "fulfilled" ? { loc: locs[i], ...r.value } : null)).filter(Boolean)
        : [];
      const orders = has("orders") ? await call("orders:list", {}).then((r) => r.items).catch(() => []) : [];
      const hist = has("history") ? await call("history:list-month", { month: monthKey() }).catch(() => ({ items: [] })) : { items: [] };
      setData({ locs, inv, orders, moves: hist.items.filter((i) => i.entryType === "movement") });
    })();
  }, []);

  const k = useMemo(() => {
    if (!data) return null;
    const sum = (f) => data.inv.reduce((a, i) => a + f(i), 0);
    const critical = data.inv.flatMap((i) => i.items.filter((p) => p.stockStatus === "low").map((p) => ({ ...p, locLabel: i.loc.label, locValue: i.loc.value })))
      .sort((a, b) => a.stock / (a.lowThresholdUnits || 1) - b.stock / (b.lowThresholdUnits || 1)).slice(0, 7);
    return {
      total: sum((i) => i.totalItems), low: sum((i) => i.summary.low), medium: sum((i) => i.summary.medium), high: sum((i) => i.summary.high),
      pending: data.orders.filter((o) => o.statusKey === "pending").length,
      moves: data.moves.length, units: data.moves.reduce((a, m) => a + m.totalUnits, 0), critical,
    };
  }, [data]);

  const hello = new Date().getHours() < 12 ? "Buenos días" : new Date().getHours() < 20 ? "Buenas tardes" : "Buenas noches";
  if (!data) return <div className="grid g4 stagger">{[1, 2, 3, 4].map((i) => <div key={i} className="skeleton" />)}</div>;

  return (
    <>
      <PageHead title={`${hello}, ${session.firstName || session.displayName} 👋`} subtitle="Este es el resumen de tu operación hoy.">
        {has("orders") && <button className="btn" onClick={() => go("orders")}><Icon n="plus" size={18} />Nuevo pedido</button>}
        {has("dashboard") && <button className="btn btn--ghost" onClick={() => go("dashboard")}><Icon n="truck" size={18} />Armar salida</button>}
      </PageHead>

      <div className="grid g4 stagger" style={{ marginBottom: 18 }}>
        <div className="kpi kpi--1"><Icon n="box" size={26} /><div className="kpi__l">Productos en inventario</div><div className="kpi__v"><CountUp value={k.total} /></div><div className="kpi__s">{data.inv.length} locales con datos</div></div>
        <div className="kpi kpi--2" onClick={() => go("orders")} style={{ cursor: "pointer" }}><Icon n="alert" size={26} /><div className="kpi__l">Con stock bajo</div><div className="kpi__v"><CountUp value={k.low} /></div><div className="kpi__s">{k.total ? Math.round((k.low / k.total) * 100) : 0}% del inventario</div></div>
        <div className="kpi kpi--3" onClick={() => go("orders")} style={{ cursor: "pointer" }}><Icon n="orders" size={26} /><div className="kpi__l">Pedidos pendientes</div><div className="kpi__v"><CountUp value={k.pending} /></div><div className="kpi__s">{data.orders.length} pedidos en total</div></div>
        <div className="kpi kpi--4" onClick={() => go("history")} style={{ cursor: "pointer" }}><Icon n="truck" size={26} /><div className="kpi__l">Salidas del mes</div><div className="kpi__v"><CountUp value={k.moves} /></div><div className="kpi__s">{fmtNum(k.units)} unidades movidas</div></div>
      </div>

      <div className="grid g-main" style={{ marginBottom: 18 }}>
        <Card title="Salud del stock por local" subtitle="Bajo, medio y alto sobre el total de productos">
          {data.inv.length === 0 ? <Empty text="Aún no hay inventarios cargados. Sube el Excel de eleventa en Pedidos." /> : (
            <div className="grid" style={{ gap: 16 }}>
              {data.inv.map((i) => {
                const t = i.totalItems || 1;
                return (
                  <div key={i.loc.value}>
                    <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                      <b style={{ color: LOC_COLORS[i.loc.value] }}>{i.loc.label}</b>
                      <span className="muted">{fmtNum(i.totalItems)} productos · <b style={{ color: "var(--bad)" }}>{fmtNum(i.summary.low)}</b> bajos · actualizado {ago(i.uploadedAt) || "—"}</span>
                    </div>
                    <div className="bar"><i style={{ width: `${(i.summary.low / t) * 100}%`, background: "var(--bad)" }} /><i style={{ width: `${(i.summary.medium / t) * 100}%`, background: "var(--warn)" }} /><i style={{ width: `${(i.summary.high / t) * 100}%`, background: "var(--good)" }} /></div>
                  </div>
                );
              })}
              <div className="legend">{Object.values(STATUS).map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}</div>
            </div>
          )}
        </Card>
        <Card title="Productos críticos" subtitle="Los más cerca de quedar sin stock" actions={<button className="btn btn--ghost btn--sm" onClick={() => go("orders")}>Ver todo</button>}>
          {k.critical.length === 0 ? <Empty icon="check" text="Sin alertas de stock bajo." /> : (
            <div className="list">{k.critical.map((p) => (
              <div className="list__item click" key={p.locValue + p.code} onClick={() => go("orders")}>
                <span className="ico" style={{ "--c": "var(--bad)" }}><Icon n="alert" size={18} /></span>
                <div className="grow"><b>{p.product}</b><small>{p.locLabel} · stock {fmtNum(p.stock)} / mín {fmtNum(p.lowThresholdUnits)}</small></div>
              </div>))}</div>
          )}
        </Card>
      </div>

      <div className="grid g2">
        <Card title="Pedidos recientes" actions={<button className="btn btn--ghost btn--sm" onClick={() => go("orders")}>Ir a pedidos</button>}>
          {data.orders.length === 0 ? <Empty icon="orders" text="Sin pedidos todavía." /> : (
            <div className="list">{data.orders.slice(0, 6).map((o) => (
              <div className="list__item click" key={o.id} onClick={() => go("orders")}>
                <span className="ico" style={{ "--c": LOC_COLORS[o.locationValue] || "var(--brand)" }}><Icon n="orders" size={18} /></span>
                <div className="grow"><b>#{o.id} · {o.locationLabel}</b><small>{o.createdByDisplayName} · {o.lineCount} líneas · {fmtNum(o.totalRequestedUnits)} unid. · {fmtDateTime(o.createdAt)}</small></div>
                <Badge color={o.statusKey === "pending" ? "var(--warn)" : o.statusKey === "reviewed" ? "var(--info)" : "var(--good)"}>{ORDER_STATUS[o.statusKey] || o.statusLabel}</Badge>
              </div>))}</div>
          )}
        </Card>
        <Card title="Últimas salidas" actions={<button className="btn btn--ghost btn--sm" onClick={() => go("history")}>Ver historial</button>}>
          {data.moves.length === 0 ? <Empty icon="truck" text="Sin salidas este mes." /> : (
            <div className="list">{data.moves.slice(0, 6).map((m) => (
              <div className="list__item click" key={m.historyKey} onClick={() => go("history")}>
                <span className="ico" style={{ "--c": "var(--info)" }}><Icon n="truck" size={18} /></span>
                <div className="grow"><b>{m.title}</b><small>{m.userDisplayName} · {m.lineCount} líneas · {fmtNum(m.totalUnits)} unid.</small></div>
                <span className="muted">{m.movementDate}</span>
              </div>))}</div>
          )}
        </Card>
      </div>
    </>
  );
}
