import { useEffect, useMemo, useState } from "react";
import { call } from "./api.js";
import { AreaChart, BarChart, Donut, HBars, Sparkline } from "./charts.jsx";
import { PRESETS, RangePicker } from "./Calendar.jsx";
import { Badge, Card, CountUp, Empty, Icon } from "./ui.jsx";
import { LOC_COLORS, ORDER_STATUS, fmtDateTime, fmtNum, ago, todayISO } from "./util.js";

const delta = (cur, prev) => (prev ? Math.round(((cur - prev) / prev) * 100) : cur ? 100 : 0);

function Delta({ cur, prev, good = "up" }) {
  const d = delta(cur, prev);
  if (!prev && !cur) return <span className="delta delta--flat">sin datos previos</span>;
  const up = d >= 0, positive = good === "up" ? up : !up;
  return <span className={`delta ${d === 0 ? "delta--flat" : positive ? "delta--good" : "delta--bad"}`}>{up ? "▲" : "▼"} {Math.abs(d)}% <em>vs. período anterior</em></span>;
}

function Hero({ session, k, go, has }) {
  const h = new Date().getHours();
  const hello = h < 12 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
  return (
    <section className="hero">
      <svg className="hero__shapes" viewBox="0 0 600 220" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
        <circle className="float f1" cx="520" cy="60" r="70" fill="rgba(34,211,238,.22)" />
        <circle className="float f2" cx="430" cy="170" r="38" fill="rgba(20,184,166,.3)" />
        <rect className="float f3" x="330" y="40" width="64" height="64" rx="18" fill="rgba(255,255,255,.1)" transform="rotate(18 362 72)" />
        <path className="float f2" d="M560 150l28 48h-56z" fill="rgba(94,234,212,.28)" />
        <g className="truck" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M250 190h88v-46h-88zM338 160h34l22 20v10h-56M274 198a8 8 0 1 0 .1 0M372 198a8 8 0 1 0 .1 0" />
        </g>
        {[0, 1, 2, 3, 4].map((i) => <circle key={i} className="float f1" cx={470 + i * 16} cy={120 + (i % 2) * 14} r="2.5" fill="rgba(255,255,255,.5)" />)}
      </svg>
      <div className="hero__body">
        <p className="hero__kicker">{new Date().toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1>{hello}, {session.firstName || session.displayName} 👋</h1>
        <p className="hero__sub">
          {k.pending > 0 ? <>Tienes <b>{k.pending}</b> pedido{k.pending === 1 ? "" : "s"} pendiente{k.pending === 1 ? "" : "s"}</> : <>Sin pedidos pendientes</>}
          {k.low > 0 ? <> y <b>{fmtNum(k.low)}</b> productos con stock bajo.</> : <>. Todo el stock está en orden.</>}
        </p>
        <div className="row" style={{ marginTop: 16 }}>
          {has("orders") && <button className="btn btn--light" onClick={() => go("orders")}><Icon n="plus" size={18} />Nuevo pedido</button>}
          {has("dashboard") && <button className="btn btn--outline" onClick={() => go("dashboard")}><Icon n="truck" size={18} />Armar salida</button>}
        </div>
      </div>
    </section>
  );
}

function Skeleton() {
  return (
    <div className="grid" style={{ gap: 18 }}>
      <div className="skeleton" style={{ minHeight: 190 }} />
      <div className="grid g4">{[1, 2, 3, 4].map((i) => <div key={i} className="skeleton" style={{ minHeight: 130 }} />)}</div>
      <div className="grid g-main"><div className="skeleton" style={{ minHeight: 320 }} /><div className="skeleton" style={{ minHeight: 320 }} /></div>
    </div>
  );
}

export default function Dashboard({ session, go }) {
  const has = (m) => session.isSuperuser || session.moduleAccess.includes(m);
  const [cat, setCat] = useState(null);
  const [sel, setSel] = useState([]);
  const [range, setRange] = useState(PRESETS[1].get());
  const [inv, setInv] = useState(null);
  const [stats, setStats] = useState(null);
  const [orders, setOrders] = useState([]);
  const [moves, setMoves] = useState([]);

  useEffect(() => {
    call("app:get-catalog").then((c) => setCat(session.isSuperuser ? c.locations : c.locations.filter((l) => session.locationAccess.includes(l.value))));
    if (has("orders")) call("orders:list", {}).then((r) => setOrders(r.items)).catch(() => {});
    if (has("history")) call("history:list-month", { month: todayISO().slice(0, 7) }).then((r) => setMoves(r.items.filter((i) => i.entryType === "movement"))).catch(() => {});
  }, []);
  const locs = useMemo(() => (cat || []).filter((l) => !sel.length || sel.includes(l.value)), [cat, sel]);
  useEffect(() => {
    if (!cat) return;
    setStats(null);
    call("stats:get", { from: range.from, to: range.to, locations: sel }).then(setStats).catch(() => setStats({ days: [], stock: [], orders: [], moves: [], totals: {}, prev: {}, topMoved: [], topRequested: [], ordersByStatus: {}, ordersByLocation: [], movesByDestination: [] }));
  }, [cat, sel, range.from, range.to]);
  useEffect(() => {
    if (!cat || !has("orders")) { if (cat) setInv([]); return; }
    Promise.allSettled(locs.map((l) => call("orders:get-inventory", { locationValue: l.value }))).then((rs) => setInv(rs.map((r, i) => (r.status === "fulfilled" ? { loc: locs[i], ...r.value } : null)).filter(Boolean)));
  }, [cat, sel]);

  const k = useMemo(() => {
    if (!inv || !stats) return null;
    const sum = (f) => inv.reduce((a, i) => a + f(i), 0);
    const critical = inv.flatMap((i) => i.items.filter((p) => p.stockStatus === "low").map((p) => ({ ...p, locLabel: i.loc.label, locValue: i.loc.value })))
      .sort((a, b) => a.stock / (a.lowThresholdUnits || 1) - b.stock / (b.lowThresholdUnits || 1)).slice(0, 6);
    return {
      total: sum((i) => i.totalItems), low: sum((i) => i.summary.low), medium: sum((i) => i.summary.medium), high: sum((i) => i.summary.high), critical,
      pending: orders.filter((o) => o.statusKey === "pending" && (!sel.length || sel.includes(o.locationValue))).length,
    };
  }, [inv, stats, orders, sel]);

  const feed = useMemo(() => [
    ...orders.filter((o) => !sel.length || sel.includes(o.locationValue)).map((o) => ({ t: o.createdAt, icon: "orders", c: LOC_COLORS[o.locationValue], title: `Pedido #${o.id} · ${o.locationLabel}`, sub: `${o.createdByDisplayName} · ${o.lineCount} líneas · ${fmtNum(o.totalRequestedUnits)} unid.`, badge: <Badge color={o.statusKey === "pending" ? "var(--warn)" : o.statusKey === "reviewed" ? "var(--info)" : "var(--good)"}>{ORDER_STATUS[o.statusKey]}</Badge> })),
    ...moves.filter((m) => !sel.length || sel.includes(m.destinationValue)).map((m) => ({ t: m.createdAt, icon: "truck", c: "var(--brand)", title: m.title, sub: `${m.userDisplayName} · ${m.lineCount} líneas · ${fmtNum(m.totalUnits)} unid.`, badge: <Badge color="var(--brand)">Salida</Badge> })),
  ].sort((a, b) => String(b.t).localeCompare(String(a.t))).slice(0, 7), [orders, moves, sel]);

  if (!cat || !stats || !k) return <Skeleton />;
  const T = stats.totals, P = stats.prev;
  const lowSeries = stats.stock.map((d) => d.low);
  const kpis = [
    { cls: "kpi--1", icon: "alert", label: "Stock bajo hoy", v: k.low, spark: lowSeries.length > 1 ? lowSeries : stats.orders.map((o) => o.count), sub: <span className="delta delta--flat">{k.total ? Math.round((k.low / k.total) * 100) : 0}% de {fmtNum(k.total)} productos</span> },
    { cls: "kpi--2", icon: "orders", label: "Pedidos del período", v: T.orders || 0, spark: stats.orders.map((o) => o.count), sub: <Delta cur={T.orders || 0} prev={P.orders || 0} /> },
    { cls: "kpi--3", icon: "truck", label: "Salidas del período", v: T.moves || 0, spark: stats.moves.map((o) => o.count), sub: <Delta cur={T.moves || 0} prev={P.moves || 0} /> },
    { cls: "kpi--4", icon: "box", label: "Unidades movidas", v: T.movesUnits || 0, spark: stats.moves.map((o) => o.units), sub: <Delta cur={T.movesUnits || 0} prev={P.movesUnits || 0} /> },
  ];
  const activity = stats.days.map((d, i) => ({ date: d, orders: stats.orders[i].count, moves: stats.moves[i].count }));
  const statusSlices = [["pending", "var(--warn)"], ["reviewed", "var(--info)"], ["completed", "var(--good)"]].map(([key, color]) => ({ label: ORDER_STATUS[key], value: stats.ordersByStatus[key] || 0, color }));
  const lname = (v) => cat.find((l) => l.value === v)?.label || v;

  return (
    <div className="dash">
      <Hero session={session} k={k} go={go} has={has} />

      <div className="filters">
        <div className="chips">
          <button className={`chip ${!sel.length ? "on" : ""}`} onClick={() => setSel([])}>Todos los locales</button>
          {cat.map((l) => <button key={l.value} className={`chip ${sel.includes(l.value) ? "on" : ""}`} style={{ "--c": LOC_COLORS[l.value] }} onClick={() => setSel(sel.includes(l.value) ? sel.filter((x) => x !== l.value) : [...sel, l.value])}><i />{l.label}</button>)}
        </div>
        <RangePicker from={range.from} to={range.to} onChange={setRange} />
      </div>

      <div className="grid g4 stagger" style={{ margin: "18px 0" }}>
        {kpis.map((c) => (
          <div key={c.label} className={`kpi ${c.cls}`}>
            <Icon n={c.icon} size={22} />
            <div className="kpi__l">{c.label}</div>
            <div className="kpi__v"><CountUp value={c.v} /></div>
            <div className="kpi__foot"><div className="kpi__s">{c.sub}</div><Sparkline data={c.spark} /></div>
          </div>
        ))}
      </div>

      <div className="grid g-main" style={{ marginBottom: 18 }}>
        <Card title="Tendencia del stock" subtitle="Productos con stock bajo, medio y alto (una foto por cada carga de inventario)">
          {stats.stock.length === 0 ? <Empty text="Aún no hay historial. Se irá construyendo cada vez que cargues un inventario." /> : (
            <>
              <AreaChart rows={stats.stock} series={[{ key: "high", label: "Alto", color: "#10b981" }, { key: "medium", label: "Medio", color: "#f59e0b" }, { key: "low", label: "Bajo", color: "#f0566b" }]} />
              <div className="legend" style={{ marginTop: 8 }}><span><i style={{ background: "#f0566b" }} />Bajo</span><span><i style={{ background: "#f59e0b" }} />Medio</span><span><i style={{ background: "#10b981" }} />Alto</span></div>
            </>
          )}
        </Card>
        <Card title="Distribución actual" subtitle={sel.length ? `${locs.length} local(es)` : "Todos los locales"}>
          <div className="donut-wrap">
            <Donut size={178} center={fmtNum(k.total)} sub="productos" slices={[{ label: "Bajo", value: k.low, color: "#f0566b" }, { label: "Medio", value: k.medium, color: "#f59e0b" }, { label: "Alto", value: k.high, color: "#10b981" }]} />
            <div className="donut-legend">
              {[["Stock bajo", k.low, "#f0566b"], ["Stock medio", k.medium, "#f59e0b"], ["Stock alto", k.high, "#10b981"]].map(([t, v, c]) => <div key={t}><i style={{ background: c }} /><span>{t}</span><b>{fmtNum(v)}</b></div>)}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid g-main" style={{ marginBottom: 18 }}>
        <Card title="Actividad diaria" subtitle="Pedidos y salidas en el período">
          <BarChart rows={activity} series={[{ key: "orders", label: "Pedidos", color: "#0891b2" }, { key: "moves", label: "Salidas", color: "#14b8a6" }]} />
          <div className="legend" style={{ marginTop: 8 }}><span><i style={{ background: "#0891b2" }} />Pedidos</span><span><i style={{ background: "#14b8a6" }} />Salidas</span></div>
        </Card>
        <Card title="Estado de pedidos" subtitle="Del período seleccionado">
          <div className="donut-wrap">
            <Donut size={160} center={fmtNum(T.orders || 0)} sub="pedidos" slices={statusSlices} />
            <div className="donut-legend">{statusSlices.map((s) => <div key={s.label}><i style={{ background: s.color }} /><span>{s.label}</span><b>{s.value}</b></div>)}</div>
          </div>
          {stats.ordersByLocation.length > 0 && <div style={{ marginTop: 14 }}><p className="muted" style={{ marginBottom: 6 }}>Pedidos por local</p><HBars rows={stats.ordersByLocation.map((o) => ({ label: lname(o.value), value: o.count, color: LOC_COLORS[o.value] }))} /></div>}
        </Card>
      </div>

      <div className="grid g3" style={{ marginBottom: 18 }}>
        <Card title="Más movidos" subtitle="Unidades por producto">{stats.topMoved.length ? <HBars rows={stats.topMoved.map((p) => ({ label: p.product, value: p.units }))} color="var(--brand)" /> : <Empty icon="truck" text="Sin salidas en el período." />}</Card>
        <Card title="Más pedidos" subtitle="Unidades solicitadas">{stats.topRequested.length ? <HBars rows={stats.topRequested.map((p) => ({ label: p.product, value: p.units }))} color="var(--brand-2)" /> : <Empty icon="orders" text="Sin pedidos en el período." />}</Card>
        <Card title="Productos críticos" actions={<button className="btn btn--ghost btn--sm" onClick={() => go("orders")}>Ver todo</button>}>
          {k.critical.length === 0 ? <Empty icon="check" text="Sin alertas de stock bajo." /> : (
            <div className="list">{k.critical.map((p) => (
              <div className="list__item click" key={p.locValue + p.code} onClick={() => go("orders")}>
                <span className="ico" style={{ "--c": "var(--bad)" }}><Icon n="alert" size={16} /></span>
                <div className="grow"><b className="clip">{p.product}</b><small>{p.locLabel} · stock {fmtNum(p.stock)} / mín {fmtNum(p.lowThresholdUnits)}</small></div>
              </div>))}</div>
          )}
        </Card>
      </div>

      <div className="grid g-main">
        <Card title="Actividad reciente" actions={<button className="btn btn--ghost btn--sm" onClick={() => go("history")}>Historial</button>}>
          {feed.length === 0 ? <Empty icon="history" text="Aún no hay actividad." /> : (
            <div className="timeline">{feed.map((f, i) => (
              <div className="tl" key={i} style={{ animationDelay: `${i * 60}ms` }}>
                <span className="tl__dot" style={{ "--c": f.c }}><Icon n={f.icon} size={15} /></span>
                <div className="grow"><b>{f.title}</b><small>{f.sub} · {ago(f.t)}</small></div>{f.badge}
              </div>))}</div>
          )}
        </Card>
        <Card title="Salud por local" subtitle="Último inventario cargado">
          {inv.length === 0 ? <Empty text="Sin inventarios cargados." /> : (
            <div className="grid" style={{ gap: 14 }}>
              {inv.map((i) => { const t = i.totalItems || 1; return (
                <div key={i.loc.value}>
                  <div className="row" style={{ justifyContent: "space-between", marginBottom: 5 }}><b style={{ color: LOC_COLORS[i.loc.value] }}>{i.loc.label}</b><span className="muted">{fmtNum(i.totalItems)} prod. · {ago(i.uploadedAt) || "—"}</span></div>
                  <div className="bar"><i style={{ width: `${(i.summary.low / t) * 100}%`, background: "var(--bad)" }} /><i style={{ width: `${(i.summary.medium / t) * 100}%`, background: "var(--warn)" }} /><i style={{ width: `${(i.summary.high / t) * 100}%`, background: "var(--good)" }} /></div>
                </div>); })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
